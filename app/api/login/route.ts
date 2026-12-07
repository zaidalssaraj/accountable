import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { safeEqual } from "@/lib/crypto";
import { setSession } from "@/lib/session";
import { USERS, isUserId } from "@/lib/users";

const MAX_FAILS = 5; // per user per 15 min

export async function POST(req: Request) {
  const { user, pin } = await req.json().catch(() => ({}));
  if (!isUserId(user) || typeof pin !== "string" || !/^\d{4}$/.test(pin)) {
    return NextResponse.json({ error: "Enter your 4-digit PIN." }, { status: 400 });
  }
  const expected = process.env[USERS.find((u) => u.id === user)!.pinEnv];
  if (!expected || !/^\d{4}$/.test(expected)) {
    return NextResponse.json({ error: "PIN not set up yet. Ask the admin to add it in Vercel." }, { status: 503 });
  }
  const sql = await db();
  const [{ n }] = await sql`select count(*)::int as n from login_fails where user_id = ${user} and at > now() - interval '15 minutes'`;
  if (n >= MAX_FAILS) {
    return NextResponse.json({ error: "Too many tries. Wait 15 minutes." }, { status: 429 });
  }
  if (!safeEqual(pin, expected)) {
    await sql`insert into login_fails (user_id) values (${user})`;
    return NextResponse.json({ error: "Wrong PIN." }, { status: 401 });
  }
  await sql`delete from login_fails where user_id = ${user} or at < now() - interval '1 day'`;
  await setSession(user);
  return NextResponse.json({ ok: true });
}
