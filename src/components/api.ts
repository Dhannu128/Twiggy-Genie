import type { z } from "zod";
import type { outputs } from "@/mcp/schemas";

export type Cart = z.infer<typeof outputs.view_cart>;
export type Preview = z.infer<typeof outputs.preview_order>;
export type Search = z.infer<typeof outputs.search_restaurants>;
export type Menu = z.infer<typeof outputs.get_menu>;
export type TrackedOrder = z.infer<typeof outputs.track_order>;

/** Calls our own API and throws the server's readable message when it refuses. The error's cause is the code. */
export async function api<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.error?.message ?? "Twiggy did not answer. Check your connection and try again.", { cause: data?.error?.code });
  }
  return data as T;
}

export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;

/** The words that repeat an earlier order. */
export const orderAgain = (order: TrackedOrder) =>
  `Order the same again: ${order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} from ${order.restaurant.name}`;
