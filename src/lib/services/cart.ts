import { and, asc, eq } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { cartItems, carts, dishes, restaurants, type Dish, type Profile, type Restaurant } from "@/db/schema";
import { travelMinutes } from "@/lib/domain/eta";
import { findSafetyProblem } from "@/lib/domain/safety";
import type { Allergen, Diet } from "@/lib/domain/types";
import { CommerceError } from "@/lib/errors";
import { rulesFor } from "./catalogue";

export const MAX_QUANTITY = 50;

export interface CartState {
  restaurant: Restaurant | null;
  lines: { dish: Dish; quantity: number }[];
  extraAllergens: Allergen[];
  extraDiet: Diet | null;
}

export interface AddToCart {
  dishId: string;
  quantity: number;
  /** "add" raises the quantity, "set" makes it exact ("make it two"), and "set" to 0 removes the dish. */
  mode: "add" | "set";
  /** Swap: this dish leaves the cart in the same transaction. */
  replaceDishId?: string;
  /** Empties a cart from another restaurant first. */
  startNewCart?: boolean;
  extraAllergens?: Allergen[];
  extraDiet?: Diet;
}

/** Creates the cart row if needed and locks it, so two requests cannot interleave. */
export async function lockCart(tx: Tx, userId: string) {
  await tx.insert(carts).values({ userId }).onConflictDoNothing();
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
  return cart!;
}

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
  };
}

export async function clearCart(tx: Tx, userId: string) {
  await tx.delete(cartItems).where(eq(cartItems.userId, userId));
  await tx.update(carts).set({ restaurantId: null, extraAllergens: [], extraDiet: null }).where(eq(carts.userId, userId));
}

/** Throws if any dish breaks the user's limits or the restaurant cannot take the order. */
export function assertOrderable(cart: CartState, profile: Profile) {
  if (cart.restaurant) assertRestaurant(cart.restaurant, profile);
  const rules = rulesFor(profile, cart.extraAllergens, cart.extraDiet);
  for (const { dish } of cart.lines) {
    const problem = findSafetyProblem(dish, rules);
    if (problem) throw new CommerceError(problem.code, problem.message, { dish_id: dish.id });
  }
}

function assertRestaurant(restaurant: Restaurant, profile: Profile) {
  if (!restaurant.isOpen) {
    throw new CommerceError("RESTAURANT_CLOSED", `${restaurant.name} is closed and cannot take orders.`);
  }
  if (restaurant.city !== profile.city) {
    throw new CommerceError("OUT_OF_DELIVERY_AREA", `${restaurant.name} is in ${restaurant.city} and does not deliver to ${profile.city}.`);
  }
}

export function cartTotals(cart: CartState, profile: Profile) {
  const total = cart.lines.reduce((sum, l) => sum + l.dish.price * l.quantity, 0);
  const prep = Math.max(0, ...cart.lines.map((l) => l.dish.prepMinutes));
  const travel = cart.restaurant ? travelMinutes(cart.restaurant, profile) : 0;
  return { total, prep, travel };
}

export function presentCart(cart: CartState, profile: Profile) {
  const { total, prep, travel } = cartTotals(cart, profile);
  const overBudget = total > profile.budget;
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
    warnings: overBudget ? [`The total of ₹${total} is above the user's budget of ₹${profile.budget}. Tell the user.`] : [],
  };
}

export async function viewCart(userId: string, profile: Profile) {
  return (await getDb()).transaction(async (tx) => presentCart(await readCart(tx, userId), profile));
}

export async function addToCart(userId: string, profile: Profile, input: AddToCart) {
  return (await getDb()).transaction(async (tx) => {
    const locked = await lockCart(tx, userId);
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

    // Limits stated in chat stay on the cart until it is ordered, and can only grow.
    await tx.update(carts).set({
      restaurantId: restaurant.id,
      extraAllergens: [...new Set([...locked.extraAllergens, ...(input.extraAllergens ?? [])])],
      extraDiet: stricterDiet(locked.extraDiet, input.extraDiet),
    }).where(eq(carts.userId, userId));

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
    if (after.lines.length === 0) await clearCart(tx, userId);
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
