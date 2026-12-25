import { and, asc, eq, sql } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { cartItems, carts, dishes, restaurants, type Dish, type Profile, type Restaurant } from "@/db/schema";
import { travelMinutes } from "@/lib/domain/eta";
import { findSafetyProblem } from "@/lib/domain/safety";
import type { Allergen, Diet } from "@/lib/domain/types";
import { CommerceError } from "@/lib/errors";
import { rulesFor } from "./catalogue";

export const MAX_QUANTITY = 50;
/** Orders above this amount need a second, separate yes, whatever the user's own budget is. */
export const HIGH_VALUE_LIMIT = 2000;
/** What an assistant passes as max_total when the user has not named a limit, or has lifted one. */
export const NO_LIMIT = 1_000_000;

export interface CartState {
  restaurant: Restaurant | null;
  lines: { dish: Dish; quantity: number }[];
  extraAllergens: Allergen[];
  extraDiet: Diet | null;
  /** The most the user said they want to pay for this order. */
  maxTotal: number | null;
  version: number;
}

/** What the user said for this order only. It adds to the profile and never relaxes it. */
export interface OrderLimits { extraAllergens?: Allergen[]; extraDiet?: Diet; maxTotal?: number }

export interface AddToCart extends OrderLimits {
  dishId: string;
  quantity: number;
  /** "add" raises the quantity, "set" makes it exact ("make it two"), and "set" to 0 removes the dish. */
  mode: "add" | "set";
  /** Swap: this dish leaves the cart in the same transaction. */
  replaceDishId?: string;
  /** Empties a cart from another restaurant first. */
  startNewCart?: boolean;
}

/** Creates the cart row if needed and locks it, so two requests cannot interleave. */
export async function lockCart(tx: Tx, userId: string) {
  await tx.insert(carts).values({ userId }).onConflictDoNothing();
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
  return cart!;
}

/**
 * Saves the limits in a step of their own. When the dish is then refused, the refusal rolls back and the
 * limits stay, so an allergy that was said once also counts for the next dish. Allergies and diets can only
 * grow. A new spending limit replaces the old one, because people do change their mind about money.
 */
export async function rememberLimits(userId: string, { extraAllergens = [], extraDiet, maxTotal }: OrderLimits) {
  if (extraAllergens.length === 0 && !extraDiet && maxTotal === undefined) return;
  await (await getDb()).transaction(async (tx) => {
    const cart = await lockCart(tx, userId);
    await tx.update(carts).set({
      extraAllergens: [...new Set([...cart.extraAllergens, ...extraAllergens])],
      extraDiet: stricterDiet(cart.extraDiet, extraDiet),
      maxTotal: maxTotal ?? cart.maxTotal,
    }).where(eq(carts.userId, userId));
  });
}

/** Only a person can do this, from the app. No tool offers it, so an assistant cannot talk its way out of an allergy. */
export async function forgetLimits(userId: string) {
  await (await getDb()).update(carts).set({ extraAllergens: [], extraDiet: null, maxTotal: null, version: nextVersion }).where(eq(carts.userId, userId));
}

const nextVersion = sql`${carts.version} + 1`;

export async function readCart(tx: Tx, userId: string): Promise<CartState> {
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId));
  const rows = await tx.select({ dish: dishes, quantity: cartItems.quantity, restaurant: restaurants })
    .from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(cartItems.userId, userId))
    .orderBy(asc(cartItems.addedAt), asc(cartItems.dishId));
  return {
    restaurant: rows[0]?.restaurant ?? null,
    lines: rows.map(({ dish, quantity }) => ({ dish, quantity })),
    extraAllergens: cart?.extraAllergens ?? [],
    extraDiet: cart?.extraDiet ?? null,
    maxTotal: cart?.maxTotal ?? null,
    version: cart?.version ?? 0,
  };
}

/** After an order. The limits belonged to that order, so they go too. */
export async function clearCart(tx: Tx, userId: string) {
  await tx.delete(cartItems).where(eq(cartItems.userId, userId));
  await tx.update(carts).set({ restaurantId: null, extraAllergens: [], extraDiet: null, maxTotal: null, version: nextVersion })
    .where(eq(carts.userId, userId));
}

/** Throws if any dish breaks the user's limits or the restaurant cannot take the order. */
export function assertOrderable(cart: CartState, profile: Profile) {
  if (cart.restaurant && !cart.restaurant.isOpen) {
    throw new CommerceError("RESTAURANT_CLOSED", `${cart.restaurant.name} is closed and cannot take orders.`);
  }
  const rules = rulesFor(profile, cart.extraAllergens, cart.extraDiet);
  for (const { dish } of cart.lines) {
    const problem = findSafetyProblem(dish, rules);
    if (problem) throw new CommerceError(problem.code, problem.message, { dish_id: dish.id });
  }
}

export function cartTotals(cart: CartState, profile: Profile) {
  const total = cart.lines.reduce((sum, l) => sum + l.dish.price * l.quantity, 0);
  const prep = Math.max(0, ...cart.lines.map((l) => l.dish.prepMinutes));
  const travel = cart.restaurant ? travelMinutes(cart.restaurant, profile) : 0;
  return { total, prep, travel };
}

/**
 * The amount that makes an order unusual enough for a second yes, or null when one is enough. A budget the user saved
 * counts, unless they named a higher limit for this order: then they have already thought about the money.
 */
export function secondYesAbove(cart: CartState, profile: Profile): number | null {
  const { total } = cartTotals(cart, profile);
  const named = cart.maxTotal !== null && cart.maxTotal < NO_LIMIT;
  if (total > profile.budget && !named) return Math.min(profile.budget, HIGH_VALUE_LIMIT);
  return total > HIGH_VALUE_LIMIT ? HIGH_VALUE_LIMIT : null;
}

export function presentCart(cart: CartState, profile: Profile) {
  const { total, prep, travel } = cartTotals(cart, profile);
  const overBudget = total > profile.budget;
  const elsewhere = cart.restaurant !== null && cart.restaurant.city !== profile.city;
  const warnings = [
    ...(cart.maxTotal !== null && total > cart.maxTotal ? [`The total of ₹${total} is above the ₹${cart.maxTotal} the user set for this order. Ask before going above it.`] : []),
    ...(overBudget ? [`The total of ₹${total} is above the user's budget of ₹${profile.budget}. Tell the user.`] : []),
    // Search never offers this. It takes a dish id from another city, and the delivery time shows what it means.
    ...(elsewhere ? [`${cart.restaurant!.name} is in ${cart.restaurant!.city}, and the user is in ${profile.city}. Tell the user before ordering, and offer a restaurant in ${profile.city}.`] : []),
    ...(profile.uncheckedAllergens.length > 0 && cart.lines.length > 0
      ? [`The menus do not say whether a dish contains ${profile.uncheckedAllergens.join(" or ")}. Tell the user to ask the restaurant.`] : []),
  ];
  return {
    restaurant: cart.restaurant && { id: cart.restaurant.id, name: cart.restaurant.name, is_open: cart.restaurant.isOpen },
    items: cart.lines.map(({ dish, quantity }) => ({
      dish_id: dish.id, name: dish.name, veg_type: dish.vegType, spice_level: dish.spiceLevel, allergens: dish.allergens,
      quantity, unit_price: dish.price, line_total: dish.price * quantity,
    })),
    total,
    currency: "INR" as const,
    eta_minutes: cart.lines.length > 0 ? prep + travel : null,
    budget: profile.budget,
    over_budget: overBudget,
    // Said for this order only, next to what the profile already holds.
    limits: { avoiding_allergens: cart.extraAllergens, diet: cart.extraDiet, max_total: cart.maxTotal },
    warnings,
  };
}

/** Allergies and a diet said for the current order, for lists that are not the cart itself. */
export async function cartLimits(userId: string): Promise<OrderLimits> {
  const { extraAllergens, extraDiet } = await (await getDb()).transaction((tx) => readCart(tx, userId));
  return { extraAllergens, extraDiet: extraDiet ?? undefined };
}

export async function viewCart(userId: string, profile: Profile) {
  return (await getDb()).transaction(async (tx) => presentCart(await readCart(tx, userId), profile));
}

export async function addToCart(userId: string, profile: Profile, input: AddToCart) {
  await rememberLimits(userId, input);
  return (await getDb()).transaction(async (tx) => {
    await lockCart(tx, userId);
    const [found] = await tx.select({ dish: dishes, restaurant: restaurants }).from(dishes)
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId)).where(eq(dishes.id, input.dishId));
    if (!found) throw new CommerceError("NOT_FOUND", `There is no dish with id ${input.dishId}.`);
    const { dish, restaurant } = found;

    const before = await readCart(tx, userId);
    const changesRestaurant = before.restaurant !== null && before.restaurant.id !== restaurant.id;
    if (changesRestaurant && !input.startNewCart) {
      throw new CommerceError(
        "DIFFERENT_RESTAURANT",
        `The cart holds dishes from ${before.restaurant!.name}. Ask the user before starting a new cart from ${restaurant.name}.`,
      );
    }
    if (changesRestaurant) await tx.delete(cartItems).where(eq(cartItems.userId, userId));

    await tx.update(carts).set({ restaurantId: restaurant.id, version: nextVersion }).where(eq(carts.userId, userId));

    const lines = changesRestaurant ? [] : before.lines;
    if (input.replaceDishId && input.replaceDishId !== dish.id) {
      if (!lines.some((l) => l.dish.id === input.replaceDishId)) {
        throw new CommerceError("NOT_FOUND", `Dish ${input.replaceDishId} is not in the cart, so it cannot be swapped.`);
      }
      await removeLine(tx, userId, input.replaceDishId);
    }

    const existing = lines.find((l) => l.dish.id === dish.id)?.quantity ?? 0;
    const quantity = input.mode === "set" ? input.quantity : existing + input.quantity;
    if (quantity > MAX_QUANTITY) {
      throw new CommerceError("QUANTITY_LIMIT", `One order can hold at most ${MAX_QUANTITY} of a dish.`);
    }
    if (quantity === 0) {
      await removeLine(tx, userId, dish.id);
    } else {
      await tx.insert(cartItems).values({ userId, dishId: dish.id, quantity })
        .onConflictDoUpdate({ target: [cartItems.userId, cartItems.dishId], set: { quantity } });
    }

    // Checked after the change: if anything in the new cart is unsafe, the whole change rolls back.
    const after = await readCart(tx, userId);
    if (quantity > 0) assertOrderable(after, profile);
    if (after.lines.length === 0) await tx.update(carts).set({ restaurantId: null }).where(eq(carts.userId, userId));
    return presentCart(after, profile);
  });
}

async function removeLine(tx: Tx, userId: string, dishId: string) {
  await tx.delete(cartItems).where(and(eq(cartItems.userId, userId), eq(cartItems.dishId, dishId)));
}

const STRICTNESS: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };
export function stricterDiet(a: Diet | null, b: Diet | undefined): Diet | null {
  if (!a || !b) return a ?? b ?? null;
  return STRICTNESS[a] >= STRICTNESS[b] ? a : b;
}
