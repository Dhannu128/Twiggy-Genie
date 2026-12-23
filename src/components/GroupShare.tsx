"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { CopyButton } from "./CopyButton";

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
  if (!link) return <div className="share"><button className="link" onClick={open}>Let friends add dishes</button>{status && <p role="status">{status}</p>}</div>;
  return (
    <div className="share">
      <p>Friends pick their own dishes, with their own allergies, onto this thali. The link works for 6 hours, or until you order.</p>
      <code>{link}</code>
      <p className="actions">
        <a className="secondary" href={`https://wa.me/?text=${encodeURIComponent(`Add your dish to my Twiggy order: ${link}`)}`} target="_blank" rel="noreferrer">Send on WhatsApp</a>
        <CopyButton text={link} label="Copy link" />
      </p>
      {group.picks.length > 0 && <ul>{group.picks.map((p, i) => <li key={i}>{p.friend} added {p.quantity} × {p.dish}</li>)}</ul>}
    </div>
  );
}
