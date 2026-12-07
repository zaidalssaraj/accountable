import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

let _sql: NeonQueryFunction<false, false> | null = null;
let _ready: Promise<void> | null = null;

function client() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  if (!_sql) _sql = neon(url);
  return _sql;
}

async function migrate(sql: NeonQueryFunction<false, false>) {
  await sql`create table if not exists checkins (
    user_id text not null, day date not null,
    gym boolean not null default false, content boolean not null default false,
    updated_at timestamptz not null default now(),
    primary key (user_id, day))`;
  await sql`create table if not exists whoop (
    user_id text primary key, access_token text, refresh_token text,
    expires_at timestamptz, status text not null default 'ok',
    cache jsonb, synced_at timestamptz)`;
  await sql`create table if not exists push_subs (
    endpoint text primary key, user_id text not null, sub jsonb not null,
    created_at timestamptz not null default now())`;
  await sql`create table if not exists whoop_days (
    user_id text not null, day date not null,
    recovery int, hrv real, sleep int, strain real, steps int,
    primary key (user_id, day))`;
  await sql`create table if not exists locks (k text primary key, expires_at timestamptz not null)`;
  await sql`create table if not exists login_fails (user_id text not null, at timestamptz not null default now())`;
}

/** Tagged-template SQL, schema created on first use. */
export async function db() {
  const sql = client();
  if (!_ready) _ready = migrate(sql).catch((e) => { _ready = null; throw e; });
  await _ready;
  return sql;
}

/** Take a named lock for `seconds`. Returns false if someone else holds it. */
export async function takeLock(key: string, seconds: number): Promise<boolean> {
  const sql = await db();
  const rows = await sql`
    insert into locks (k, expires_at) values (${key}, now() + make_interval(secs => ${seconds}))
    on conflict (k) do update set expires_at = excluded.expires_at
    where locks.expires_at < now()
    returning k`;
  return rows.length > 0;
}

export async function releaseLock(key: string) {
  const sql = await db();
  await sql`delete from locks where k = ${key}`;
}
