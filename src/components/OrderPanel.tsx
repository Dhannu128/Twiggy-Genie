"use client";
import { rupees, type Cart, type TrackedOrder } from "./api";
import { GroupShare } from "./GroupShare";
import { STAGES, stageOf } from "./OrderTracker";
import { Stepper } from "./Stepper";
import { Thali } from "./Thali";
import { VegMark } from "./VegMark";

interface Props {
  cart: Cart | null; order: TrackedOrder | null; address: string; busy: boolean; error: string;
  /** The summary in the chat shows this same order and waits for a yes. */
  awaitingYes: boolean;
  /** What the person said they would pay at most, when the total is above it. */
  statedLimit: number | null;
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

function Filling({ cart, order, address, busy, error, awaitingYes, statedLimit, onQuantity, onCheckout, onFriendPick }: Props & { cart: Cart }) {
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
            <Stepper name={item.name} quantity={item.quantity} busy={busy} onQuantity={(quantity) => onQuantity(item.dish_id, quantity)} />
            <b>{rupees(item.line_total)}</b>
          </li>
        ))}
      </ul>
      <p className="total"><span>Total</span><b>{rupees(cart.total)}</b></p>
      <p>About {cart.eta_minutes} minutes to {address}</p>
      {statedLimit !== null ? <p className="caution">This is above the {rupees(statedLimit)} you asked for.</p>
        : cart.over_budget && <p className="caution">This is above your usual {rupees(cart.budget)}.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {awaitingYes ? <p className="caution">Genie is waiting for your yes in the chat.</p>
        : <button className="primary" disabled={busy} onClick={onCheckout}>{statedLimit === null ? "Review order" : `Review order for ${rupees(cart.total)}`}</button>}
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
