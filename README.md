# Accountable

A small installable web app (PWA) that a group of friends uses to keep each other accountable: did you work out today, did you post content today, and how recovered are you. Built for iPhone home screens, with WHOOP data pulled in automatically and push notifications instead of a chat.

## What it does

- **One screen, one card per person.** WHOOP sleep, recovery and strain as rings; today's gym and content check-ins; a Mon–Sun gym tracker against a 4-days-a-week goal.
- **Streaks.** Consecutive content days, and consecutive weeks hitting the gym goal. In-progress days/weeks never break a streak early.
- **Weekly leaderboard.** Week score (gym + content days, bonus for hitting the goal), average and best recovery, average sleep, total strain. Leader gets a crown; resets every Monday.
- **Push notifications.** A 9 PM reminder to anyone missing a check-in, a Sunday recap with the week's winners, and a rate-limited "nudge" button.

## How it works

- **WHOOP API v2 (OAuth 2.0).** Each person connects once. Access and refresh tokens are encrypted at rest (AES-256-GCM); refresh tokens rotate, so refreshes are serialized with a Postgres-backed lock. Syncs on app open (10-minute cache) and on the daily cron, and keeps a per-day history keyed by WHOOP cycle for the leaderboard. Network blips get one retry; revoked access flips the card to "reconnect".
- **OAuth from a home-screen app.** iOS opens the WHOOP login in a Safari sheet that doesn't share the PWA's cookies, so the user travels in a signed, single-use `state` value instead of a session cookie.
- **Web Push (VAPID) + service worker.** Works on iOS 16.4+ home-screen apps. Expired subscriptions (404/410) are pruned automatically.
- **Timezone-correct scheduling.** Everything runs on America/Chicago calendar days. Vercel cron fires at 02:00 and 03:00 UTC and the handler only acts when it's 21:00 in Chicago, so it stays right across daylight saving; a lock makes it idempotent.
- **Auth.** Name + 4-digit PIN per person, HMAC-signed session cookie, constant-time comparison, rate-limited failed attempts. Users and PINs live in env vars, not code.
- **Data.** Neon Postgres via `@neondatabase/serverless`; schema self-migrates on first use.

**Stack:** Next.js 16 (App Router, route handlers), React 19, TypeScript, Neon Postgres, `web-push`, Vercel (hosting + cron).

## Run it

```bash
npm install
cp .env.example .env.local   # fill in values
npm run dev
```

| Env var | Purpose |
|---|---|
| `APP_USERS` | `id:Display Name[:PIN_ENV]`, comma separated |
| `PIN_<ID>` | 4-digit PIN for each user id |
| `DATABASE_URL` | Postgres connection string |
| `SESSION_SECRET` | Signs sessions and encrypts WHOOP tokens |
| `WHOOP_CLIENT_ID`, `WHOOP_CLIENT_SECRET`, `WHOOP_REDIRECT_URI` | WHOOP developer app (redirect: `https://<domain>/api/whoop/callback`; scopes `offline read:recovery read:cycles read:sleep`) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push keys (`npx web-push generate-vapid-keys`) |
| `CRON_SECRET` | Protects `/api/cron/daily` |

Deploy with `vercel --prod`. On iPhone: Safari → Share → Add to Home Screen, open from the icon, log in, enable notifications, connect WHOOP.
