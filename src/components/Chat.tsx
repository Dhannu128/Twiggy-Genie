"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isToolUIPart, type UIMessage } from "ai";
import { ArrowUp, ChevronUp, CircleUser, MapPin, Mic, ShieldCheck, Square, SquarePen } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Drawer } from "vaul";
import type { Direct } from "@/agent/direct";
import { forRetry } from "@/agent/retry";
import { statedLimit } from "@/agent/spending-limit";
import type { Diet } from "@/lib/domain/types";
import type { Favourite } from "@/lib/services/favourites";
import { api, orderAgain, readable, rupees, type Cart } from "./api";
import { Brand } from "./Brand";
import type { CartChange } from "./DishRows";
import { Home } from "./Home";
import { awaitsYes, Message } from "./Message";
import { OrderPanel } from "./OrderPanel";
import { ThemeButton } from "./ThemeButton";
import { STAGES, stageOf } from "./OrderTracker";
import { DIET_LABEL } from "./ProfileFields";
import { useOrders } from "./useOrders";
import { useVoice, type VoiceLanguage } from "./useVoice";
import { VegMark } from "./VegMark";

interface Props { userId: string; name: string; address: string; diet: Diet; allergens: string[]; usual: Favourite | null; hour: number; ask: string }

const textOf = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");

/** A first question that fits the time of day in India. */
const forNow = (hour: number) =>
  hour < 5 ? "Something light, it is late" : hour < 11 ? "Breakfast under ₹150" : hour < 16 ? "A quick lunch in 25 minutes" : hour < 19 ? "An evening snack, chatpata" : "Dinner for two under ₹600";

export function Chat({ userId, name, address, diet, allergens, usual, hour, ask }: Props) {
  const storageKey = `twiggy-chat-${userId}`;
  const [language, setLanguage] = useState<VoiceLanguage>("en-IN");
  const [draft, setDraft] = useState(ask);
  /** The words in the box came from the microphone. */
  const dictated = useRef(false);
  /** The question on its way was spoken, so its answer is read out. */
  const answerAloud = useRef(false);
  const voice = useVoice(language, useCallback((text: string) => { dictated.current = true; setDraft(text); }, []));
  const { messages, setMessages, sendMessage, status, error, stop, regenerate } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
    // This runs once for each reply, when it is complete. An older reply can never be read out here.
    onFinish: ({ message, isAbort, isError }) => {
      if (isAbort || isError) return;
      setNews(textOf(message).replace(/[*_#`]/g, ""));
      if (answerAloud.current) voice.speak(textOf(message));
    },
  });
  const { orders, refresh: refreshOrders, cancel } = useOrders();
  const [cart, setCart] = useState<Cart | null>(null);
  const [cartError, setCartError] = useState("");
  const [cartBusy, setCartBusy] = useState(false);
  /** Read by screen readers only: a finished reply, or what is on the thali after a tap. */
  const [news, setNews] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const turn = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";

  const { quiet } = voice;
  const say = useCallback((text: string, pressed?: Direct, spoken = false) => {
    if (!text.trim() || busy) return;
    quiet();
    answerAloud.current = spoken;
    dictated.current = false;
    setSheetOpen(false);
    setDraft("");
    void sendMessage({ text: text.trim() }, { body: { pressed } });
  }, [busy, quiet, sendMessage]);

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
  // A pressed button such as "Place order" is gone once Genie answers. The keyboard then goes on from the answer.
  useEffect(() => { if (document.activeElement === document.body) turn.current?.focus({ preventScroll: true }); }, [lastAsk, busy]);

  function tryAgain() {
    const rest = forRetry(messages);
    if (rest.at(-1)?.role !== "assistant") return void regenerate();
    setMessages(rest);
    void sendMessage();
  }

  /** Dishes are added without the model, so it takes no wait. The server applies the same rules either way. */
  const changeCart = async (change: CartChange) => {
    const changed = await api<Cart>("/api/cart", "POST", { mode: "set", ...change });
    setCart(changed);
    setNews(changed.items.length > 0 ? `On your thali: ${changed.items.map((i) => `${i.quantity} ${i.name}`).join(", ")}. Total ${rupees(changed.total)}.` : "Your thali is empty.");
  };

  async function setQuantity(dish_id: string, quantity: number) {
    setCartBusy(true);
    setCartError("");
    try { await changeCart({ dish_id, quantity }); } catch (e) { setCartError((e as Error).message); }
    setCartBusy(false);
  }

  const forgetLimits = () => { api<Cart>("/api/cart", "DELETE").then(setCart).catch((e: Error) => setCartError(e.message)); };

  const submit = (event: FormEvent) => { event.preventDefault(); say(draft, undefined, dictated.current); };
  const starters = [
    ...(usual ? [`My usual: ${usual.name} from ${usual.restaurant}`] : []),
    "Something spicy under ₹300 in 30 minutes", "Kuch halka sa khana hai", forNow(hour),
  ].slice(0, 3);
  const fresh = messages.length === 0;
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  const newest = orders[0] ?? null;
  const limits = [DIET_LABEL[diet].toLowerCase(), ...allergens.map((a) => `no ${a}`)].join(", ");
  const show = (m: UIMessage, i: number) => <Message key={m.id} message={m} active={!busy && i === messages.length - 1} busy={busy} cart={cart} orders={orders} limits={limits}
    onSay={say} onCancel={cancel} onChange={changeCart} />;

  // "Under 300" holds until the order is placed. Going above it takes the person's own words, so the button says them.
  const limit = statedLimit(messages);
  const overLimit = limit !== null && cart !== null && cart.total > limit;

  const panel = (
    <OrderPanel cart={cart} order={newest} address={address} busy={cartBusy || busy} error={cartError} awaitingYes={!busy && awaitsYes(messages.at(-1), cart)} onQuantity={setQuantity} onForgetLimits={forgetLimits} onFriendPick={refreshCart}
      statedLimit={overLimit ? limit : null}
      onCheckout={() => say(overLimit ? `₹${cart!.total} is fine. Show me the order summary` : "Show me the order summary", "review")}
      onOrderAgain={(o) => say(orderAgain(o))} />
  );

  return (
    <div className="shell">
      <p className="unseen" role="status">{news}</p>
      <header className="bar">
        <Brand />
        <Link className="knows" href="/account">
          <span className="unseen">Genie orders for: </span>
          <span><VegMark type={diet === "nonveg" ? "nonveg" : diet === "eggetarian" ? "egg" : "veg"} />{DIET_LABEL[diet]}</span>
          {allergens.length > 0 && <span><ShieldCheck /><i>No {allergens.join(", ")}</i></span>}
          <span className="place"><MapPin />{address}</span>
        </Link>
        <nav>
          {!fresh && <button className="link" disabled={busy} onClick={() => { quiet(); sessionStorage.removeItem(storageKey); setMessages([]); }}><SquarePen aria-hidden="true" /><span>New chat</span></button>}
          <Link className="link wide" href="/account#assistant">Use it in Claude</Link>
          <ThemeButton />
          <Link className="link" href="/account"><CircleUser aria-hidden="true" /><span>Profile</span></Link>
        </nav>
      </header>
      <main className={fresh ? "talk fresh" : "talk"}>
        {fresh ? (
            <div className="home">
              <h1><span>What are you hungry for{name === "Guest" ? "" : `, ${name.split(" ")[0]}`}?</span></h1>
              <Home starters={starters} limits={limits} cart={cart} busy={busy || cartBusy} onSay={say} onChange={changeCart} />
            </div>
        ) : <div className="feed">
          <h1 className="unseen">Your chat with Genie</h1>
          {messages.slice(0, Math.max(0, lastAsk)).map(show)}
            <div className="turn" ref={turn} tabIndex={-1}>
              {messages.slice(Math.max(0, lastAsk)).map((m, i) => show(m, i + Math.max(0, lastAsk)))}
              {status === "submitted" && <p className="working" role="status">Genie is thinking</p>}
              {error && <p className="error" role="alert">{readable(error)} <button className="link" onClick={tryAgain}>Try again</button></p>}
            </div>
        </div>}
        <form className="composer" onSubmit={submit}>
          {voice.error && <p className="error" role="alert">{voice.error}</p>}
          <div className="box">
            <input value={draft} onChange={(e) => { dictated.current = false; setDraft(e.target.value); }} maxLength={1000} aria-label="Message to Genie" placeholder={voice.listening ? "Listening" : "What sounds good?"} autoFocus />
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
        {(count > 0 || (newest && newest.status !== "CANCELLED")) && (
          <Drawer.Trigger className="peek">
            <span>{count > 0 ? `${count} on your thali, ${rupees(cart!.total)}` : `${newest!.restaurant.name}: ${STAGES[stageOf(newest!)]![1].toLowerCase()}`}</span>
            <b>{count > 0 ? "View" : "Track"}<ChevronUp aria-hidden="true" /></b>
          </Drawer.Trigger>
        )}
        <Drawer.Portal>
          <Drawer.Overlay className="veil" />
          <Drawer.Content className="sheet" aria-describedby={undefined}><Drawer.Handle /><Drawer.Title className="unseen">Your order</Drawer.Title>{panel}</Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  );
}
