import { NextResponse } from "next/server";
import { takeLock } from "@/lib/db";
import { pushTo } from "@/lib/push";
import { getUser } from "@/lib/session";
import { isUserId, userName } from "@/lib/users";

export async function POST(req: Request) {
  const me = await getUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { to } = await req.json().catch(() => ({}));
  if (!isUserId(to) || to === me) return NextResponse.json({ error: "bad request" }, { status: 400 });
  // One nudge per person per target per hour.
  if (!(await takeLock(`nudge:${me}:${to}`, 3600))) {
    return NextResponse.json({ error: `Already nudged ${userName(to)} this hour.` }, { status: 429 });
  }
  const sent = await pushTo(to, {
    title: `${userName(me)} nudged you 👀`,
    body: "Log today: gym + content.",
    tag: `nudge-${me}`,
  });
  return NextResponse.json({ ok: true, delivered: sent > 0 });
}
