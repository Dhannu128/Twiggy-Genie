"use client";
import { useEffect, useState } from "react";
import { api, rupees, type TrackedOrder } from "./api";

const STAGES = [
  ["PLACED", "Order placed"], ["ACCEPTED", "Restaurant accepted"], ["PREPARING", "Being cooked"],
  ["OUT_FOR_DELIVERY", "On the way"], ["DELIVERED", "Delivered"],
] as const;

/** Lives inside the chat and moves by itself: the server pushes every status change. */
export function OrderTracker({ initial }: { initial: TrackedOrder }) {
  const [order, setOrder] = useState(initial);
  const [error, setError] = useState("");

  useEffect(() => {
    const source = new EventSource(`/api/orders/${initial.order_id}/events`);
    source.onmessage = (event) => {
      const next = JSON.parse(event.data) as TrackedOrder;
      setOrder(next);
      if (next.status === "DELIVERED" || next.status === "CANCELLED") source.close();
    };
    return () => source.close();
  }, [initial.order_id]);

  async function cancel() {
    try { setOrder(await api<TrackedOrder>(`/api/orders/${order.order_id}`, "DELETE")); } catch (e) { setError((e as Error).message); }
  }

  const reached = STAGES.findIndex(([status]) => status === order.status);
  return (
    <section className="tracker" aria-label={`Order from ${order.restaurant.name}`}>
      <header><strong>{order.restaurant.name}</strong><span>{rupees(order.total)}</span></header>
      {order.status === "CANCELLED" ? <p role="status">This order was cancelled.</p> : (
        <>
          <p className="now" role="status">{STAGES[reached]![1]}</p>
          <ol>{STAGES.map(([status, label], i) => <li key={status} className={i <= reached ? "done" : ""} aria-current={i === reached ? "step" : undefined}><span>{label}</span></li>)}</ol>
          {order.can_cancel && <button className="link" onClick={cancel}>Cancel order</button>}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
