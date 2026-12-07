"use client";
import { useCallback, useEffect, useState } from "react";
import type { BoardRow, Card } from "@/lib/stats";

type State = { me: string; today: string; cards: Card[]; board: BoardRow[] };
const DAYS = ["M", "T", "W", "T", "F", "S", "S"];
const GOAL = 4;

function b64ToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function prettyDay(ymd: string) {
  return new Date(ymd + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
}

type PushState = "unsupported" | "needs-install" | "default" | "denied" | "granted";

function pushState(): PushState {
  if (typeof window === "undefined") return "unsupported";
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return ios && !standalone ? "needs-install" : "unsupported";
  }
  if (ios && !standalone) return "needs-install";
  return Notification.permission as PushState;
}

async function subscribe(vapidKey: string): Promise<boolean> {
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(vapidKey) });
  const res = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  });
  return res.ok;
}

export default function Board({ initial, vapidKey }: { initial: State; vapidKey: string }) {
  const [state, setState] = useState<State>(initial);
  const [toast, setToast] = useState("");
  const [push, setPush] = useState<PushState>("unsupported");
  const [syncing, setSyncing] = useState(false);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 2600);
  }, []);

  const refresh = useCallback(async (sync = false) => {
    if (sync) setSyncing(true);
    try {
      const res = await fetch(`/api/state${sync ? "?sync=1" : ""}`, { cache: "no-store" });
      if (res.status === 401) return window.location.replace("/login");
      if (res.ok) setState(await res.json());
    } finally {
      if (sync) setSyncing(false);
    }
  }, []);

  useEffect(() => {
    const ps = pushState();
    setPush(ps);
    // Already allowed on this device: make sure the server has the subscription.
    if (ps === "granted" && vapidKey) subscribe(vapidKey).catch(() => {});
    else if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

    const q = new URLSearchParams(window.location.search);
    const w = q.get("whoop");
    if (w === "connected") flash("Whoop connected ✅");
    else if (w === "denied") flash("Whoop connect cancelled");
    else if (w === "failed") flash("Whoop connect failed, try again");
    else if (w === "not-configured") flash("Whoop isn't set up yet (env vars missing)");
    if (w || q.get("welcome")) window.history.replaceState(null, "", "/");

    refresh(true);
    const onVis = () => document.visibilityState === "visible" && refresh(true);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [refresh, flash, vapidKey]);

  async function enablePush() {
    if (!vapidKey) return flash("Push isn't set up yet (VAPID keys)");
    try {
      const perm = await Notification.requestPermission();
      setPush(perm as PushState);
      if (perm !== "granted") return flash("Notifications are off. Turn them on in Settings.");
      flash((await subscribe(vapidKey)) ? "Notifications on 🔔" : "Couldn't save notifications");
      refresh();
    } catch {
      flash("Couldn't turn on notifications");
    }
  }

  async function toggle(kind: "gym" | "content") {
    const mine = state.cards.find((c) => c.id === state.me)!;
    const value = kind === "gym" ? !mine.gymToday : !mine.contentToday;
    // Optimistic update.
    setState((s) => ({
      ...s,
      cards: s.cards.map((c) => {
        if (c.id !== s.me) return c;
        if (kind === "content") return { ...c, contentToday: value };
        const weekDots = c.weekDots.map((d, i) => (i === c.todayIndex ? value : d));
        return { ...c, gymToday: value, weekDots, weekGym: weekDots.filter(Boolean).length };
      }),
    }));
    const res = await fetch("/api/checkin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, value }),
    });
    if (!res.ok) flash("Didn't save, try again");
    refresh();
  }

  async function nudge(c: Card) {
    const res = await fetch("/api/nudge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to: c.id }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return flash(j.error || "Couldn't nudge");
    flash(j.delivered ? `Nudged ${c.name} 👀` : `${c.name} hasn't turned on notifications yet`);
  }

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    window.location.replace("/login");
  }

  async function disconnectWhoop() {
    if (!confirm("Disconnect your Whoop?")) return;
    await fetch("/api/whoop/disconnect", { method: "POST" });
    refresh();
  }

  const me = state.cards.find((c) => c.id === state.me)!;
  const ordered = [me, ...state.cards.filter((c) => c.id !== state.me)];

  return (
    <main className="wrap">
      <div className="top">
        <h1>ACCOUNTABLE</h1>
        <span className="date">{syncing ? "Syncing…" : prettyDay(state.today)}</span>
      </div>

      {push === "needs-install" && (
        <div className="banner"><p>Tap <b>Share → Add to Home Screen</b>, then open it from the icon to get notifications.</p></div>
      )}
      {push === "default" && (
        <div className="banner">
          <p><b>Turn on notifications</b> for the 9 PM reminder, Sunday recap and nudges.</p>
          <button className="btn primary" onClick={enablePush}>Enable</button>
        </div>
      )}
      {push === "denied" && (
        <div className="banner"><p>Notifications are blocked. Turn them on in iPhone <b>Settings → Notifications → Accountable</b>.</p></div>
      )}

      {ordered.map((c) => (
        <PersonCard
          key={c.id}
          c={c}
          isMe={c.id === state.me}
          today={state.today}
          onToggle={toggle}
          onNudge={nudge}
        />
      ))}

      <Leaderboard rows={state.board} me={state.me} />

      <div className="settings">
        {me.whoop?.connected && <button className="link" onClick={disconnectWhoop}>Disconnect Whoop</button>}
        <button className="link" onClick={logout}>Log out</button>
      </div>

      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}

function recColor(n: number) {
  return n >= 67 ? "green" : n >= 34 ? "yellow" : "red";
}

function WhoopBlock({ c, isMe, today }: { c: Card; isMe: boolean; today: string }) {
  const w = c.whoop;
  const size = isMe ? 92 : 78;
  if (!w || !w.connected) {
    const again = !!w?.needsReconnect;
    return (
      <>
        <div className="rings dim">
          <Ring size={size} value={null} max={100} color="" label="Sleep" text="–" />
          <Ring size={size} value={null} max={100} color="" label="Recovery" text="–" />
          <Ring size={size} value={null} max={21} color="" label="Strain" text="–" />
        </div>
        {isMe ? (
          <div className="whoop center">
            <a className="btn primary" href="/api/whoop/connect">{again ? "Reconnect Whoop" : "Connect Whoop"}</a>
          </div>
        ) : (
          <div className="pending center">{again ? "Whoop needs reconnect" : "Whoop not connected"}</div>
        )}
      </>
    );
  }
  const k = w.cache;
  const rec = k?.recovery != null && k.recoveryDay === today ? k.recovery : null;
  const sleep = k?.sleep != null && k.sleepDay === today ? k.sleep : null;
  const strain = k?.strain != null && k.strainDay === today ? k.strain : null;
  return (
    <>
      <div className="rings">
        <Ring size={size} value={sleep} max={100} color="var(--sleep)" label="Sleep" text={sleep != null ? `${sleep}` : "–"} pct={sleep != null} />
        <Ring size={size} value={rec} max={100} color={rec != null ? `var(--${recColor(rec)})` : "var(--track)"} label="Recovery" text={rec != null ? `${rec}` : "–"} pct={rec != null} />
        <Ring size={size} value={strain} max={21} color="var(--strain)" label="Strain" text={strain != null ? strain.toFixed(1) : "–"} />
      </div>
      {rec == null && (
        <div className="pending center">
          {k?.recoveryState === "PENDING_SCORE" ? "Recovery still scoring" : "No recovery yet today"}
          {k?.recovery != null && <> · last {k.recovery}%</>}
        </div>
      )}
    </>
  );
}

function Ring({ size, value, max, color, label, text, pct }: {
  size: number; value: number | null; max: number; color: string; label: string; text: string; pct?: boolean;
}) {
  const stroke = size * 0.075;
  const r = (size - stroke) / 2 - 1;
  const circ = 2 * Math.PI * r;
  const frac = value == null ? 0 : Math.max(0, Math.min(1, value / max));
  return (
    <div className="ring">
      <div className="ring-svg" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--track)" strokeWidth={stroke} />
          {frac > 0 && (
            <circle
              cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke}
              strokeDasharray={`${circ * frac} ${circ}`} transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          )}
        </svg>
        <span className="ring-val" style={{ fontSize: size * 0.27 }}>
          {text}{pct && <small>%</small>}
        </span>
      </div>
      <span className="ring-label">{label}</span>
    </div>
  );
}

function PersonCard({ c, isMe, today, onToggle, onNudge }: {
  c: Card; isMe: boolean; today: string;
  onToggle: (k: "gym" | "content") => void;
  onNudge: (c: Card) => void;
}) {
  const [nudging, setNudging] = useState(false);
  return (
    <section className={`card${isMe ? " me" : ""}`}>
      <div className="row">
        <span className="name">{c.leader && <span className="crown" title="Leading this week">👑</span>}{c.name}{isMe && <span className="you">you</span>}</span>
      </div>

      <WhoopBlock c={c} isMe={isMe} today={today} />

      {isMe ? (
        <div className="toggles">
          <button className={`toggle${c.gymToday ? " on" : ""}`} onClick={() => onToggle("gym")}>
            {c.gymToday ? "✓ Worked out" : "Worked out"}
            <span className="t-sub">{c.gymToday ? "tap to undo" : "tap when done"}</span>
          </button>
          <button className={`toggle${c.contentToday ? " on" : ""}`} onClick={() => onToggle("content")}>
            {c.contentToday ? "✓ Posted" : "Posted content"}
            <span className="t-sub">{c.contentToday ? "tap to undo" : "tap when done"}</span>
          </button>
        </div>
      ) : (
        <div className="status">
          <div className={`chip${c.gymToday ? " yes" : ""}`}>Gym today<b>{c.gymToday ? "Yes ✓" : "Not yet"}</b></div>
          <div className={`chip${c.contentToday ? " yes" : ""}`}>Content today<b>{c.contentToday ? "Yes ✓" : "Not yet"}</b></div>
        </div>
      )}

      <div className="week">
        <div className="dots">
          {c.weekDots.map((hit, i) => (
            <span key={i} className={`dot${hit ? " hit" : ""}${i === c.todayIndex ? " today" : ""}`}><i />{DAYS[i]}</span>
          ))}
        </div>
        <span className={`count${c.weekGym >= GOAL ? " done" : ""}`}>
          {c.weekGym}/{GOAL}<small>gym this week</small>
        </span>
      </div>

      <div className="streaks">
        <span>🔥 <b>{c.contentStreak}</b>-day content streak</span>
        <span>💪 <b>{c.gymWeekStreak}</b> {c.gymWeekStreak === 1 ? "week" : "weeks"} at 4+ gym</span>
      </div>

      {!isMe && (
        <div className="foot">
          <span className="sub">{c.push ? "" : "notifications off"}</span>
          <button
            className="btn"
            disabled={nudging}
            onClick={async () => { setNudging(true); await onNudge(c); setNudging(false); }}
          >
            Nudge 👀
          </button>
        </div>
      )}
    </section>
  );
}

function Leaderboard({ rows, me }: { rows: BoardRow[]; me: string }) {
  if (!rows?.length) return null;
  return (
    <section className="card board">
      <div className="board-title">This week</div>
      {rows.map((r) => (
        <div key={r.key} className={`board-row${r.key === "score" ? " main" : ""}`}>
          <span className="board-label">{r.label}</span>
          <div className="board-entries">
            {r.entries.map((e) => (
              <span key={e.id} className={`board-entry${e.id === r.leader ? " lead" : ""}${e.id === me ? " mine" : ""}`}>
                <span className="who">{e.id === r.leader ? "🏆 " : ""}{e.name}</span>
                <b>{e.text}</b>
              </span>
            ))}
          </div>
        </div>
      ))}
      <div className="board-foot">Score: 1 per gym day, 1 per content day, +2 for hitting 4 gym days. Resets Monday.</div>
    </section>
  );
}
