import { db, takeLock, releaseLock } from "./db";
import { encrypt, decrypt } from "./crypto";
import { chicagoDay } from "./time";
import type { UserId } from "./users";

export const WHOOP_AUTH_URL = "https://api.prod.whoop.com/oauth/oauth2/auth";
const TOKEN_URL = "https://api.prod.whoop.com/oauth/oauth2/token";
const API = "https://api.prod.whoop.com/developer/v2";
export const WHOOP_SCOPES = "offline read:recovery read:cycles read:sleep";
const STALE_MS = 10 * 60 * 1000;

export type WhoopCache = {
  recovery: number | null;     // recovery %, latest scored
  recoveryDay: string | null;  // Chicago day the recovery was created
  recoveryState: string | null; // SCORED | PENDING_SCORE | UNSCORABLE
  sleep: number | null;        // sleep performance %
  sleepDay: string | null;
  strain: number | null;       // current cycle strain
  strainDay: string | null;
};

export type WhoopStatus = { connected: boolean; needsReconnect: boolean; cache: WhoopCache | null; syncedAt: string | null };

export function whoopConfigured() {
  return Boolean(process.env.WHOOP_CLIENT_ID && process.env.WHOOP_CLIENT_SECRET && process.env.WHOOP_REDIRECT_URI);
}

async function tokenRequest(params: Record<string, string>) {
  const body = new URLSearchParams({
    ...params,
    client_id: process.env.WHOOP_CLIENT_ID!,
    client_secret: process.env.WHOOP_CLIENT_SECRET!,
  });
  const res = await fetchRetry(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) throw new TokenError(res.status, await res.text().catch(() => ""));
  return (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number };
}

class TokenError extends Error {
  constructor(public status: number, body: string) {
    super(`Whoop token error ${status}: ${body.slice(0, 200)}`);
  }
}

/** One retry on network blips (Whoop sometimes drops the connection). */
async function fetchRetry(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, cache: "no-store" });
  } catch {
    await new Promise((r) => setTimeout(r, 600));
    return fetch(url, { ...init, cache: "no-store" });
  }
}

async function saveTokens(user: UserId, t: { access_token: string; refresh_token?: string; expires_in: number }, keepRefresh?: string) {
  const sql = await db();
  const refresh = t.refresh_token ?? keepRefresh;
  if (!refresh) throw new Error("Whoop did not return a refresh token (offline scope missing?)");
  const expires = new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString();
  await sql`
    insert into whoop (user_id, access_token, refresh_token, expires_at, status)
    values (${user}, ${encrypt(t.access_token)}, ${encrypt(refresh)}, ${expires}, 'ok')
    on conflict (user_id) do update set access_token = excluded.access_token,
      refresh_token = excluded.refresh_token, expires_at = excluded.expires_at, status = 'ok'`;
}

export async function exchangeCode(user: UserId, code: string) {
  const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: process.env.WHOOP_REDIRECT_URI! });
  await saveTokens(user, t);
  await syncWhoop(user, true);
}

export async function disconnectWhoop(user: UserId) {
  const sql = await db();
  await sql`delete from whoop where user_id = ${user}`;
}

/** Valid access token, refreshing if needed. Null = needs reconnect / not connected. */
async function accessToken(user: UserId): Promise<string | null> {
  const sql = await db();
  const rows = await sql`select access_token, refresh_token, expires_at, status from whoop where user_id = ${user}`;
  const row = rows[0];
  if (!row || row.status !== "ok") return null;
  if (new Date(row.expires_at).getTime() > Date.now()) return decrypt(row.access_token);

  // Refresh tokens rotate and a second concurrent refresh fails, so only one refresher at a time.
  const lock = `whoop-refresh:${user}`;
  if (!(await takeLock(lock, 20))) {
    await new Promise((r) => setTimeout(r, 2500));
    const again = await sql`select access_token, expires_at, status from whoop where user_id = ${user}`;
    if (again[0]?.status === "ok" && new Date(again[0].expires_at).getTime() > Date.now()) return decrypt(again[0].access_token);
    return null;
  }
  try {
    const refresh = decrypt(row.refresh_token);
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh, scope: "offline" });
    await saveTokens(user, t, refresh);
    return t.access_token;
  } catch (e) {
    if (e instanceof TokenError && (e.status === 400 || e.status === 401)) {
      await sql`update whoop set status = 'reconnect' where user_id = ${user}`;
      return null;
    }
    throw e;
  } finally {
    await releaseLock(lock);
  }
}

async function apiGet(token: string, path: string) {
  const res = await fetchRetry(API + path, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) throw new TokenError(401, "unauthorized");
  if (!res.ok) throw new Error(`Whoop ${path} ${res.status}`);
  return (await res.json()) as { records: any[] };
}

const dayOf = (iso?: string | null) => (iso ? chicagoDay(new Date(iso)) : null);

function stepsOf(c: any): number | null {
  const v = c?.score?.step_count ?? c?.step_count ?? c?.score?.steps;
  return typeof v === "number" ? Math.round(v) : null;
}

/**
 * One row per person per Chicago day for the leaderboard. A Whoop "day" is keyed by its cycle:
 * the morning recovery, the night's sleep and that cycle's strain all land on the recovery's day.
 */
async function saveHistory(user: UserId, recs: any[], cycles: any[], sleeps: any[]) {
  const dayByCycle = new Map<number, string>();
  for (const r of recs) if (r.created_at) dayByCycle.set(r.cycle_id, dayOf(r.created_at)!);
  const cycleDay = (id: number, fallbackIso?: string) => dayByCycle.get(id) ?? dayOf(fallbackIso);

  type Row = { recovery: number | null; hrv: number | null; sleep: number | null; strain: number | null; steps: number | null };
  const days = new Map<string, Row>();
  const row = (d: string) => {
    if (!days.has(d)) days.set(d, { recovery: null, hrv: null, sleep: null, strain: null, steps: null });
    return days.get(d)!;
  };
  for (const r of recs) {
    if (r.score_state !== "SCORED" || !r.created_at) continue;
    const x = row(dayOf(r.created_at)!);
    x.recovery = Math.round(r.score.recovery_score);
    x.hrv = r.score.hrv_rmssd_milli != null ? Math.round(r.score.hrv_rmssd_milli * 10) / 10 : null;
  }
  for (const c of cycles) {
    const d = cycleDay(c.id, c.start);
    if (!d) continue;
    const x = row(d);
    if (c.score?.strain != null) x.strain = Math.round(c.score.strain * 10) / 10;
    x.steps = stepsOf(c);
  }
  for (const s of sleeps) {
    if (s.nap || s.score_state !== "SCORED") continue;
    const d = cycleDay(s.cycle_id, s.end);
    if (!d || row(d).sleep != null) continue;
    row(d).sleep = Math.round(s.score.sleep_performance_percentage);
  }
  const sql = await db();
  for (const [day, x] of days) {
    await sql`insert into whoop_days (user_id, day, recovery, hrv, sleep, strain, steps)
      values (${user}, ${day}, ${x.recovery}, ${x.hrv}, ${x.sleep}, ${x.strain}, ${x.steps})
      on conflict (user_id, day) do update set
        recovery = coalesce(excluded.recovery, whoop_days.recovery), hrv = coalesce(excluded.hrv, whoop_days.hrv),
        sleep = coalesce(excluded.sleep, whoop_days.sleep), strain = coalesce(excluded.strain, whoop_days.strain),
        steps = coalesce(excluded.steps, whoop_days.steps)`;
  }
}

/** Pull latest recovery / sleep / strain if the cache is older than 10 min (or force). */
export async function syncWhoop(user: UserId, force = false): Promise<void> {
  if (!whoopConfigured()) return;
  const sql = await db();
  const rows = await sql`select synced_at, status from whoop where user_id = ${user}`;
  if (!rows[0] || rows[0].status !== "ok") return;
  if (!force && rows[0].synced_at && Date.now() - new Date(rows[0].synced_at).getTime() < STALE_MS) return;

  const token = await accessToken(user);
  if (!token) return;
  try {
    const [rec, cyc, slp] = await Promise.all([
      apiGet(token, "/recovery?limit=10"),
      apiGet(token, "/cycle?limit=10"),
      apiGet(token, "/activity/sleep?limit=15"),
    ]);
    const r = rec.records[0];
    const c = cyc.records[0];
    const s = slp.records.find((x) => !x.nap && x.score_state === "SCORED");
    await saveHistory(user, rec.records, cyc.records, slp.records);
    const cache: WhoopCache = {
      recovery: r?.score_state === "SCORED" ? Math.round(r.score.recovery_score) : null,
      recoveryDay: dayOf(r?.created_at),
      recoveryState: r?.score_state ?? null,
      sleep: s?.score?.sleep_performance_percentage != null ? Math.round(s.score.sleep_performance_percentage) : null,
      sleepDay: dayOf(s?.end),
      strain: c?.score?.strain != null ? Math.round(c.score.strain * 10) / 10 : null,
      strainDay: c && !c.end ? chicagoDay() : dayOf(c?.end),
    };
    await sql`update whoop set cache = ${JSON.stringify(cache)}::jsonb, synced_at = now() where user_id = ${user}`;
  } catch (e) {
    if (e instanceof TokenError) {
      // Access token rejected: force a refresh next time.
      await sql`update whoop set expires_at = now() - interval '1 minute' where user_id = ${user}`;
    } else {
      console.error("whoop sync failed", user, (e as Error).message);
    }
  }
}

export async function whoopStatuses(): Promise<Record<string, WhoopStatus>> {
  const sql = await db();
  const rows = await sql`select user_id, status, cache, synced_at from whoop`;
  const out: Record<string, WhoopStatus> = {};
  for (const r of rows) {
    out[r.user_id] = {
      connected: r.status === "ok",
      needsReconnect: r.status === "reconnect",
      cache: r.cache ?? null,
      syncedAt: r.synced_at ? new Date(r.synced_at).toISOString() : null,
    };
  }
  return out;
}
