import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getUser } from "@/lib/session";
import { chicagoDay } from "@/lib/time";

// Today only (Chicago). Past days can't be edited.
export async function POST(req: Request) {
  const me = await getUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { kind, value } = await req.json().catch(() => ({}));
  if ((kind !== "gym" && kind !== "content") || typeof value !== "boolean") {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const sql = await db();
  const day = chicagoDay();
  if (kind === "gym") {
    await sql`insert into checkins (user_id, day, gym) values (${me}, ${day}, ${value})
      on conflict (user_id, day) do update set gym = excluded.gym, updated_at = now()`;
  } else {
    await sql`insert into checkins (user_id, day, content) values (${me}, ${day}, ${value})
      on conflict (user_id, day) do update set content = excluded.content, updated_at = now()`;
  }
  return NextResponse.json({ ok: true, day });
}
