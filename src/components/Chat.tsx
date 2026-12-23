"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isToolUIPart, type UIMessage } from "ai";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { Favourite } from "@/lib/services/favourites";
import { api, rupees, type Cart } from "./api";
import { CartTicket } from "./CartTicket";
import { Message } from "./Message";
import { useVoice, type VoiceLanguage } from "./useVoice";

interface Props { userId: string; name: string; address: string; usual: Favourite | null }

const textOf = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
const readable = (error: Error) => { try { return JSON.parse(error.message).error.message as string; } catch { return error.message; } };

export function Chat({ userId, name, address, usual }: Props) {
  const storageKey = `twiggy-chat-${userId}`;
  const { messages, setMessages, sendMessage, status, error, stop, regenerate } = useChat({ transport: new DefaultChatTransport({ api: "/api/chat" }) });
  const [draft, setDraft] = useState("");
  const [cart, setCart] = useState<Cart | null>(null);
  const [cartError, setCartError] = useState("");
  const [cartBusy, setCartBusy] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [language, setLanguage] = useState<VoiceLanguage>("en-IN");
  const end = useRef<HTMLDivElement>(null);
  const spokenAloud = useRef(false);
  const busy = status === "submitted" || status === "streaming";

  const say = useCallback((text: string) => {
    if (!text.trim() || busy) return;
    setTicketOpen(false);
    setDraft("");
    void sendMessage({ text: text.trim() });
  }, [busy, sendMessage]);

  const voice = useVoice(language, useCallback((text: string) => { spokenAloud.current = true; say(text); }, [say]));

  // The chat survives a reload in this tab. The cart and orders live on the server.
  useEffect(() => {
    const saved = sessionStorage.getItem(storageKey);
    if (saved) setMessages(JSON.parse(saved));
  }, [setMessages, storageKey]);
  useEffect(() => {
    if (status === "ready" && messages.length > 0) sessionStorage.setItem(storageKey, JSON.stringify(messages));
  }, [messages, status, storageKey]);

  // Refresh the ticket whenever a tool finishes, while the reply is still streaming.
  const finishedTools = messages.reduce((n, m) => n + m.parts.filter((p) => isToolUIPart(p) && p.state === "output-available").length, 0);
  const refreshCart = useCallback(() => { api<Cart>("/api/cart").then(setCart).catch((e: Error) => setCartError(e.message)); }, []);
  useEffect(refreshCart, [finishedTools, refreshCart]);

  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages, status]);

  // A spoken question gets a spoken answer.
  useEffect(() => {
    const last = messages.at(-1);
    if (status === "ready" && spokenAloud.current && last?.role === "assistant") {
      spokenAloud.current = false;
      voice.speak(textOf(last));
    }
  }, [messages, status, voice]);

  async function setQuantity(dishId: string, quantity: number) {
    setCartBusy(true);
    setCartError("");
    try { setCart(await api<Cart>("/api/cart", "POST", { dish_id: dishId, quantity, mode: "set" })); }
    catch (e) { setCartError((e as Error).message); }
    setCartBusy(false);
  }

  const submit = (event: FormEvent) => { event.preventDefault(); say(draft); };
  const starters = [
    ...(usual ? [`My usual: ${usual.name} from ${usual.restaurant}`] : []),
    "Something spicy under ₹300 in 30 minutes", "Kuch halka sa khana hai", "Dinner for two under ₹600",
  ].slice(0, 3);
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;

  return (
    <div className="shell">
      <header className="bar">
        <span className="brand">Twiggy Genie</span>
        {messages.length > 0 && <button className="link" disabled={busy} onClick={() => { sessionStorage.removeItem(storageKey); setMessages([]); }}>New chat</button>}
        <Link href="/account">Account</Link>
      </header>
      <main className="talk">
        <div className="feed">
          {messages.length === 0 && (
            <section className="opening">
              <h1>What are you hungry for{name === "Guest" ? "" : `, ${name.split(" ")[0]}`}?</h1>
              <ul>{starters.map((s) => <li key={s}><button onClick={() => say(s)}>{s}</button></li>)}</ul>
            </section>
          )}
          {messages.map((m, i) => <Message key={m.id} message={m} active={!busy && i === messages.length - 1} onSay={say} />)}
          {status === "submitted" && <p className="thinking" role="status">Genie is thinking…</p>}
          {error && <p className="error" role="alert">{readable(error)} <button className="link" onClick={() => regenerate()}>Try again</button></p>}
          <div ref={end} />
        </div>
        <form className="composer" onSubmit={submit}>
          {voice.error && <p className="error" role="alert">{voice.error}</p>}
          <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000} aria-label="Message to Genie" placeholder={voice.listening ? "Listening…" : "Type what you feel like eating"} autoFocus />
          {voice.supported && (
            <>
              <button type="button" className="round" disabled={busy} aria-pressed={voice.listening} aria-label={voice.listening ? "Stop listening" : "Speak your order"} onClick={voice.toggle}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
              </button>
              <select aria-label="Voice language" value={language} onChange={(e) => setLanguage(e.target.value as VoiceLanguage)}><option value="en-IN">English</option><option value="hi-IN">हिन्दी</option></select>
            </>
          )}
          {busy ? <button type="button" className="secondary" onClick={stop}>Stop</button> : <button className="primary" disabled={!draft.trim()}>Send</button>}
        </form>
      </main>
      <aside className={ticketOpen ? "counter open" : "counter"} aria-label="Your order">
        <button className="peek" aria-expanded={ticketOpen} onClick={() => setTicketOpen(!ticketOpen)}>
          <span>{count === 0 ? "Your order is empty" : `${count} ${count === 1 ? "item" : "items"}`}</span>{count > 0 && <b>{rupees(cart!.total)}</b>}
        </button>
        <CartTicket cart={cart} address={address} busy={cartBusy || busy} error={cartError} onQuantity={setQuantity} onCheckout={() => say("Show me the order summary")} onFriendPick={refreshCart} />
      </aside>
    </div>
  );
}
