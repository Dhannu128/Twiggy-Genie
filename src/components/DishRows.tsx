"use client";
import { Flame, Star } from "lucide-react";
import { useEffect, useState } from "react";
import type { VegType } from "@/lib/domain/types";
import { rupees, type Cart } from "./api";
import { DishPhoto } from "./DishPhoto";
import { Stepper } from "./Stepper";
import { useKeepFocus } from "./useKeepFocus";
import { VegMark } from "./VegMark";

export interface DishRow {
  id: string; name: string; price: number; veg_type: VegType; spice_level: number; allergens: string[];
  eta_minutes?: number; rating?: number; restaurant?: string;
}
export interface CartChange { dish_id: string; quantity: number; start_new_cart?: boolean }
/** Saves the change. It throws when the server refuses, and may return a short note to show. */
export type OnChange = (change: CartChange) => Promise<string | void>;

/** The best of a list on one measure, but only when a single dish holds it. */
function winner(dishes: DishRow[], measure: (d: DishRow) => number | undefined): string | undefined {
  const scored = dishes.flatMap((d) => { const score = measure(d); return score === undefined ? [] : [{ id: d.id, score }]; }).sort((a, b) => a.score - b.score);
  return scored.length > 1 && scored[0]!.score < scored[1]!.score ? scored[0]!.id : undefined;
}

/** What sets each dish apart from the others shown. Worked out from the data, never by the model. */
export function tagsFor(dishes: DishRow[]): Map<string, string> {
  const wins = [
    [winner(dishes, (d) => d.price), "cheapest"], [winner(dishes, (d) => d.eta_minutes), "fastest"],
    [winner(dishes, (d) => (d.rating === undefined ? undefined : -d.rating)), "top rated"],
  ] as const;
  const tags = new Map<string, string>();
  for (const [id, label] of wins) if (id) tags.set(id, tags.has(id) ? `${tags.get(id)}, ${label}` : label);
  return tags;
}

function Spice({ level }: { level: number }) {
  if (level === 0) return <span>Not spicy</span>;
  return <span className="spice" role="img" aria-label={`Spice ${level} of 5`}>{Array.from({ length: level }, (_, i) => <Flame key={i} aria-hidden="true" />)}</span>;
}

function Row({ dish, tag, quantity, busy, cart, onChange }: { dish: DishRow; tag?: string; quantity: number; busy: boolean; cart: Cart | null; onChange: OnChange }) {
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  const [refused, setRefused] = useState<{ error: Error; cartFrom?: string } | null>(null);
  /** A refusal is about the thali of that moment, so it goes away when the thali is emptied or restarted. */
  const problem = refused && refused.cartFrom === cart?.restaurant?.id ? refused.error : null;
  const row = useKeepFocus<HTMLLIElement>(busy || saving);
  // The reason stands under the dish, which on a phone can be below the edge of the screen.
  useEffect(() => { if (problem) row.ref.current?.querySelector("[role=alert]")?.scrollIntoView({ block: "nearest" }); }, [problem, row.ref]);
  const contains = dish.allergens.map((a) => a.replace("_", " ")).join(", ");

  async function change(next: number, startAgain = false) {
    setSaving(true);
    setRefused(null);
    setNote("");
    try { setNote((await onChange({ dish_id: dish.id, quantity: next, start_new_cart: startAgain })) ?? ""); }
    catch (e) { setRefused({ error: e as Error, cartFrom: cart?.restaurant?.id }); }
    setSaving(false);
  }

  return (
    <li {...row}>
      <DishPhoto name={dish.name} />
      <div className="about">
        <h3><VegMark type={dish.veg_type} /><span>{dish.name}</span>{tag && <em>{tag}</em>}</h3>
        <p className="facts">
          {dish.eta_minutes !== undefined && <span>{dish.eta_minutes} min</span>}
          {dish.rating !== undefined && <span><Star aria-label="Rated" />{dish.rating.toFixed(1)}</span>}
          <Spice level={dish.spice_level} />
        </p>
        <p>{dish.restaurant && <span>{dish.restaurant}</span>}<span>{contains ? `Contains ${contains}` : "No listed allergens"}</span></p>
      </div>
      <div className="buy">
        <b>{rupees(dish.price)}</b>
        {quantity > 0
          ? <Stepper name={dish.name} quantity={quantity} busy={busy || saving} onQuantity={change} />
          : <button className="add" aria-label={`Add ${dish.name}`} disabled={busy || saving} onClick={() => change(1)}>Add</button>}
      </div>
      {note && <p className="saved" role="status">{note}</p>}
      {problem && (problem.cause === "DIFFERENT_RESTAURANT"
        ? <p className="caution" role="alert">Your thali holds dishes from {cart?.restaurant?.name ?? "another restaurant"}, and one order comes from one restaurant. <button className="link" onClick={() => change(1, true)}>Clear it and add this</button></p>
        : <p className="error" role="alert">{problem.message}</p>)}
    </li>
  );
}

interface Props { dishes: DishRow[]; cart?: Cart | null; busy?: boolean; cards?: boolean; onChange: OnChange }

/**
 * Dishes as rows of a menu, so times, ratings and prices line up and can be compared. The home screen shows the
 * same dishes as cards, because there people look around and nothing is being compared yet.
 */
export function DishRows({ dishes, cart = null, busy = false, cards = false, onChange }: Props) {
  const tags = tagsFor(dishes);
  return (
    <ul className={cards ? "dishes cards" : "dishes"}>
      {dishes.map((dish) => (
        <Row key={dish.id} dish={dish} tag={tags.get(dish.id)} busy={busy} cart={cart} onChange={onChange}
          quantity={cart?.items.find((i) => i.dish_id === dish.id)?.quantity ?? 0} />
      ))}
    </ul>
  );
}
