"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "./api";

interface Group { code: string | null; picks: { friend: string; dish: string; quantity: number }[] }

/** The host's share button, and the list of what friends added. */
export function GroupShare({ onPick }: { onPick: () => void }) {
  const [group, setGroup] = useState<Group>({ code: null, picks: [] });
  const [status, setStatus] = useState("");
  const seen = useRef(0);
  const link = group.code && `${window.location.origin}/g/${group.code}`;

  useEffect(() => { api<Group>("/api/group").then(setGroup).catch(() => {}); }, []);

  // Only checks for new picks while a link is open.
  useEffect(() => {
    if (!group.code) return;
    const timer = setInterval(() => { api<Group>("/api/group").then(setGroup).catch(() => {}); }, 5000);
    return () => clearInterval(timer);
  }, [group.code]);

  useEffect(() => {
    if (group.picks.length > seen.current) onPick();
    seen.current = group.picks.length;
  }, [group.picks.length, onPick]);

  async function open() {
    try { setGroup(await api<Group>("/api/group", "POST")); } catch (e) { setStatus((e as Error).message); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(link!); setStatus("Link copied."); } catch { setStatus("Select the link and copy it."); }
  }

  if (!link) return <div className="share"><button className="link" onClick={open}>Let friends add dishes</button>{status && <p role="status">{status}</p>}</div>;
  return (
    <div className="share">
      <p>Send this link to friends. It works for 6 hours, or until you order.</p>
      <code>{link}</code>
      <button className="link" onClick={copy}>Copy link</button>
      {status && <p role="status">{status}</p>}
      {group.picks.length > 0 && <ul>{group.picks.map((p, i) => <li key={i}>{p.friend} added {p.quantity} × {p.dish}</li>)}</ul>}
    </div>
  );
}
