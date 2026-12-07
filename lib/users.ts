/**
 * The group is configured in env so nothing personal lives in the code:
 *   APP_USERS="alex:Alex,sam:Sam,jo:Jo"   (id:Display Name[:PIN_ENV_NAME], comma separated)
 * Each person's PIN is read from PIN_<ID> (e.g. PIN_ALEX) unless a custom env name is given.
 */
export type UserId = string;
export type User = { id: UserId; name: string; pinEnv: string };

function parse(raw: string | undefined): User[] {
  return (raw || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [id, name, pinEnv] = s.split(":").map((x) => x.trim());
      return { id: id.toLowerCase(), name: name || id, pinEnv: pinEnv || `PIN_${id.toUpperCase()}` };
    })
    .filter((u) => /^[a-z0-9_-]+$/.test(u.id));
}

export const USERS: User[] = parse(process.env.APP_USERS);

export function isUserId(x: unknown): x is UserId {
  return typeof x === "string" && USERS.some((u) => u.id === x);
}

export function userName(id: UserId) {
  return USERS.find((u) => u.id === id)?.name ?? id;
}
