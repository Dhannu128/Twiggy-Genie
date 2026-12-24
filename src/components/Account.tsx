"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AREAS } from "@/lib/domain/locations";
import type { NewProfile } from "@/lib/services/auth";
import { api, orderAgain, rupees, type TrackedOrder } from "./api";
import { Brand } from "./Brand";
import { CopyButton } from "./CopyButton";
import { DishPhoto } from "./DishPhoto";
import { ProfileFields, readProfile } from "./ProfileFields";

export function Account({ name, profile, orders, mcpLink }: { name: string; profile: NewProfile; orders: TrackedOrder[]; mcpLink: string }) {
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [token, setToken] = useState("");
  const [disconnected, setDisconnected] = useState(false);
  // Stored as "street, area, city". The area is found by its coordinates.
  const area = AREAS[profile.city].find((a) => a.lat === profile.lat && a.lng === profile.lng)?.name;
  const street = profile.address.replace(`, ${area}, ${profile.city}`, "");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await api("/api/profile", "PUT", readProfile(new FormData(event.currentTarget)));
      setNote({ ok: true, text: "Saved. Genie uses this from your next message." });
    } catch (e) { setNote({ ok: false, text: (e as Error).message }); }
  }
  async function newToken() { setToken((await api<{ token: string }>("/api/tokens", "POST")).token); }
  async function disconnect() { await api("/api/tokens", "DELETE"); setToken(""); setDisconnected(true); }
  async function logOut() { await api("/api/auth/logout", "POST"); window.location.assign("/"); }

  return (
    <div className="account">
      <header className="bar"><Brand /><nav><Link className="link" href="/">Back to chat</Link><button className="link" onClick={logOut}>Log out</button></nav></header>
      <main>
        <section>
          <h1>{name === "Guest" ? "Your profile" : `${name.split(" ")[0]}’s profile`}</h1>
          <form onSubmit={save}>
            <ProfileFields initial={{ ...profile, area, address: street }} />
            {note && <p className={note.ok ? "saved" : "error"} role="status">{note.text}</p>}
            <button className="primary">Save profile</button>
          </form>
        </section>
        <section>
          <h2>Past orders</h2>
          {orders.length === 0 ? <p>No orders yet. Once you order, it shows up here and Genie remembers what you like.</p> : (
            <ul className="history">{orders.map((o) => (
              <li key={o.order_id}><DishPhoto name={o.items[0]!.name} /><strong>{o.restaurant.name}</strong><b>{rupees(o.total)}</b>
                <span>{o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</span><Link className="link" href={`/?ask=${encodeURIComponent(orderAgain(o))}`}>Order again</Link></li>
            ))}</ul>
          )}
          <h2 id="assistant">Order from Claude or ChatGPT</h2>
          <p>Twiggy is also an MCP server, so other assistants can order for you. Add this link in Claude, ChatGPT, Cursor or VS Code, log in once and press Allow. Your diet and allergies come along.</p>
          <p className="token"><code>{mcpLink}</code><CopyButton text={mcpLink} label="Copy link" /></p>
          <p className="hint">In Claude: open Settings, then Connectors, then Add custom connector, and paste the link. Then ask, “Order me something spicy from Twiggy.”</p>
          {token
            ? <p className="token"><code>{token}</code><CopyButton text={token} label="Copy token" /> Copy it now. It is shown only once and works for 60 days.</p>
            : <p className="hint">Does the app ask for a token instead? <button className="link" onClick={newToken}>Create a token</button></p>}
          <p className="hint">{disconnected
            ? <span role="status">Every assistant is disconnected. Connect one again whenever you like.</span>
            : <button className="link" onClick={disconnect}>Disconnect every assistant</button>}</p>
        </section>
      </main>
    </div>
  );
}
