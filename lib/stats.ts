import { db } from "./db";
import { USERS, type UserId } from "./users";
import { GYM_GOAL, addDays, chicagoDay, weekDays, weekStart } from "./time";
import { whoopStatuses, type WhoopStatus } from "./whoop";
import { hasPush } from "./push";

export type Card = {
  id: UserId;
  name: string;
  gymToday: boolean;
  contentToday: boolean;
  weekDots: boolean[]; // Mon..Sun gym
  weekGym: number;
  weekContent: number;
  todayIndex: number;
  contentStreak: number;
  gymWeekStreak: number;
  whoop: WhoopStatus | null;
  push: boolean;
  leader: boolean; // top week score (no ties)
};

export type BoardEntry = { id: UserId; name: string; value: number | null; text: string };
export type BoardRow = { key: string; label: string; entries: BoardEntry[]; leader: UserId | null };

export type Day = { gym: boolean; content: boolean };
export type History = Map<string, Day>; // day -> check-in

export async function loadHistories(): Promise<Record<UserId, History>> {
  const sql = await db();
  const rows = await sql`select user_id, to_char(day, 'YYYY-MM-DD') as day, gym, content from checkins`;
  const out = Object.fromEntries(USERS.map((u) => [u.id, new Map()])) as Record<UserId, History>;
  for (const r of rows) out[r.user_id as UserId]?.set(r.day, { gym: r.gym, content: r.content });
  return out;
}

export function contentStreak(h: History, today: string): number {
  // Today not tapped yet doesn't break the streak; it just isn't counted until it is.
  let d = h.get(today)?.content ? today : addDays(today, -1);
  let n = 0;
  while (h.get(d)?.content) { n++; d = addDays(d, -1); }
  return n;
}

export function gymDaysInWeek(h: History, anyDayInWeek: string): number {
  return weekDays(anyDayInWeek).filter((d) => h.get(d)?.gym).length;
}

export function gymWeekStreak(h: History, today: string): number {
  // Current week counts once it hits the goal; a week still in progress doesn't break the streak.
  let w = weekStart(today);
  if (gymDaysInWeek(h, w) < GYM_GOAL) w = addDays(w, -7);
  let n = 0;
  while (gymDaysInWeek(h, w) >= GYM_GOAL) { n++; w = addDays(w, -7); }
  return n;
}

type WDay = { recovery: number | null; sleep: number | null; strain: number | null; steps: number | null };

async function loadWhoopWeek(days: string[]): Promise<Record<string, WDay[]>> {
  const sql = await db();
  const rows = await sql`select user_id, recovery, sleep, strain, steps from whoop_days
    where day between ${days[0]} and ${days[6]}`;
  const out: Record<string, WDay[]> = {};
  for (const r of rows) (out[r.user_id] ??= []).push({ recovery: r.recovery, sleep: r.sleep, strain: r.strain, steps: r.steps });
  return out;
}

export function weekScore(c: { weekGym: number; weekContent: number }) {
  return c.weekGym + c.weekContent + (c.weekGym >= GYM_GOAL ? 2 : 0);
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const nums = (xs: (number | null)[]) => xs.filter((x): x is number => x != null);

function buildBoard(cards: Omit<Card, "leader">[], wk: Record<string, WDay[]>): BoardRow[] {
  const mk = (key: string, label: string, val: (c: Omit<Card, "leader">, w: WDay[]) => number | null, fmt: (v: number) => string): BoardRow => {
    const entries = cards
      .map((c) => {
        const v = val(c, wk[c.id] ?? []);
        return { id: c.id, name: c.name, value: v, text: v == null ? "–" : fmt(v) };
      })
      .sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
    const [a, b] = entries;
    const leader = a.value != null && a.value > 0 && (b?.value ?? -1) < a.value ? a.id : null;
    return { key, label, entries, leader };
  };
  const rows = [
    mk("score", "Week score", (c) => weekScore(c), (v) => `${v} pts`),
    mk("gym", "Gym days", (c) => c.weekGym, (v) => `${v}`),
    mk("content", "Content days", (c) => c.weekContent, (v) => `${v}`),
    mk("avgRec", "Avg recovery", (_, w) => { const a = avg(nums(w.map((d) => d.recovery))); return a == null ? null : Math.round(a); }, (v) => `${v}%`),
    mk("peakRec", "Best recovery", (_, w) => { const n = nums(w.map((d) => d.recovery)); return n.length ? Math.max(...n) : null; }, (v) => `${v}%`),
    mk("sleep", "Avg sleep", (_, w) => { const a = avg(nums(w.map((d) => d.sleep))); return a == null ? null : Math.round(a); }, (v) => `${v}%`),
    mk("strain", "Total strain", (_, w) => { const n = nums(w.map((d) => d.strain)); return n.length ? Math.round(n.reduce((a, b) => a + b, 0) * 10) / 10 : null; }, (v) => v.toFixed(1)),
  ];
  const anySteps = Object.values(wk).some((w) => w.some((d) => d.steps != null));
  if (anySteps) {
    rows.push(mk("steps", "Steps", (_, w) => { const n = nums(w.map((d) => d.steps)); return n.length ? n.reduce((a, b) => a + b, 0) : null; }, (v) => v.toLocaleString("en-US")));
  }
  return rows;
}

export async function buildCards(): Promise<{ today: string; cards: Card[]; board: BoardRow[] }> {
  const today = chicagoDay();
  const [hist, whoop, push, wk] = await Promise.all([loadHistories(), whoopStatuses(), hasPush(), loadWhoopWeek(weekDays(today))]);
  const days = weekDays(today);
  const base = USERS.map((u) => {
    const h = hist[u.id];
    const t = h.get(today);
    return {
      id: u.id,
      name: u.name,
      gymToday: !!t?.gym,
      contentToday: !!t?.content,
      weekDots: days.map((d) => !!h.get(d)?.gym),
      weekGym: gymDaysInWeek(h, today),
      weekContent: days.filter((d) => h.get(d)?.content).length,
      todayIndex: days.indexOf(today),
      contentStreak: contentStreak(h, today),
      gymWeekStreak: gymWeekStreak(h, today),
      whoop: whoop[u.id] ?? null,
      push: !!push[u.id],
    };
  });
  const board = buildBoard(base, wk);
  const top = board[0].leader;
  const cards: Card[] = base.map((c) => ({ ...c, leader: c.id === top }));
  return { today, cards, board };
}
