"use client";
import { ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { countdown } from "@/lib/domain/order-status";
import type { Diet } from "@/lib/domain/types";
import { rupees, type Cart, type TrackedOrder } from "./api";
import { GroupShare } from "./GroupShare";
import { STAGES, stageOf } from "./OrderTracker";
import { DIET_LABEL } from "./ProfileFields";
import { Stepper } from "./Stepper";
import { Thali } from "./Thali";
import { useKeepFocus } from "./useKeepFocus";
import { VegMark } from "./VegMark";

interface Props {
  cart: Cart | null; order: TrackedOrder | null; address: string; busy: boolean; error: string;
  /** The summary in the chat shows this same order and waits for a yes. */
  awaitingYes: boolean;
  /** What the person said they would pay at most, when the total is above it. */
  statedLimit: number | null;
  onQuantity: (dishId: string, quantity: number) => void; onForgetLimits: () => void; onCheckout: () => void; onFriendPick: () => void; onOrderAgain: (order: TrackedOrder) => void;
}

/** One plate for the whole journey: empty, then filling up, then on its way. */
export function OrderPanel(props: Props) {
  const keep = useKeepFocus<HTMLDivElement>(props.busy);
  return <div className="order" {...keep}><Plate {...props} /></div>;
}

function Plate(props: Props) {
  const { cart, order } = props;
  if (cart && cart.items.length > 0) return <Filling {...props} cart={cart} />;
  if (order && order.status !== "CANCELLED") return <Coming order={order} onOrderAgain={props.onOrderAgain} busy={props.busy} />;
  return (
    <div className="panel">
      <Thali dishes={[]} />
      <h2 tabIndex={-1}>{cart ? "Your thali is empty" : "Loading your thali"}</h2>
      <p className="hint">Dishes land here as you add them. Nothing is ordered until you say yes.</p>
      {cart && <ThisOrderOnly cart={cart} onForget={props.onForgetLimits} />}
      {props.error && <p className="error" role="alert">{props.error}</p>}
    </div>
  );
}

/** What was said in chat for this order only. A person can take it back here. An assistant cannot. */
function ThisOrderOnly({ cart, onForget }: { cart: Cart; onForget: () => void }) {
  const { avoiding_allergens: allergens, diet } = cart.limits;
  if (allergens.length === 0 && !diet) return null;
  const said = [...(diet ? [DIET_LABEL[diet as Diet].toLowerCase()] : []), ...allergens.map((a) => `no ${a.replace("_", " ")}`)].join(", ");
  return <p className="safety"><ShieldCheck aria-hidden="true" /><span>For this order, from your chat: {said}. <button className="link" onClick={onForget}>Forget this</button></span></p>;
}

function Filling({ cart, order, address, busy, error, awaitingYes, statedLimit, onQuantity, onForgetLimits, onCheckout, onFriendPick }: Props & { cart: Cart }) {
  return (
    <div className="panel">
      {order && order.status !== "DELIVERED" && order.status !== "CANCELLED" && <p className="also">Your {order.restaurant.name} order: {STAGES[stageOf(order)]![1].toLowerCase()}</p>}
      <Thali dishes={cart.items} />
      <h2 tabIndex={-1}>{cart.restaurant!.name}</h2>
      <ul className="lines">
        {cart.items.map((item) => (
          <li key={item.dish_id}>
            <VegMark type={item.veg_type} />
            <span>{item.name}</span>
            <Stepper name={item.name} quantity={item.quantity} busy={busy} onQuantity={(quantity) => onQuantity(item.dish_id, quantity)} />
            <b>{rupees(item.line_total)}</b>
          </li>
        ))}
      </ul>
      <p className="total"><span>Total</span><b>{rupees(cart.total)}</b></p>
      <p>About {cart.eta_minutes} minutes to {address}</p>
      {statedLimit !== null ? <p className="caution">This is above the {rupees(statedLimit)} you asked for.</p>
        : cart.over_budget && <p className="caution">This is above your usual {rupees(cart.budget)}.</p>}
      <ThisOrderOnly cart={cart} onForget={onForgetLimits} />
      {error && <p className="error" role="alert">{error}</p>}
      {awaitingYes ? <p className="caution">Genie is waiting for your yes in the chat.</p>
        : <button className="primary" disabled={busy} onClick={onCheckout}>{statedLimit === null ? "Review order" : `Review order for ${rupees(cart.total)}`}</button>}
      <GroupShare onPick={onFriendPick} />
    </div>
  );
}

/** Counts down between the server's updates, so the plate always shows that something is happening. */
function useSecondsLeft(order: TrackedOrder) {
  const [left, setLeft] = useState(order.simulated_seconds_left);
  useEffect(() => {
    setLeft(order.simulated_seconds_left);
    const timer = setInterval(() => setLeft((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => clearInterval(timer);
  }, [order]);
  return left;
}

function Coming({ order, busy, onOrderAgain }: { order: TrackedOrder; busy: boolean; onOrderAgain: Props["onOrderAgain"] }) {
  const { minutes, done } = countdown(order.promised_eta_minutes, useSecondsLeft(order));
  const delivered = order.status === "DELIVERED";
  return (
    <div className="panel">
      <Thali dishes={order.items} progress={delivered ? 1 : done} />
      <h2 className="now">{delivered ? "Enjoy your meal" : `${Math.max(1, minutes)} min away`}</h2>
      <p>{delivered ? "Delivered" : STAGES[stageOf(order)]![1]}. {order.restaurant.name} to {order.delivery_address}</p>
      <ul className="lines">
        {order.items.map((i) => <li key={i.dish_id}><span>{i.quantity} × {i.name}</span><b>{rupees(i.unit_price * i.quantity)}</b></li>)}
      </ul>
      <p className="total"><span>Total</span><b>{rupees(order.total)}</b></p>
      {delivered ? <button className="secondary" disabled={busy} onClick={() => onOrderAgain(order)}>Order this again</button>
        : <p className="hint">This is a demo kitchen, so a minute passes in about four seconds.</p>}
    </div>
  );
}
