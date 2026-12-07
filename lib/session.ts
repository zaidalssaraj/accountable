import { cookies } from "next/headers";
import { sign, safeEqual } from "./crypto";
import { isUserId, type UserId } from "./users";

const COOKIE = "acc_session";
const MAX_AGE = 60 * 60 * 24 * 400; // ~13 months

export async function getUser(): Promise<UserId | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  const [user, exp, sig] = raw.split(".");
  if (!user || !exp || !sig) return null;
  try {
    if (!safeEqual(sig, sign(`${user}.${exp}`))) return null;
  } catch {
    return null;
  }
  if (Number(exp) < Date.now() / 1000) return null;
  return isUserId(user) ? user : null;
}

export async function setSession(user: UserId) {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  const value = `${user}.${exp}.${sign(`${user}.${exp}`)}`;
  (await cookies()).set(COOKIE, value, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: MAX_AGE,
  });
}

export async function clearSession() {
  (await cookies()).delete(COOKIE);
}
