"use client";
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { ChevronDown, ShieldCheck } from "lucide-react";
import { useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import type { Direct } from "@/agent/direct";
import { rupees, type Cart, type Menu, type Preview, type Search, type TrackedOrder } from "./api";
import { DishRows, type CartChange, type OnChange } from "./DishRows";
import { OrderTracker } from "./OrderTracker";
import { VegMark } from "./VegMark";

/** What a tap says in the chat. Buttons with one fixed meaning also name it, and then no model is needed. */
export type Say = (text: string, pressed?: Direct) => void;

type ToolPart = Extract<UIMessage["parts"][number], { toolCallId: string }>;
interface McpOutput { isError?: boolean; structuredContent?: any; content?: { text?: string }[] }

const DOING: Record<string, string> = {
  search_restaurants: "Searching restaurants", get_menu: "Reading the menu", add_to_cart: "Updating your thali", view_cart: "Checking your thali",
  preview_order: "Preparing the summary", place_order: "Placing the order", track_order: "Checking your order", cancel_order: "Cancelling the order",
};

const DONE: Record<string, string> = {
  search_restaurants: "searched restaurants", get_menu: "read the menu", add_to_cart: "updated your thali", view_cart: "checked your thali",
  preview_order: "prepared the summary", place_order: "placed the order", track_order: "checked your order", cancel_order: "cancelled the order",
};

const outputOf = (part: ToolPart) => (part.state === "output-available" ? (part.output as McpOutput) : undefined);

function outcome(part: ToolPart): string {
  if (part.state === "output-error") return "failed";
  const output = outputOf(part);
  if (!output) return "working";
  if (output.isError) {
    try { return JSON.parse(output.content![0]!.text!).error.message; } catch { return "refused"; }
  }
  const data = output.structuredContent ?? {};
  switch (getToolName(part)) {
    case "search_restaurants": return `${data.total_restaurants} found`;
    case "get_menu": return data.restaurant.name;
    case "add_to_cart": case "view_cart": case "preview_order": return data.items.length ? rupees(data.total) : "empty";
    case "place_order": return data.status === "ORDER_PLACED" ? "placed" : "needs a second yes";
    default: return data.status?.toLowerCase().replaceAll("_", " ") ?? "done";
  }
}

/** What Genie did, in words. Opening it shows the exact MCP calls. */
function Trace({ parts }: { parts: ToolPart[] }) {
  const running = parts.find((p) => p.state === "input-streaming" || p.state === "input-available");
  // Only steps that worked are claimed as done. A refused one shows its reason inside.
  const done = [...new Set(parts.filter((p) => outputOf(p) && !outputOf(p)!.isError && outcome(p) !== "needs a second yes").map((p) => DONE[getToolName(p)]))];
  return (
    <details className="trace">
      <summary>{running ? <span className="working">{DOING[getToolName(running)]}</span> : done.length ? `Genie ${done.join(", ")}` : "See what Genie tried"}<ChevronDown aria-hidden="true" /></summary>
      <ol>
        {parts.map((part) => (
          <li key={part.toolCallId}>
            <strong>{DOING[getToolName(part)] ?? getToolName(part)}</strong> <span>{outcome(part)}</span>
            <code>{getToolName(part)}({part.input ? JSON.stringify(part.input) : ""})</code>
          </li>
        ))}
      </ol>
    </details>
  );
}

const SHOWN_AT_FIRST = 6;

/** The dishes of a search or a menu. Adding one goes straight to the cart, which checks every rule again. */
function Dishes({ search, menu, cart, busy, onChange }: { search?: Search; menu?: Menu; cart: Cart | null; busy: boolean; onChange: OnChange }) {
  const [all, setAll] = useState(false);
  const dishes = menu
    ? menu.dishes.filter((d) => d.allowed_for_you)
    : search!.restaurants.flatMap((r) => r.dishes.slice(0, 2).map((d) => ({ ...d, restaurant: r.name }))).slice(0, SHOWN_AT_FIRST);
  if (dishes.length === 0) return null;
  const closed = menu && !(menu.restaurant.is_open && menu.restaurant.delivers_to_you);
  return (
    <>
      <h2 className="unseen">Dishes you can add</h2>
      <DishRows dishes={all ? dishes : dishes.slice(0, SHOWN_AT_FIRST)} cart={cart} busy={busy || closed} onChange={onChange} />
      {dishes.length > SHOWN_AT_FIRST && !all && <button className="link" onClick={() => setAll(true)}>Show all {dishes.length} dishes</button>}
    </>
  );
}

/** Says out loud what the safety rules did. This is the part a normal food app never shows. */
function SafetyNote({ search }: { search: Search }) {
  const { allergen, diet } = search.hidden_for_safety;
  if (allergen + diet === 0) return null;
  const reasons = [
    allergen > 0 && `${allergen} with ${search.applied_rules.avoiding_allergens.map((a) => a.replace("_", " ")).join(" or ")}`,
    diet > 0 && `${diet} that ${diet === 1 ? "does" : "do"} not fit your diet`,
  ].filter(Boolean).join(", and ");
  return <Safe>Genie left out {allergen + diet} {allergen + diet === 1 ? "dish" : "dishes"}: {reasons}.</Safe>;
}

const Safe = ({ children }: { children: ReactNode }) => <p className="safety"><ShieldCheck aria-hidden="true" /><span>{children}</span></p>;

/** The server refuses a yes to an old summary. This stops people from being offered one. */
const sameOrder = (preview: Preview, cart: Cart | null) => {
  const key = (items: Cart["items"]) => items.map((i) => `${i.dish_id}:${i.quantity}`).sort().join();
  return !cart || key(preview.items) === key(cart.items);
};

/** "8:45 pm" for a delivery that many minutes from now. */
const clock = (minutes: number) => new Date(Date.now() + minutes * 60_000).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

function Summary({ preview, cart, limits, onSay, active }: { preview: Preview; cart: Cart | null; limits: string; onSay: Say; active: boolean }) {
  return (
    <div className="summary">
      <h2>{preview.restaurant!.name}</h2>
      <ul className="lines">
        {preview.items.map((i) => <li key={i.dish_id}><VegMark type={i.veg_type} /><span>{i.quantity} × {i.name}</span><b>{rupees(i.line_total)}</b></li>)}
      </ul>
      <p className="total"><span>Total to pay</span><b>{rupees(preview.total)}</b></p>
      <p>That is all you pay. There is no delivery or service fee.</p>
      <p>{active ? `Arrives by about ${clock(preview.eta_minutes!)}` : `About ${preview.eta_minutes} minutes`}, at {preview.delivery_address}</p>
      <Safe>Checked on the menu: {limits}</Safe>
      {preview.needs_second_confirmation && <p className="caution">This is above {rupees(preview.second_confirmation_above!)}, so Genie will ask you once more before ordering.</p>}
      {active && (sameOrder(preview, cart) ? <Yes total={preview.total} onSay={onSay} /> : (
        <><p className="caution">Your thali has changed since this summary.</p><p className="actions"><button className="primary" onClick={() => onSay("Show me the order summary", "review")}>Review order</button></p></>
      ))}
    </div>
  );
}

const Yes = ({ total, onSay }: { total: number; onSay: Say }) => (
  <p className="actions">
    <button className="primary" onClick={() => onSay("Yes, place the order", "place")}>Place order for {rupees(total)}</button>
    <button className="link" onClick={() => onSay("No, not yet")}>Not yet</button>
  </p>
);

/** The next things people usually ask, so nobody has to guess what Genie understands. */
const NextAsks = ({ asks, onSay }: { asks: string[]; onSay: Say }) => (
  <ul className="asks" aria-label="Suggested replies">{asks.map((a) => <li key={a}><button onClick={() => onSay(a)}>{a}</button></li>)}</ul>
);

/** The parts of a reply that the app draws itself, from the newest successful call of each tool. */
function results(message: UIMessage) {
  const tools = message.parts.filter(isToolUIPart) as ToolPart[];
  const good = tools.filter((t) => outputOf(t) && !outputOf(t)!.isError);
  const latest = (name: string) => good.findLast((t) => getToolName(t) === name);
  const data = (part?: ToolPart) => part && outputOf(part)!.structuredContent;
  const placed = data(latest("place_order"));
  const preview = placed ? undefined : data(latest("preview_order")) as Preview | undefined;
  const changed = preview || tools.some((t) => getToolName(t) === "add_to_cart");
  const found = changed ? undefined : good.findLast((t) => ["search_restaurants", "get_menu"].includes(getToolName(t)));
  return { tools, placed, preview, found, tracked: data(latest("track_order") ?? latest("cancel_order")) as TrackedOrder | undefined, data };
}

/** True while Genie waits for a yes to the order that is on the thali right now. */
export function awaitsYes(message: UIMessage | undefined, cart: Cart | null) {
  const preview = message?.role === "assistant" ? results(message).preview : undefined;
  return preview !== undefined && sameOrder(preview, cart);
}

interface Props {
  message: UIMessage; active: boolean; busy: boolean; cart: Cart | null; orders: TrackedOrder[]; limits: string;
  onSay: Say; onCancel: (id: string) => Promise<void>; onChange: (change: CartChange & { avoid_allergens?: string[]; diet?: string }) => Promise<void>;
}

export function Message({ message, active, busy, cart, orders, limits, onSay, onCancel, onChange }: Props) {
  const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
  if (message.role === "user") return <p className="mine">{text}</p>;

  const { tools, placed, preview, found, tracked, data } = results(message);
  const secondAsk = placed?.status === "SECOND_CONFIRMATION_REQUIRED";
  const seen: TrackedOrder | undefined = placed ? placed.order : tracked;
  const order = seen && (orders.find((o) => o.order_id === seen.order_id) ?? seen);
  const search = found && getToolName(found) === "search_restaurants" ? data(found) as Search : undefined;
  const menu = found && !search ? data(found) as Menu : undefined;
  const unsafe = menu?.dishes.filter((d) => !d.allowed_for_you).length ?? 0;
  // Limits stated in chat ("no dairy today") stay with a dish that is added by a tap.
  const { avoid_allergens, diet } = (found?.input ?? {}) as { avoid_allergens?: string[]; diet?: string };

  const asks = order ? ["Find me something sweet too"]
    : preview ? preview.items.length > 1 ? ["Add something sweet"] : [...(preview.items[0]!.quantity === 1 ? ["Make it two"] : []), ...(preview.items[0]!.spice_level > 1 ? ["Swap it for something milder"] : ["What goes well with it?"])]
    : search?.restaurants.length ? ["Something cheaper", "Something milder", "What arrives fastest?"] : [];

  return (
    <div className="genie">
      {tools.length > 0 && <Trace parts={tools} />}
      {text && <div className="prose"><Markdown disallowedElements={["img", "a"]} unwrapDisallowed>{text}</Markdown></div>}
      {search && <SafetyNote search={search} />}
      {unsafe > 0 && <Safe>Genie left out {unsafe} {unsafe === 1 ? "dish that does" : "dishes that do"} not suit you.</Safe>}
      {found && <Dishes search={search} menu={menu} cart={cart} busy={busy} onChange={(change) => onChange({ ...change, avoid_allergens, diet })} />}
      {preview && <Summary preview={preview} cart={cart} limits={limits} active={active} onSay={onSay} />}
      {secondAsk && active && <Yes total={placed.total} onSay={onSay} />}
      {order && <OrderTracker order={order} onCancel={onCancel} />}
      {active && asks.length > 0 && <NextAsks asks={asks} onSay={onSay} />}
    </div>
  );
}
