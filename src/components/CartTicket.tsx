"use client";
import { rupees, type Cart } from "./api";
import { GroupShare } from "./GroupShare";
import { VegMark } from "./VegMark";

interface Props { cart: Cart | null; address: string; busy: boolean; error: string; onQuantity: (dishId: string, quantity: number) => void; onCheckout: () => void; onFriendPick: () => void }

export function CartTicket({ cart, address, busy, error, onQuantity, onCheckout, onFriendPick }: Props) {
  if (!cart || cart.items.length === 0) {
    return (
      <div className="docket empty">
        <h2>Your order</h2>
        <p>{cart ? "Nothing here yet. Tell Genie what you feel like and it will fill this in." : "Loading your cart."}</p>
      </div>
    );
  }
  return (
    <div className="docket">
      <h2>{cart.restaurant!.name}</h2>
      <ul className="lines">
        {cart.items.map((item) => (
          <li key={item.dish_id}>
            <VegMark type={item.veg_type} />
            <span>{item.name}
              <span className="stepper">
                <button aria-label={`One less ${item.name}`} disabled={busy} onClick={() => onQuantity(item.dish_id, item.quantity - 1)}>−</button>
                <output aria-label="Quantity">{item.quantity}</output>
                <button aria-label={`One more ${item.name}`} disabled={busy} onClick={() => onQuantity(item.dish_id, item.quantity + 1)}>+</button>
              </span>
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
