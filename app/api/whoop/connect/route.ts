import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { takeLock } from "@/lib/db";
import { sign } from "@/lib/crypto";
import { getUser } from "@/lib/session";
import { WHOOP_AUTH_URL, WHOOP_SCOPES, whoopConfigured } from "@/lib/whoop";

/**
 * The callback can land in a Safari sheet that doesn't share the home-screen app's cookies,
 * so the user travels inside a signed, one-time state value instead of a cookie.
 */
export async function GET(req: Request) {
  const me = await getUser();
  if (!me) return NextResponse.redirect(new URL("/login", req.url));
  if (!whoopConfigured()) return NextResponse.redirect(new URL("/?whoop=not-configured", req.url));
  const nonce = randomBytes(12).toString("hex");
  await takeLock(`whoop-state:${nonce}`, 900); // valid 15 min, used once
  const payload = `${me}.${nonce}`;
  const state = `${payload}.${sign("whoop:" + payload)}`;
  const url = new URL(WHOOP_AUTH_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", process.env.WHOOP_CLIENT_ID!);
  url.searchParams.set("redirect_uri", process.env.WHOOP_REDIRECT_URI!);
  url.searchParams.set("scope", WHOOP_SCOPES);
  url.searchParams.set("state", state);
  return NextResponse.redirect(url);
}
