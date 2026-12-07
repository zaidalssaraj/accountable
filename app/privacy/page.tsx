export const metadata = { title: "Privacy · Accountable" };

export default function Privacy() {
  return (
    <main className="wrap legal">
      <h1>Privacy Policy</h1>
      <p className="date">Last updated December 6, 2026</p>
      <p>Accountable is a private app used by a small group of friends to keep each other accountable on workouts and content. It is not open to the public.</p>
      <h2>What we collect</h2>
      <ul>
        <li>Your display name and a 4-digit PIN to log in.</li>
        <li>Daily check-ins you tap: worked out yes/no, posted content yes/no.</li>
        <li>If you connect WHOOP: your latest recovery score, sleep performance and day strain, plus the access tokens needed to read them.</li>
        <li>A push notification subscription for your device, if you turn notifications on.</li>
      </ul>
      <h2>How it's used</h2>
      <p>Only to show your card to the other members of the group, calculate streaks and weekly gym counts, and send reminders, the Sunday recap and nudges. We read only recovery, sleep and cycle (strain) data from WHOOP. Nothing is sold, shared with advertisers or used for anything else.</p>
      <h2>Storage</h2>
      <p>Data is stored in a private database hosted on Vercel and Neon. WHOOP tokens are encrypted. Only group members can see the app after logging in.</p>
      <h2>Your choices</h2>
      <p>You can disconnect WHOOP at any time from the app (this deletes your stored tokens) or revoke access in your WHOOP account. Ask the person who runs the app to delete all of your data.</p>
    </main>
  );
}
