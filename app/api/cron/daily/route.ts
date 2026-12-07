import { NextResponse } from "next/server";
import { takeLock } from "@/lib/db";
import { pushTo } from "@/lib/push";
import { buildCards } from "@/lib/stats";
import { GYM_GOAL, chicagoHour, weekdayIndex } from "@/lib/time";
import { USERS } from "@/lib/users";
import { syncWhoop } from "@/lib/whoop";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Vercel cron hits this at 02:00 and 03:00 UTC (Hobby fires somewhere inside that hour).
 * Only the run that lands at 9 PM Chicago does anything, so CST/CDT are both covered.
 * ?force=1 (with the secret) skips the hour check, for testing.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const force = new URL(req.url).searchParams.get("force") === "1";
  if (!force && chicagoHour() !== 21) return NextResponse.json({ skipped: "not 9 PM in Chicago" });

  await Promise.allSettled(USERS.map((u) => syncWhoop(u.id)));
  const { today, cards, board } = await buildCards();
  if (!force && !(await takeLock(`daily:${today}`, 60 * 60 * 20))) {
    return NextResponse.json({ skipped: "already ran today" });
  }

  const sent: Record<string, number> = {};
  // 9 PM rule: remind anyone missing EITHER check-in today.
  for (const c of cards) {
    const missing = [!c.gymToday && "gym", !c.contentToday && "content"].filter(Boolean) as string[];
    if (missing.length === 0) continue;
    sent[c.id] = await pushTo(c.id, {
      title: "Not logged yet",
      body: missing.length === 2 ? "Gym and content still open for today." : `${missing[0] === "gym" ? "Gym" : "Content"} still open for today.`,
      tag: "daily",
    });
  }

  // Sunday: weekly recap to everyone.
  if (weekdayIndex(today) === 6) {
    const lines = cards.map((c) => {
      const mark = c.weekGym >= GYM_GOAL ? "✅" : "❌";
      return `${c.name} ${mark} gym ${c.weekGym}/${GYM_GOAL}, content ${c.weekContent}/7, 🔥${c.contentStreak}d · ${c.gymWeekStreak}w`;
    });
    const winners = board
      .filter((r) => r.leader && ["score", "avgRec", "sleep", "strain", "steps"].includes(r.key))
      .map((r) => `${r.label}: ${r.entries.find((e) => e.id === r.leader)!.name}`);
    if (winners.length) lines.unshift(`🏆 ${winners.join(" · ")}`);
    const missed = cards.filter((c) => c.weekGym < GYM_GOAL).map((c) => c.name);
    const title = missed.length === 0 ? "Week recap: everyone hit 4 🏆" : `Week recap: ${missed.join(", ")} missed`;
    for (const u of USERS) await pushTo(u.id, { title, body: lines.join("\n"), tag: "recap" });
  }
  return NextResponse.json({ ok: true, today, reminders: sent });
}
