"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isToolUIPart, type UIMessage } from "ai";
import { ArrowUp, MapPin, Mic, ShieldCheck, Square } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Drawer } from "vaul";
import { statedLimit } from "@/agent/spending-limit";
import type { Diet } from "@/lib/domain/types";
import type { Favourite } from "@/lib/services/favourites";
import { api, rupees, type Cart } from "./api";
import { Brand } from "./Brand";
import { DishArt } from "./DishArt";
import type { CartChange } from "./DishRows";
import { awaitsYes, Message } from "./Message";
import { OrderPanel } from "./OrderPanel";
import { STAGES, stageOf } from "./OrderTracker";
import { DIET_LABEL } from "./ProfileFields";
import { useOrders } from "./useOrders";
import { useVoice, type VoiceLanguage } from "./useVoice";
import { VegMark } from "./VegMark";

interface Props { userId: string; name: string; address: string; diet: Diet; allergens: string[]; usual: Favourite | null }

const textOf = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
const readable = (error: Error) => { try { return JSON.parse(error.message).error.message as string; } catch { return error.message; } };

/** One tap for each cuisine in the catalogue, with a dish everybody can eat as its picture. */
const CRAVINGS = [
  ["South Indian", "Masala Dosa"], ["Biryani", "Veg Dum Biryani"], ["Street Food", "Pani Puri"], ["Chinese", "Veg Hakka Noodles"],
  ["North Indian", "Paneer Butter Masala"], ["Healthy", "Quinoa Salad"], ["Desserts", "Gulab Jamun"],
] as const;

export function Chat({ userId, name, address, diet, allergens, usual }: Props) {
  const storageKey = `twiggy-chat-${userId}`;
  const { messages, setMessages, sendMessage, status, error, stop, regenerate } = useChat({ transport: new DefaultChatTransport({ api: "/api/chat" }) });
  const { orders, refresh: refreshOrders, cancel } = useOrders();
  const [draft, setDraft] = useState("");
  const [cart, setCart] = useState<Cart | null>(null);
  const [cartError, setCartError] = useState("");
  const [cartBusy, setCartBusy] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [language, setLanguage] = useState<VoiceLanguage>("en-IN");
  const turn = useRef<HTMLDivElement>(null);
  const spokenAloud = useRef(false);
  const busy = status === "submitted" || status === "streaming";

  const say = useCallback((text: string) => {
    if (!text.trim() || busy) return;
    setSheetOpen(false);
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

  // Refresh the thali and the orders whenever a tool finishes, while the reply is still streaming.
  const finishedTools = messages.reduce((n, m) => n + m.parts.filter((p) => isToolUIPart(p) && p.state === "output-available").length, 0);
  const refreshCart = useCallback(() => { api<Cart>("/api/cart").then(setCart).catch((e: Error) => setCartError(e.message)); }, []);
  useEffect(() => { refreshCart(); refreshOrders(); }, [finishedTools, refreshCart, refreshOrders]);

  // Each question moves to the top once and stays there, so the reply can be read from its start while it streams.
  const lastAsk = messages.findLastIndex((m) => m.role === "user");
  useEffect(() => { turn.current?.scrollIntoView({ block: "start" }); }, [lastAsk]);

  // A spoken question gets a spoken answer.
  useEffect(() => {
    const last = messages.at(-1);
    if (status === "ready" && spokenAloud.current && last?.role === "assistant") {
      spokenAloud.current = false;
      voice.speak(textOf(last));
    }
  }, [messages, status, voice]);

  /** Dishes are added without the model, so it takes no wait. The server applies the same rules either way. */
  const changeCart = async (change: CartChange) => setCart(await api<Cart>("/api/cart", "POST", { mode: "set", ...change }));

  async function setQuantity(dish_id: string, quantity: number) {
    setCartBusy(true);
    setCartError("");
    try { await changeCart({ dish_id, quantity }); } catch (e) { setCartError((e as Error).message); }
    setCartBusy(false);
  }

  const submit = (event: FormEvent) => { event.preventDefault(); say(draft); };
  const starters = [
    ...(usual ? [`My usual: ${usual.name} from ${usual.restaurant}`] : []),
    "Something spicy under ₹300 in 30 minutes", "Kuch halka sa khana hai", "Dinner for two under ₹600",
  ].slice(0, 3);
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  const newest = orders[0] ?? null;
  const limits = [DIET_LABEL[diet], ...allergens.map((a) => `no ${a}`)].join(", ");
  const show = (m: UIMessage, i: number) => <Message key={m.id} message={m} active={!busy && i === messages.length - 1} busy={busy} cart={cart} orders={orders} limits={limits}
    onSay={say} onCancel={cancel} onChange={changeCart} />;

  // "Under 300" holds until the order is placed. Going above it takes the person's own words, so the button says them.
  const limit = statedLimit(messages);
  const overLimit = limit !== null && cart !== null && cart.total > limit;

  const panel = (
    <OrderPanel cart={cart} order={newest} address={address} busy={cartBusy || busy} error={cartError} awaitingYes={!busy && awaitsYes(messages.at(-1), cart)} onQuantity={setQuantity} onFriendPick={refreshCart}
      statedLimit={overLimit ? limit : null}
      onCheckout={() => say(overLimit ? `₹${cart!.total} is fine. Show me the order summary` : "Show me the order summary")}
      onOrderAgain={(o) => say(`Order the same again: ${o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} from ${o.restaurant.name}`)} />
  );

  return (
    <div className="shell">
      <header className="bar">
        <Brand />
        <Link className="knows" href="/account" aria-label={`Genie orders for: ${DIET_LABEL[diet]}, ${allergens.length ? `no ${allergens.join(", ")}` : "no allergies"}, ${address}. Change this in your profile.`}>
          <span><VegMark type={diet === "nonveg" ? "nonveg" : diet === "eggetarian" ? "egg" : "veg"} />{DIET_LABEL[diet]}</span>
          {allergens.length > 0 && <span><ShieldCheck />No {allergens.join(", ")}</span>}
          <span className="place"><MapPin />{address}</span>
        </Link>
        <nav>
          {messages.length > 0 && <button className="link" disabled={busy} onClick={() => { sessionStorage.removeItem(storageKey); setMessages([]); }}>New chat</button>}
          <Link className="link" href="/account">Profile</Link>
        </nav>
      </header>
      <main className="talk">
        <div className="feed">
          {messages.length === 0 && (
            <section className="opening">
              <h1>What are you hungry for{name === "Guest" ? "" : `, ${name.split(" ")[0]}`}?</h1>
              <ul className="cravings">
                {CRAVINGS.map(([cuisine, dish]) => <li key={cuisine}><button onClick={() => say(`Show me ${cuisine} dishes`)}><DishArt name={dish} />{cuisine}</button></li>)}
              </ul>
              <h2>Or say it your way</h2>
              <ul className="starters">{starters.map((s) => <li key={s}><button onClick={() => say(s)}>{s}</button></li>)}</ul>
            </section>
          )}
          {messages.slice(0, Math.max(0, lastAsk)).map(show)}
          {messages.length > 0 && (
            <div className="turn" ref={turn}>
              {messages.slice(Math.max(0, lastAsk)).map((m, i) => show(m, i + Math.max(0, lastAsk)))}
              {status === "submitted" && <p className="working" role="status">Genie is thinking</p>}
              {error && <p className="error" role="alert">{readable(error)} <button className="link" onClick={() => regenerate()}>Try again</button></p>}
            </div>
          )}
        </div>
        <form className="composer" onSubmit={submit}>
          {voice.error && <p className="error" role="alert">{voice.error}</p>}
          <div className="box">
            <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000} aria-label="Message to Genie" placeholder={voice.listening ? "Listening" : "What sounds good?"} autoFocus />
            {voice.supported && (
              <>
                <select aria-label="Voice language" value={language} onChange={(e) => setLanguage(e.target.value as VoiceLanguage)}><option value="en-IN">EN</option><option value="hi-IN">हिं</option></select>
                <button type="button" className="round" disabled={busy} aria-pressed={voice.listening} aria-label={voice.listening ? "Stop listening" : "Speak your order"} onClick={voice.toggle}><Mic /></button>
              </>
            )}
            {busy ? <button type="button" className="round send" aria-label="Stop" onClick={stop}><Square /></button>
              : <button className="round send" aria-label="Send" disabled={!draft.trim()}><ArrowUp /></button>}
          </div>
        </form>
      </main>
      <aside className="counter" aria-label="Your order">{panel}</aside>
      {/* On a phone the same panel is a sheet that opens from a bar at the bottom. */}
      <Drawer.Root open={sheetOpen} onOpenChange={setSheetOpen}>
        <Drawer.Trigger className="peek">
          <span>{count > 0 ? `${count} on your thali` : newest && newest.status !== "CANCELLED" ? STAGES[stageOf(newest)]![1] : "Your thali is empty"}</span>
          {count > 0 && <b>{rupees(cart!.total)}</b>}
        </Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="veil" />
          <Drawer.Content className="sheet" aria-describedby={undefined}><Drawer.Handle /><Drawer.Title className="unseen">Your order</Drawer.Title>{panel}</Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  );
}
