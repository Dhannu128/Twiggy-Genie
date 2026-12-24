import type { z } from "zod";
import type { Sky } from "@/lib/domain/moment";
import type { outputs } from "@/mcp/schemas";

export type Cart = z.infer<typeof outputs.view_cart>;
export type Preview = z.infer<typeof outputs.preview_order>;
export type Search = z.infer<typeof outputs.search_restaurants>;
export type Menu = z.infer<typeof outputs.get_menu>;
export type TrackedOrder = z.infer<typeof outputs.track_order>;

export interface HomePicks {
  sky: Sky; title: string; reason: string; has_weather: boolean; kitchens: string[]; total: number;
  dishes: (Search["restaurants"][number]["dishes"][number] & { restaurant: string })[];
  hidden_for_safety: Search["hidden_for_safety"];
}

const NO_ANSWER = "Twiggy did not answer. Check your connection and try again.";

/** A dropped connection is a TypeError with different words in every browser. */
export const readable = (error: Error) => {
  if (error instanceof TypeError) return NO_ANSWER;
  try { return JSON.parse(error.message).error.message as string; } catch { return error.message; }
};

/** Calls our own API and throws the server's readable message when it refuses. The error's cause is the code. */
export async function api<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined,
  }).catch(() => { throw new Error(NO_ANSWER); });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.error?.message ?? NO_ANSWER, { cause: data?.error?.code });
  }
  return data as T;
}

export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;

/** The words that repeat an earlier order. */
export const orderAgain = (order: TrackedOrder) =>
  `Order the same again: ${order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} from ${order.restaurant.name}`;
