import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { buildCards } from "@/lib/stats";
import Board from "@/components/Board";

export const dynamic = "force-dynamic";

export default async function Home() {
  const me = await getUser();
  if (!me) redirect("/login");
  const data = await buildCards();
  return <Board initial={{ me, ...data }} vapidKey={process.env.VAPID_PUBLIC_KEY || ""} />;
}
