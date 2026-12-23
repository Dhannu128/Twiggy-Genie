"use client";
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import Markdown from "react-markdown";
import { rupees, type Preview, type Search } from "./api";
import { OrderTracker } from "./OrderTracker";
import { VegMark } from "./VegMark";

type ToolPart = Extract<UIMessage["parts"][number], { toolCallId: string }>;
interface McpOutput { isError?: boolean; structuredContent?: any; content?: { text?: string }[] }

const DOING: Record<string, string> = {
  search_restaurants: "Searching restaurants", get_menu: "Reading the menu", add_to_cart: "Updating your cart", view_cart: "Checking your cart",
  preview_order: "Preparing the summary", place_order: "Placing the order", track_order: "Checking your order", cancel_order: "Cancelling the order",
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
    case "search_restaurants": {
      const hidden = data.hidden_for_safety.allergen + data.hidden_for_safety.diet;
      return `${data.total_restaurants} found${hidden ? `, ${hidden} dishes hidden for your diet or allergies` : ""}`;
    }
    case "get_menu": return data.restaurant.name;
    case "add_to_cart": case "view_cart": case "preview_order": return data.items.length ? rupees(data.total) : "empty";
    case "place_order": return data.status === "ORDER_PLACED" ? "placed" : "needs a second yes";
    default: return data.status?.toLowerCase().replaceAll("_", " ") ?? "done";
  }
}

function Trace({ parts }: { parts: ToolPart[] }) {
  const running = parts.find((p) => p.state === "input-streaming" || p.state === "input-available");
  return (
    <details className="trace">
      <summary>{running ? `${DOING[getToolName(running)]}…` : `${parts.length} ${parts.length === 1 ? "step" : "steps"} taken`}</summary>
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

function DishCards({ search, onSay, active }: { search: Search; onSay: (text: string) => void; active: boolean }) {
  const picks = search.restaurants.flatMap((r) => r.dishes.slice(0, 2).map((dish) => ({ dish, restaurant: r.name }))).slice(0, 6);
  if (picks.length === 0) return null;
  return (
    <ul className="dishes">
      {picks.map(({ dish, restaurant }) => (
        <li key={dish.id}>
          <VegMark type={dish.veg_type} />
          <strong>{dish.name}</strong>
          <span>{restaurant}</span>
          <span>{dish.eta_minutes} min, spice {dish.spice_level} of 5</span>
          <button disabled={!active} onClick={() => onSay(`Add ${dish.name} (${dish.id}) from ${restaurant}`)}>Add for {rupees(dish.price)}</button>
        </li>
      ))}
    </ul>
  );
}

function Summary({ preview, onSay, active }: { preview: Preview; onSay: (text: string) => void; active: boolean }) {
  return (
    <section className="docket summary" aria-label="Order summary">
      <h3>{preview.restaurant!.name}</h3>
      <ul className="lines">
        {preview.items.map((i) => <li key={i.dish_id}><VegMark type={i.veg_type} /><span>{i.quantity} × {i.name}</span><b>{rupees(i.line_total)}</b></li>)}
      </ul>
      <p className="total"><span>Total</span><b>{rupees(preview.total)}</b></p>
      <p>About {preview.eta_minutes} minutes to {preview.delivery_address}</p>
      {preview.needs_second_confirmation && <p className="caution">Above ₹2,000, so Genie will ask you twice.</p>}
      {active && <p className="actions"><button className="primary" onClick={() => onSay("Yes, place the order")}>Yes, place the order</button><button className="link" onClick={() => onSay("No, not yet")}>Not yet</button></p>}
    </section>
  );
}

export function Message({ message, active, onSay }: { message: UIMessage; active: boolean; onSay: (text: string) => void }) {
  const tools = message.parts.filter(isToolUIPart) as ToolPart[];
  const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
  // The dish id is for the agent. People only need the name.
  if (message.role === "user") return <p className="mine">{text.replace(/ \(D\d{4}\)/, "")}</p>;

  const latest = (name: string) => tools.filter((t) => getToolName(t) === name).map(outputOf).findLast((o) => o && !o.isError)?.structuredContent;
  const preview = latest("preview_order") as Preview | undefined;
  const placed = latest("place_order");
  const secondAsk = placed?.status === "SECOND_CONFIRMATION_REQUIRED";
  const search = latest("search_restaurants") as Search | undefined;
  const cartChanged = tools.some((t) => getToolName(t) === "add_to_cart");

  return (
    <div className="genie">
      {tools.length > 0 && <Trace parts={tools} />}
      {text && <div className="prose"><Markdown disallowedElements={["img", "a"]} unwrapDisallowed>{text}</Markdown></div>}
      {search && !cartChanged && !preview && <DishCards search={search} active={active} onSay={onSay} />}
      {preview && !placed && <Summary preview={preview} active={active} onSay={onSay} />}
      {secondAsk && active && <p className="actions"><button className="primary" onClick={() => onSay("Yes, place the order")}>Yes, order for {rupees(placed.total)}</button><button className="link" onClick={() => onSay("No, not yet")}>Not yet</button></p>}
      {placed?.status === "ORDER_PLACED" && <OrderTracker initial={placed.order} />}
    </div>
  );
}
