"use client";
import { Minus, Plus, X } from "lucide-react";
import { rupees, type Cart, type TrackedOrder } from "./api";
import { GroupShare } from "./GroupShare";
import { STAGES, stageOf } from "./OrderTracker";
import { Thali } from "./Thali";
import { VegMark } from "./VegMark";

interface Props {
  cart: Cart | null; order: TrackedOrder | null; address: string; busy: boolean; error: string;
  onQuantity: (dishId: string, quantity: number) => void; onCheckout: () => void; onFriendPick: () => void; onOrderAgain: (order: TrackedOrder) => void;
}

/** One plate for the whole journey: empty, then filling up, then on its way. */
export function OrderPanel(props: Props) {
  const { cart, order } = props;
  if (cart && cart.items.length > 0) return <Filling {...props} cart={cart} />;
  if (order && order.status !== "CANCELLED") return <Coming order={order} onOrderAgain={props.onOrderAgain} busy={props.busy} />;
  return (
    <div className="panel">
      <Thali dishes={[]}><p>{cart ? "Your thali is empty" : "Loading your thali"}</p></Thali>
      <p className="hint">Dishes land here as you add them. Nothing is ordered until you say yes.</p>
      {props.error && <p className="error" role="alert">{props.error}</p>}
    </div>
  );
}

function Filling({ cart, order, address, busy, error, onQuantity, onCheckout, onFriendPick }: Props & { cart: Cart }) {
  return (
    <div className="panel">
      {order && order.status !== "DELIVERED" && order.status !== "CANCELLED" && <p className="also">Your {order.restaurant.name} order: {STAGES[stageOf(order)]![1].toLowerCase()}</p>}
      <Thali dishes={cart.items} />
      <h2>{cart.restaurant!.name}</h2>
      <ul className="lines">
        {cart.items.map((item) => (
          <li key={item.dish_id}>
            <VegMark type={item.veg_type} />
            <span>{item.name}</span>
            <span className="stepper">
              <button aria-label={item.quantity === 1 ? `Remove ${item.name}` : `One less ${item.name}`} disabled={busy} onClick={() => onQuantity(item.dish_id, item.quantity - 1)}>
                {item.quantity === 1 ? <X /> : <Minus />}
              </button>
              <output aria-label="Quantity">{item.quantity}</output>
              <button aria-label={`One more ${item.name}`} disabled={busy} onClick={() => onQuantity(item.dish_id, item.quantity + 1)}><Plus /></button>
            </span>
            <b>{rupees(item.line_total)}</b>
          </li>
        ))}
      </ul>
      <p className="total"><span>Total</span><b>{rupees(cart.total)}</b></p>
      <p>About {cart.eta_minutes} minutes to {address}</p>
      {cart.over_budget && <p className="caution">This is above your usual {rupees(cart.budget)}.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy} onClick={onCheckout}>Review order</button>
      <GroupShare onPick={onFriendPick} />
    </div>
  );
}

function Coming({ order, busy, onOrderAgain }: { order: TrackedOrder; busy: boolean; onOrderAgain: Props["onOrderAgain"] }) {
  const reached = stageOf(order);
  const delivered = order.status === "DELIVERED";
  return (
    <div className="panel">
      <Thali dishes={order.items} progress={(reached + 0.5) / (STAGES.length - 0.5)} />
      <h2 className="now">{STAGES[reached]![1]}</h2>
      <ul className="lines">
        {order.items.map((i) => <li key={i.dish_id}><span>{i.quantity} × {i.name}</span><b>{rupees(i.unit_price * i.quantity)}</b></li>)}
      </ul>
      <p className="total"><span>{order.restaurant.name}</span><b>{rupees(order.total)}</b></p>
      <p>{delivered ? "Delivered to" : `Promised in ${order.promised_eta_minutes} minutes to`} {order.delivery_address}</p>
      {!delivered && <p className="hint">This is a demo kitchen, so the stages move faster than real time.</p>}
      {delivered && <button className="secondary" disabled={busy} onClick={() => onOrderAgain(order)}>Order this again</button>}
    </div>
  );
}
