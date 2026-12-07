import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import Login from "@/components/Login";
import { USERS } from "@/lib/users";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await getUser()) redirect("/");
  return <Login users={USERS.map((u) => ({ id: u.id, name: u.name }))} />;
}
