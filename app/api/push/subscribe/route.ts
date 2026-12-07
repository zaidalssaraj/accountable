import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getUser } from "@/lib/session";

export async function POST(req: Request) {
  const me = await getUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { subscription } = await req.json().catch(() => ({}));
  if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
    return NextResponse.json({ error: "bad subscription" }, { status: 400 });
  }
  const sql = await db();
  await sql`insert into push_subs (endpoint, user_id, sub) values (${subscription.endpoint}, ${me}, ${JSON.stringify(subscription)}::jsonb)
    on conflict (endpoint) do update set user_id = excluded.user_id, sub = excluded.sub`;
  return NextResponse.json({ ok: true });
}
