import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { confirmations, orderItems, orders, restaurants, type Order, type OrderItem, type Profile } from "@/db/schema";
import { canCancel, currentStatus, secondsToDelivery, timeline } from "@/lib/domain/order-status";
import { CommerceError } from "@/lib/errors";
import {
  assertOrderable, cartTotals, clearCart, lockCart, presentCart, readCart, rememberLimits, secondYesAbove, type CartState, type OrderLimits,
} from "./cart";
import { closeGroup } from "./group";

export const CONFIRMATION_MINUTES = 10;

/**
 * Any change to dishes, quantities, prices, limits or address gives a different fingerprint. The version makes it
 * final: changing the cart and changing it back does not bring an old yes to life, and neither does a new cart
 * with the same dish.
 */
function fingerprint(cart: CartState, profile: Profile): string {
  const facts = {
    version: cart.version,
    lines: cart.lines.map((l) => [l.dish.id, l.quantity, l.dish.price]).sort(),
    limits: [[...cart.extraAllergens].sort(), cart.extraDiet, [...profile.allergens].sort(), profile.diet],
    address: [profile.address, profile.lat, profile.lng],
  };
  return createHash("sha256").update(JSON.stringify(facts)).digest("hex");
}

async function issueConfirmation(tx: Tx, userId: string, cart: CartState, profile: Profile, step: 1 | 2) {
  const id = `cnf_${randomBytes(18).toString("base64url")}`;
  const expiresAt = new Date(Date.now() + CONFIRMATION_MINUTES * 60_000);
  await tx.insert(confirmations).values({
    id, userId, fingerprint: fingerprint(cart, profile), total: cartTotals(cart, profile).total, step, expiresAt,
  });
  return { confirmation_id: id, expires_at: expiresAt.toISOString() };
}

export async function previewOrder(userId: string, profile: Profile, limits: OrderLimits = {}) {
  await rememberLimits(userId, limits);
  return (await getDb()).transaction(async (tx) => {
    await lockCart(tx, userId);
    const cart = await readCart(tx, userId);
    if (cart.lines.length === 0) throw new CommerceError("EMPTY_CART", "The cart is empty. Add a dish first.");
    assertOrderable(cart, profile);
    const summary = presentCart(cart, profile);
    if (cart.maxTotal !== null && summary.total > cart.maxTotal) {
      throw new CommerceError("OVER_MAX_TOTAL",
        `The total is ₹${summary.total}, above the ₹${cart.maxTotal} limit the user gave. Ask the user. If they agree to pay more, pass the new amount as max_total.`);
    }
    const above = secondYesAbove(cart, profile);
    return {
      ...summary,
      warnings: above === null ? summary.warnings
        : [...summary.warnings, `This order is above ₹${above}, so it needs a second confirmation from the user.`],
      delivery_address: profile.address,
      needs_second_confirmation: above !== null,
      second_confirmation_above: above,
      ...(await issueConfirmation(tx, userId, cart, profile, 1)),
      next_step: "Show this summary to the user and wait. Call place_order only after they reply yes.",
    };
  });
}

export async function placeOrder(userId: string, profile: Profile, confirmationId: string) {
  return (await getDb()).transaction(async (tx) => {
    // The cart lock comes first here and in every cart change, so two calls cannot place two orders.
    await lockCart(tx, userId);
    const [confirmation] = await tx.select().from(confirmations)
      .where(and(eq(confirmations.id, confirmationId), eq(confirmations.userId, userId)));

    if (!confirmation) {
      throw new CommerceError("CONFIRMATION_INVALID", "This confirmation id is not valid. Call preview_order and ask the user to confirm.");
    }
    // An id works once. A retry after a lost response still learns which order it placed.
    if (confirmation.orderId) {
      throw new CommerceError("ALREADY_ORDERED", "This confirmation id already placed the order below. Nothing new was ordered.", {
        order: await loadOrder(tx, userId, confirmation.orderId),
      });
    }
    if (confirmation.usedAt) {
      throw new CommerceError("CONFIRMATION_INVALID", "This confirmation id was already used. Use the newest one, or call preview_order again.");
    }
    if (confirmation.expiresAt <= new Date()) {
      throw new CommerceError("CONFIRMATION_EXPIRED", "This confirmation has expired. Call preview_order and ask the user to confirm again.");
    }

    const cart = await readCart(tx, userId);
    if (cart.lines.length === 0 || fingerprint(cart, profile) !== confirmation.fingerprint) {
      throw new CommerceError("CART_CHANGED", "The order changed after the user saw it. Call preview_order and ask them to confirm the new version.");
    }
    assertOrderable(cart, profile);

    const now = new Date();
    const above = secondYesAbove(cart, profile);
    if (above !== null && confirmation.step === 1) {
      await tx.update(confirmations).set({ usedAt: now }).where(eq(confirmations.id, confirmation.id));
      return {
        status: "SECOND_CONFIRMATION_REQUIRED" as const,
        message: `Nothing is ordered yet. The total is ₹${confirmation.total}, above ${above === profile.budget ? "the user's usual budget of " : ""}₹${above}. Ask the user once more, and call place_order with the new confirmation id only if they say yes again.`,
        total: confirmation.total,
        second_confirmation_above: above,
        ...(await issueConfirmation(tx, userId, cart, profile, 2)),
      };
    }

    const { total, prep, travel } = cartTotals(cart, profile);
    const [order] = await tx.insert(orders).values({
      userId, restaurantId: cart.restaurant!.id, total, address: profile.address,
      prepMinutes: prep, travelMinutes: travel, placedAt: now,
    }).returning({ id: orders.id });
    await tx.insert(orderItems).values(cart.lines.map(({ dish, quantity }) => ({
      orderId: order!.id, dishId: dish.id, name: dish.name, unitPrice: dish.price, quantity,
    })));
    await tx.update(confirmations).set({ usedAt: now, orderId: order!.id }).where(eq(confirmations.id, confirmation.id));
    await clearCart(tx, userId);
    await closeGroup(tx, userId);
    return { status: "ORDER_PLACED" as const, order: await loadOrder(tx, userId, order!.id) };
  });
}

function presentOrder(order: Order, restaurantName: string, items: OrderItem[], now = new Date()) {
  const status = currentStatus(order, now);
  return {
    order_id: order.id,
    status,
    restaurant: { id: order.restaurantId, name: restaurantName },
    items: items.map((i) => ({ dish_id: i.dishId, name: i.name, quantity: i.quantity, unit_price: i.unitPrice })),
    total: order.total,
    delivery_address: order.address,
    promised_eta_minutes: order.prepMinutes + order.travelMinutes,
    simulated_seconds_left: secondsToDelivery(order, now),
    can_cancel: canCancel(status),
    placed_at: order.placedAt.toISOString(),
    timeline: timeline(order, now).map((s) => ({ status: s.status, at: s.at.toISOString() })),
  };
}

async function loadOrder(tx: Tx, userId: string, orderId: string | undefined) {
  const mine = eq(orders.userId, userId);
  const [row] = await tx.select({ order: orders, restaurantName: restaurants.name }).from(orders)
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(orderId ? and(mine, eq(orders.id, orderId)) : mine)
    .orderBy(desc(orders.placedAt)).limit(1);
  // Someone else's order gives the same answer as a missing one.
  if (!row) throw new CommerceError("NOT_FOUND", orderId ? `There is no order with id ${orderId}.` : "This user has no orders yet.");
  const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, row.order.id));
  return presentOrder(row.order, row.restaurantName, items);
}

/** Without an id, tracks the newest order. */
export async function trackOrder(userId: string, orderId?: string) {
  return (await getDb()).transaction((tx) => loadOrder(tx, userId, orderId));
}

export async function listOrders(userId: string, limit = 10) {
  const db = await getDb();
  const rows = await db.select({ order: orders, restaurantName: restaurants.name }).from(orders)
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(eq(orders.userId, userId)).orderBy(desc(orders.placedAt)).limit(limit);
  if (rows.length === 0) return [];
  const items = await db.select().from(orderItems).where(inArray(orderItems.orderId, rows.map((r) => r.order.id)));
  return rows.map((r) => presentOrder(r.order, r.restaurantName, items.filter((i) => i.orderId === r.order.id)));
}

export async function cancelOrder(userId: string, orderId: string) {
  return (await getDb()).transaction(async (tx) => {
    const [order] = await tx.select().from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId))).for("update");
    if (!order) throw new CommerceError("NOT_FOUND", `There is no order with id ${orderId}.`);
    const status = currentStatus(order, new Date());
    if (!canCancel(status)) {
      throw new CommerceError("CANNOT_CANCEL", `The order is ${status}. Orders can be cancelled only before the kitchen starts preparing them.`);
    }
    await tx.update(orders).set({ cancelledAt: new Date() }).where(eq(orders.id, orderId));
    return loadOrder(tx, userId, orderId);
  });
}
