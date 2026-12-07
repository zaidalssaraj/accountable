import * as webpush from "web-push";
import { db } from "./db";
import type { UserId } from "./users";

let configured = false;
function setup(): boolean {
  if (configured) return true;
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "https://accountable.vercel.app", pub, priv);
  configured = true;
  return true;
}

export type PushMsg = { title: string; body: string; url?: string; tag?: string };

/** Send to every device a user has subscribed. Returns how many got it. Dead subscriptions are removed. */
export async function pushTo(user: UserId, msg: PushMsg): Promise<number> {
  if (!setup()) return 0;
  const sql = await db();
  const subs = await sql`select endpoint, sub from push_subs where user_id = ${user}`;
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(s.sub, JSON.stringify(msg), { TTL: 60 * 60 * 6, urgency: "normal" });
        sent++;
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) {
          await sql`delete from push_subs where endpoint = ${s.endpoint}`;
        } else {
          console.error("push failed", user, e?.statusCode, e?.body);
        }
      }
    }),
  );
  return sent;
}

export async function hasPush(): Promise<Record<string, boolean>> {
  const sql = await db();
  const rows = await sql`select distinct user_id from push_subs`;
  return Object.fromEntries(rows.map((r) => [r.user_id, true]));
}
