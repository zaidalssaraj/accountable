import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { disconnectWhoop } from "@/lib/whoop";

export async function POST() {
  const me = await getUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await disconnectWhoop(me);
  return NextResponse.json({ ok: true });
}
