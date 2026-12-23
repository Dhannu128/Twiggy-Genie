"use client";
import { useCallback, useEffect, useState } from "react";
import { api, type TrackedOrder } from "./api";

const finished = (o: TrackedOrder) => o.status === "DELIVERED" || o.status === "CANCELLED";

/** This person's orders, newest first. The server pushes every status change of the ones still moving. */
export function useOrders() {
  const [orders, setOrders] = useState<TrackedOrder[]>([]);
  const refresh = useCallback(() => {
    api<{ orders: TrackedOrder[] }>("/api/orders").then((r) => setOrders(r.orders)).catch(() => {});
  }, []);
  const update = useCallback((next: TrackedOrder) => {
    setOrders((all) => all.map((o) => (o.order_id === next.order_id ? next : o)));
  }, []);

  const moving = orders.filter((o) => !finished(o)).map((o) => o.order_id).join(",");
  useEffect(() => {
    if (!moving) return;
    const sources = moving.split(",").map((id) => {
      const source = new EventSource(`/api/orders/${id}/events`);
      source.onmessage = (event) => update(JSON.parse(event.data) as TrackedOrder);
      return source;
    });
    return () => sources.forEach((s) => s.close());
  }, [moving, update]);

  const cancel = useCallback(async (id: string) => update(await api<TrackedOrder>(`/api/orders/${id}`, "DELETE")), [update]);
  return { orders, refresh, cancel };
}
