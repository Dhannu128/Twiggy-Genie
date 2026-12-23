"use client";
import { useState } from "react";
import { rupees, type TrackedOrder } from "./api";

export const STAGES = [
  ["PLACED", "Order placed"], ["ACCEPTED", "Restaurant accepted"], ["PREPARING", "Being cooked"],
  ["OUT_FOR_DELIVERY", "On the way"], ["DELIVERED", "Delivered"],
] as const;

export const stageOf = (order: TrackedOrder) => STAGES.findIndex(([status]) => status === order.status);

/** The stages of one order. `useOrders` in Chat keeps the order it is given up to date. */
export function OrderTracker({ order, onCancel }: { order: TrackedOrder; onCancel: (id: string) => Promise<void> }) {
  const [error, setError] = useState("");
  const reached = stageOf(order);
  const cancelled = order.status === "CANCELLED";
  return (
    <section className="tracker" aria-label={`Order from ${order.restaurant.name}`}>
      <p className="now" role="status">{cancelled ? "Order cancelled" : STAGES[reached]![1]}</p>
      <p className="hint">{order.restaurant.name}, {rupees(order.total)}</p>
      {!cancelled && (
        <ol>{STAGES.map(([status, label], i) => <li key={status} className={i <= reached ? "done" : ""} aria-current={i === reached ? "step" : undefined}>{label}</li>)}</ol>
      )}
      {order.can_cancel && <button className="link" onClick={() => onCancel(order.order_id).catch((e: Error) => setError(e.message))}>Cancel order</button>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
