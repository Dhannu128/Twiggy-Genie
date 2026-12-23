"use client";
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { ChevronDown, Flame, ShieldCheck, Star } from "lucide-react";
import Markdown from "react-markdown";
import { rupees, type Cart, type Preview, type Search, type TrackedOrder } from "./api";
import { DishArt } from "./DishArt";
import { OrderTracker } from "./OrderTracker";
import { VegMark } from "./VegMark";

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

export function Spice({ level }: { level: number }) {
  if (level === 0) return <span>Not spicy</span>;
  return <span className="spice" role="img" aria-label={`Spice ${level} of 5`}>{Array.from({ length: level }, (_, i) => <Flame key={i} aria-hidden="true" />)}</span>;
}

function DishCards({ search, onSay, active }: { search: Search; onSay: (text: string) => void; active: boolean }) {
  const picks = search.restaurants.flatMap((r) => r.dishes.slice(0, 2).map((dish) => ({ dish, restaurant: r.name }))).slice(0, 6);
  if (picks.length === 0) return null;
  return (
    <ul className="dishes">
      {picks.map(({ dish, restaurant }) => (
        <li key={dish.id}>
          <DishArt name={dish.name} />
          <h3><VegMark type={dish.veg_type} />{dish.name}</h3>
          <p>{restaurant}</p>
          <p className="facts"><span>{dish.eta_minutes} min</span><span><Star aria-label="Rated" />{dish.rating}</span><Spice level={dish.spice_level} /></p>
          <button disabled={!active} onClick={() => onSay(`Add ${dish.name} (${dish.id}) from ${restaurant}`)}>Add for {rupees(dish.price)}</button>
        </li>
      ))}
    </ul>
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
  return <p className="safety"><ShieldCheck aria-hidden="true" />Genie left out {allergen + diet} {allergen + diet === 1 ? "dish" : "dishes"}: {reasons}.</p>;
}

/** The server refuses a yes to an old summary. This stops people from being offered one. */
const sameOrder = (preview: Preview, cart: Cart | null) => {
  const key = (items: Cart["items"]) => items.map((i) => `${i.dish_id}:${i.quantity}`).sort().join();
  return !cart || key(preview.items) === key(cart.items);
};

function Summary({ preview, cart, onSay, active }: { preview: Preview; cart: Cart | null; onSay: (text: string) => void; active: boolean }) {
  return (
    <section className="summary" aria-label="Order summary">
      <h3>{preview.restaurant!.name}</h3>
      <ul className="lines">
        {preview.items.map((i) => <li key={i.dish_id}><VegMark type={i.veg_type} /><span>{i.quantity} × {i.name}</span><b>{rupees(i.line_total)}</b></li>)}
      </ul>
      <p className="total"><span>Total to pay</span><b>{rupees(preview.total)}</b></p>
      <p>About {preview.eta_minutes} minutes to {preview.delivery_address}</p>
      {preview.needs_second_confirmation && <p className="caution">This is above ₹2,000, so Genie will ask you once more before ordering.</p>}
      {active && (sameOrder(preview, cart) ? <Yes total={preview.total} onSay={onSay} /> : (
        <><p className="caution">Your thali has changed since this summary.</p><p className="actions"><button className="primary" onClick={() => onSay("Show me the order summary")}>Review order</button></p></>
      ))}
    </section>
  );
}

const Yes = ({ total, onSay }: { total: number; onSay: (text: string) => void }) => (
  <p className="actions">
    <button className="primary" onClick={() => onSay("Yes, place the order")}>Place order for {rupees(total)}</button>
    <button className="link" onClick={() => onSay("No, not yet")}>Not yet</button>
  </p>
);

/** The next things people usually ask, so nobody has to guess what Genie understands. */
const NextAsks = ({ asks, onSay }: { asks: string[]; onSay: (text: string) => void }) => (
  <ul className="asks" aria-label="Suggested replies">{asks.map((a) => <li key={a}><button onClick={() => onSay(a)}>{a}</button></li>)}</ul>
);

interface Props { message: UIMessage; active: boolean; cart: Cart | null; orders: TrackedOrder[]; onSay: (text: string) => void; onCancel: (id: string) => Promise<void> }

export function Message({ message, active, cart, orders, onSay, onCancel }: Props) {
  const tools = message.parts.filter(isToolUIPart) as ToolPart[];
  const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
  // The dish id is for the agent. People only need the name.
  if (message.role === "user") return <p className="mine">{text.replace(/ \(D\d{4}\)/, "")}</p>;

  const latest = (name: string) => tools.filter((t) => getToolName(t) === name).map(outputOf).findLast((o) => o && !o.isError)?.structuredContent;
  const preview = latest("preview_order") as Preview | undefined;
  const placed = latest("place_order");
  const secondAsk = placed?.status === "SECOND_CONFIRMATION_REQUIRED";
  const order = placed?.status === "ORDER_PLACED" ? orders.find((o) => o.order_id === placed.order.order_id) ?? (placed.order as TrackedOrder) : undefined;
  const lastSearch = latest("search_restaurants") as Search | undefined;
  const cartChanged = tools.some((t) => getToolName(t) === "add_to_cart");
  const search = cartChanged || preview ? undefined : lastSearch;

  const asks = order ? ["Where is my order?", "Find me something sweet too"]
    : preview && !placed ? preview.items.length === 1 ? ["Make it two", "Swap it for something milder"] : ["Add something sweet"]
    : search?.restaurants.length ? ["Something cheaper", "Something milder", "What arrives fastest?"] : [];

  return (
    <div className="genie">
      {tools.length > 0 && <Trace parts={tools} />}
      {text && <div className="prose"><Markdown disallowedElements={["img", "a"]} unwrapDisallowed>{text}</Markdown></div>}
      {search && <SafetyNote search={search} />}
      {search && <DishCards search={search} active={active} onSay={onSay} />}
      {preview && !placed && <Summary preview={preview} cart={cart} active={active} onSay={onSay} />}
      {secondAsk && active && <Yes total={placed.total} onSay={onSay} />}
      {order && <OrderTracker order={order} onCancel={onCancel} />}
      {active && asks.length > 0 && <NextAsks asks={asks} onSay={onSay} />}
    </div>
  );
}
