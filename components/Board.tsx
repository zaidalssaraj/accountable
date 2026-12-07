"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, BellOff, CalendarCheck, Check, Crown, Flame } from "./Icons";
import type { BoardRow, Card } from "@/lib/stats";

type State = { me: string; today: string; cards: Card[]; board: BoardRow[] };
const DAYS = ["M", "T", "W", "T", "F", "S", "S"];
const GOAL = 4;

function b64ToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function prettyDay(ymd: string) {
  return new Date(ymd + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
}

type PushState = "unsupported" | "needs-install" | "default" | "denied" | "granted";

function pushState(): PushState {
  if (typeof window === "undefined") return "unsupported";
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return ios && !standalone ? "needs-install" : "unsupported";
  }
  if (ios && !standalone) return "needs-install";
  return Notification.permission as PushState;
}

async function subscribe(vapidKey: string): Promise<boolean> {
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(vapidKey) });
  const res = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  });
  return res.ok;
}

export default function Board({ initial, vapidKey }: { initial: State; vapidKey: string }) {
  const [state, setState] = useState<State>(initial);
  const [toast, setToast] = useState("");
  const [push, setPush] = useState<PushState>("unsupported");
  const [syncing, setSyncing] = useState(false);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 2600);
  }, []);

  const refresh = useCallback(async (sync = false) => {
    if (sync) setSyncing(true);
    try {
      const res = await fetch(`/api/state${sync ? "?sync=1" : ""}`, { cache: "no-store" });
      if (res.status === 401) return window.location.replace("/login");
      if (res.ok) setState(await res.json());
    } finally {
      if (sync) setSyncing(false);
    }
  }, []);

  useEffect(() => {
    const ps = pushState();
    setPush(ps);
    // Already allowed on this device: make sure the server has the subscription.
    if (ps === "granted" && vapidKey) subscribe(vapidKey).catch(() => {});
    else if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

    const q = new URLSearchParams(window.location.search);
    const w = q.get("whoop");
    if (w === "connected") flash("Whoop connected ✅");
    else if (w === "denied") flash("Whoop connect cancelled");
    else if (w === "failed") flash("Whoop connect failed, try again");
    else if (w === "not-configured") flash("Whoop isn't set up yet (env vars missing)");
    if (w || q.get("welcome")) window.history.replaceState(null, "", "/");

    refresh(true);
    const onVis = () => document.visibilityState === "visible" && refresh(true);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [refresh, flash, vapidKey]);

  async function enablePush() {
    if (!vapidKey) return flash("Push isn't set up yet (VAPID keys)");
    try {
      const perm = await Notification.requestPermission();
      setPush(perm as PushState);
      if (perm !== "granted") return flash("Notifications are off. Turn them on in Settings.");
      flash((await subscribe(vapidKey)) ? "Notifications on 🔔" : "Couldn't save notifications");
      refresh();
    } catch {
      flash("Couldn't turn on notifications");
    }
  }

  async function toggle(kind: "gym" | "content") {
    const mine = state.cards.find((c) => c.id === state.me)!;
    const value = kind === "gym" ? !mine.gymToday : !mine.contentToday;
    // Optimistic update.
    setState((s) => ({
      ...s,
      cards: s.cards.map((c) => {
        if (c.id !== s.me) return c;
        if (kind === "content") return { ...c, contentToday: value };
        const weekDots = c.weekDots.map((d, i) => (i === c.todayIndex ? value : d));
        return { ...c, gymToday: value, weekDots, weekGym: weekDots.filter(Boolean).length };
      }),
    }));
    const res = await fetch("/api/checkin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, value }),
    });
    if (!res.ok) flash("Didn't save, try again");
    refresh();
  }

  async function nudge(c: Card): Promise<boolean> {
    const res = await fetch("/api/nudge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to: c.id }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      flash(j.error || "Couldn't nudge");
      return false;
    }
    flash(j.delivered ? `Nudged ${c.name}` : `${c.name} hasn't turned on notifications yet`);
    return true;
  }

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    window.location.replace("/login");
  }

  async function disconnectWhoop() {
    if (!confirm("Disconnect your Whoop?")) return;
    await fetch("/api/whoop/disconnect", { method: "POST" });
    refresh();
  }

  const me = state.cards.find((c) => c.id === state.me)!;
  const ordered = [me, ...state.cards.filter((c) => c.id !== state.me)];

  return (
    <main className="wrap">
      <header className="top">
        <h1>ACCOUNTABLE</h1>
        <p className="date">
          {prettyDay(state.today)}
          <span className={`sync${syncing ? " on" : ""}`} aria-hidden />
        </p>
      </header>

      {push === "needs-install" && (
        <div className="banner"><p>Tap <b>Share → Add to Home Screen</b>, then open it from the icon to get notifications.</p></div>
      )}
      {push === "default" && (
        <div className="banner">
          <p><b>Turn on notifications</b> for the 9 PM reminder, Sunday recap and nudges.</p>
          <button className="btn primary" onClick={enablePush}>Enable</button>
        </div>
      )}
      {push === "denied" && (
        <div className="banner"><p>Notifications are blocked. Turn them on in <b>Settings → Notifications → Accountable</b>.</p></div>
      )}

      <div className="stack">
        {ordered.map((c) => (
          <PersonCard key={c.id} c={c} isMe={c.id === state.me} today={state.today} onToggle={toggle} onNudge={nudge} />
        ))}
        <Leaderboard rows={state.board} cards={ordered} me={state.me} />
      </div>

      <nav className="settings">
        {me.whoop?.connected && <button className="link" onClick={disconnectWhoop}>Disconnect Whoop</button>}
        <button className="link" onClick={logout}>Log out</button>
      </nav>

      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}

const reduceMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);

/** Animates a number toward its target. `fromZero` sweeps up from 0 on first paint. */
function useTween(target: number | null, fromZero = false, ms = 900): number | null {
  const [v, setV] = useState<number | null>(target == null ? null : fromZero ? 0 : target);
  const cur = useRef<number | null>(v);
  useEffect(() => {
    if (target == null) { cur.current = null; setV(null); return; }
    const from = cur.current ?? 0;
    if (from === target || reduceMotion()) { cur.current = target; setV(target); return; }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const x = from + (target - from) * easeOut(k);
      cur.current = x;
      setV(x);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

function Num({ value, decimals = 0, suffix = "" }: { value: number | null; decimals?: number; suffix?: string }) {
  const v = useTween(value, false, 600);
  if (v == null) return <>–</>;
  return <>{decimals ? v.toFixed(decimals) : Math.round(v).toLocaleString("en-US")}{suffix}</>;
}

function recColor(n: number) {
  return n >= 67 ? "green" : n >= 34 ? "yellow" : "red";
}

function Ring({ size, value, max, color, label, decimals = 0, pct }: {
  size: number; value: number | null; max: number; color: string; label: string; decimals?: number; pct?: boolean;
}) {
  const v = useTween(value, true, 1100);
  const stroke = Math.round(size * 0.075);
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const frac = v == null ? 0 : Math.max(0, Math.min(1, v / max));
  return (
    <div className="ring" role="img" aria-label={`${label} ${value == null ? "no data" : value + (pct ? "%" : "")}`}>
      <div className="ring-svg" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--track)" strokeWidth={stroke} />
          <circle
            cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke}
            strokeDasharray={`${circ * frac} ${circ}`} transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ opacity: frac > 0 ? 1 : 0, transition: "stroke 300ms ease" }}
          />
        </svg>
        <span className={`ring-val${v == null ? " empty" : ""}`} style={{ fontSize: Math.round(size * 0.28) }}>
          {v == null ? "–" : decimals ? v.toFixed(decimals) : Math.round(v)}
          {v != null && pct && <small>%</small>}
        </span>
      </div>
      <span className="ring-label">{label}</span>
    </div>
  );
}

function Rings({ c, isMe, today }: { c: Card; isMe: boolean; today: string }) {
  const w = c.whoop;
  const size = isMe ? 96 : 80;
  const k = w?.connected ? w.cache : null;
  const rec = k?.recovery != null && k.recoveryDay === today ? k.recovery : null;
  const sleep = k?.sleep != null && k.sleepDay === today ? k.sleep : null;
  const strain = k?.strain != null && k.strainDay === today ? k.strain : null;
  let note: React.ReactNode = null;
  if (!w || !w.connected) {
    const again = !!w?.needsReconnect;
    note = isMe
      ? <a className="btn primary" href="/api/whoop/connect">{again ? "Reconnect Whoop" : "Connect Whoop"}</a>
      : <span>{again ? "Whoop needs reconnecting" : "Whoop not connected"}</span>;
  } else if (rec == null) {
    note = <span>{k?.recoveryState === "PENDING_SCORE" ? "Recovery still scoring" : "No recovery yet today"}{k?.recovery != null && <> · last {k.recovery}%</>}</span>;
  }
  return (
    <>
      <div className="rings">
        <Ring size={size} value={sleep} max={100} color="var(--sleep)" label="Sleep" pct />
        <Ring size={size} value={rec} max={100} color={rec != null ? `var(--${recColor(rec)})` : "var(--track)"} label="Recovery" pct />
        <Ring size={size} value={strain} max={21} color="var(--strain)" label="Strain" decimals={1} />
      </div>
      {note && <div className="ring-note">{note}</div>}
    </>
  );
}

function Toggle({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button className={`toggle${on ? " on" : ""}`} onClick={onClick} aria-pressed={on}>
      <span className="toggle-mark"><Check size={14} /></span>
      <span className="toggle-text">
        <span>{label}</span>
        <small>{on ? "Done today" : "Tap when done"}</small>
      </span>
    </button>
  );
}

function StatusItem({ on, label }: { on: boolean; label: string }) {
  return (
    <div className={`status-item${on ? " on" : ""}`}>
      <span className="status-mark">{on && <Check size={12} />}</span>
      <span className="status-label">{label}</span>
      <span className="status-val">{on ? "Done" : "Not yet"}</span>
    </div>
  );
}

function PersonCard({ c, isMe, today, onToggle, onNudge }: {
  c: Card; isMe: boolean; today: string;
  onToggle: (k: "gym" | "content") => void;
  onNudge: (c: Card) => Promise<boolean>;
}) {
  const [nudging, setNudging] = useState(false);
  const [rang, setRang] = useState(0);
  const weekGym = useTween(c.weekGym, false, 500);
  return (
    <section className={`card${isMe ? " me" : ""}`} aria-label={c.name}>
      <div className="card-head">
        <h2 className="name">
          {c.leader && <span className="crown" title="Leading this week"><Crown size={15} /></span>}
          {c.name}
          {isMe && <span className="you">You</span>}
        </h2>
        {!isMe && (
          <div className="head-actions">
            {!c.push && <span className="muted-icon" title="Notifications off"><BellOff size={14} /></span>}
            <button
              className="nudge"
              disabled={nudging}
              onClick={async () => {
                setNudging(true);
                if (await onNudge(c)) setRang((n) => n + 1);
                setNudging(false);
              }}
            >
              <span key={rang} className={rang ? "bell ring-it" : "bell"}><Bell size={14} /></span>
              Nudge
            </button>
          </div>
        )}
      </div>

      <Rings c={c} isMe={isMe} today={today} />

      {isMe ? (
        <div className="toggles">
          <Toggle on={c.gymToday} label="Gym" onClick={() => onToggle("gym")} />
          <Toggle on={c.contentToday} label="Content" onClick={() => onToggle("content")} />
        </div>
      ) : (
        <div className="status">
          <StatusItem on={c.gymToday} label="Gym" />
          <StatusItem on={c.contentToday} label="Content" />
        </div>
      )}

      <div className="week">
        <ol className="dots" aria-label="Gym days this week">
          {c.weekDots.map((hit, i) => (
            <li key={i} className={`dot${hit ? " hit" : ""}${i === c.todayIndex ? " today" : ""}${i > c.todayIndex ? " future" : ""}`}>
              <i />{DAYS[i]}
            </li>
          ))}
        </ol>
        <div className={`count${c.weekGym >= GOAL ? " done" : ""}`}>
          <b>{Math.round(weekGym ?? 0)}<span>/{GOAL}</span></b>
          <small>Gym this week</small>
        </div>
      </div>

      <div className="streaks">
        <span className={`streak${c.contentStreak > 0 ? " live flame" : ""}`}>
          <Flame size={15} /><b><Num value={c.contentStreak} /></b> day content streak
        </span>
        <span className={`streak${c.gymWeekStreak > 0 ? " live gym" : ""}`}>
          <CalendarCheck size={15} /><b><Num value={c.gymWeekStreak} /></b> {c.gymWeekStreak === 1 ? "week" : "weeks"} at 4+
        </span>
      </div>
    </section>
  );
}

function Leaderboard({ rows, cards, me }: { rows: BoardRow[]; cards: Card[]; me: string }) {
  if (!rows?.length) return null;
  const cols = cards.map((c) => ({ id: c.id, name: c.name }));
  return (
    <section className="card board" aria-label="This week leaderboard">
      <div className="board-grid" style={{ gridTemplateColumns: `minmax(0, 1fr) repeat(${cols.length}, 62px)` }}>
        <h2 className="board-title">This week</h2>
        {cols.map((p) => (
          <span key={p.id} className={`board-name${p.id === me ? " mine" : ""}`}>{p.name}</span>
        ))}
        {rows.map((r) => (
          <BoardLine key={r.key} r={r} cols={cols} />
        ))}
      </div>
      <p className="board-foot">Score: 1 point per gym day and per content day, +2 for hitting 4 gym days. Resets Monday.</p>
    </section>
  );
}

function BoardLine({ r, cols }: { r: BoardRow; cols: { id: string }[] }) {
  const decimals = r.key === "strain" ? 1 : 0;
  const suffix = r.key === "avgRec" || r.key === "peakRec" || r.key === "sleep" ? "%" : "";
  return (
    <>
      <span className={`board-label${r.key === "score" ? " main" : ""}`}>{r.label}</span>
      {cols.map((p) => {
        const e = r.entries.find((x) => x.id === p.id);
        const lead = r.leader === p.id;
        return (
          <span key={p.id} className={`board-val${lead ? " lead" : ""}${r.key === "score" ? " main" : ""}`}>
            <Num value={e?.value ?? null} decimals={decimals} suffix={suffix} />
          </span>
        );
      })}
    </>
  );
}
