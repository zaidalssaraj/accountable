import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { buildCards } from "@/lib/stats";
import { syncWhoop } from "@/lib/whoop";
import { USERS } from "@/lib/users";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const me = await getUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (new URL(req.url).searchParams.get("sync")) {
    // Sync on open; never let a slow Whoop call hold the screen for long.
    await Promise.race([
      Promise.allSettled(USERS.map((u) => syncWhoop(u.id))),
      new Promise((r) => setTimeout(r, 6000)),
    ]);
  }
  return NextResponse.json({ me, ...(await buildCards()) });
}
