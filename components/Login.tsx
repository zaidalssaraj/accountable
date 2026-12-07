"use client";
import { useState } from "react";

type U = { id: string; name: string };

export default function Login({ users }: { users: U[] }) {
  const [who, setWho] = useState<U | null>(null);
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(full: string) {
    setBusy(true);
    setErr("");
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user: who!.id, pin: full }),
    });
    if (res.ok) {
      window.location.replace("/?welcome=1");
      return;
    }
    const j = await res.json().catch(() => ({}));
    setErr(j.error || "Something went wrong.");
    setPin("");
    setBusy(false);
  }

  function press(d: string) {
    if (busy || pin.length >= 4) return;
    const next = pin + d;
    setPin(next);
    if (next.length === 4) submit(next);
  }

  if (!who) {
    return (
      <main className="login">
        <h1>ACCOUNTABLE</h1>
        <p>Who are you?</p>
        <div className="names">
          {users.map((u) => (
            <button key={u.id} className="btn" onClick={() => setWho(u)}>{u.name}</button>
          ))}
        </div>
      </main>
    );
  }

  return (
    <main className="login">
      <h1>Hey {who.name}</h1>
      <p>Enter your PIN</p>
      <div className="pin">
        {[0, 1, 2, 3].map((i) => <span key={i} className={i < pin.length ? "f" : ""}>{i < pin.length ? "•" : ""}</span>)}
      </div>
      <div className="err">{err}</div>
      <div className="pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => <button key={d} onClick={() => press(d)}>{d}</button>)}
        <button className="ghost" onClick={() => { setWho(null); setPin(""); setErr(""); }}>Back</button>
        <button onClick={() => press("0")}>0</button>
        <button className="ghost" onClick={() => setPin(pin.slice(0, -1))}>Delete</button>
      </div>
    </main>
  );
}
