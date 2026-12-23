import { and, count, desc, eq, isNull, max } from "drizzle-orm";
import { getDb } from "@/db";
import { orderItems, orders, restaurants } from "@/db/schema";

export interface Favourite { dishId: string; name: string; restaurant: string; times: number }

/** Preference memory: what this user orders most, read from their own past orders. */
export async function getFavourites(userId: string): Promise<Favourite[]> {
  const times = count();
  return (await getDb())
    .select({ dishId: orderItems.dishId, name: orderItems.name, restaurant: restaurants.name, times })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(and(eq(orders.userId, userId), isNull(orders.cancelledAt)))
    .groupBy(orderItems.dishId, orderItems.name, restaurants.name)
    .orderBy(desc(times), desc(max(orders.placedAt)))
    .limit(3);
}
