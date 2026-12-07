import { type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { sign, safeEqual } from "@/lib/crypto";
import { exchangeCode } from "@/lib/whoop";
import { isUserId } from "@/lib/users";

function page(title: string, body: string) {
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>body{font-family:-apple-system,system-ui,sans-serif;background:#0b0f12;color:#fff;
display:grid;place-items:center;min-height:90vh;margin:0;padding:24px;text-align:center}
.c{background:#151a1e;border:1px solid #242b31;border-radius:14px;padding:28px 24px;max-width:340px}
h1{font-size:20px;margin:0 0 8px}p{color:#8b959e;margin:0;font-size:15px;line-height:1.4}</style></head>
<body><div class="c"><h1>${title}</h1><p>${body}</p></div></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  if (params.get("error")) return page("Whoop not connected", "You cancelled. Go back to the app and tap Connect Whoop to try again.");
  const code = params.get("code");
  const [user, nonce, sig] = (params.get("state") || "").split(".");
  if (!code || !isUserId(user) || !nonce || !sig || !safeEqual(sig, sign(`whoop:${user}.${nonce}`))) {
    return page("Something went wrong", "Go back to the app and tap Connect Whoop again.");
  }
  const sql = await db();
  const used = await sql`delete from locks where k = ${"whoop-state:" + nonce} and expires_at > now() returning k`;
  if (used.length === 0) return page("Link expired", "Go back to the app and tap Connect Whoop again.");
  try {
    await exchangeCode(user, code);
    return page("Whoop connected ✅", "Close this and go back to Accountable. Your recovery shows up on your card.");
  } catch (e) {
    console.error("whoop callback", (e as Error).message);
    return page("Whoop connect failed", "Go back to the app and tap Connect Whoop again.");
  }
}
