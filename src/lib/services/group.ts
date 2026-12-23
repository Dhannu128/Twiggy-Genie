import { randomBytes } from "node:crypto";
import { and, asc, eq, gt } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { dishes, groupLinks, groupPicks, profiles, users, type Profile } from "@/db/schema";
import { findSafetyProblem } from "@/lib/domain/safety";
import type { Allergen, Diet } from "@/lib/domain/types";
import { CommerceError } from "@/lib/errors";
import { addToCart, readCart, stricterDiet } from "./cart";
import { getMenu, rulesFor } from "./catalogue";

const LINK_HOURS = 6;
const MAX_PICKS = 40;

export interface FriendLimits { allergens: Allergen[]; diet?: Diet }

/**
 * Friends add to the host's own cart, so every existing rule still applies. A pick made after the
 * host saw the summary changes the cart's fingerprint, and the old confirmation id stops working.
 */
export async function openGroup(userId: string) {
  return (await getDb()).transaction(async (tx) => {
    const cart = await readCart(tx, userId);
    if (!cart.restaurant) throw new CommerceError("EMPTY_CART", "Add a dish first. Friends then choose from the same restaurant.");
    await tx.delete(groupLinks).where(eq(groupLinks.userId, userId));
    const code = randomBytes(12).toString("base64url");
    await tx.insert(groupLinks).values({ code, userId, expiresAt: new Date(Date.now() + LINK_HOURS * 3_600_000) });
    return { code, picks: [] };
  });
}

/** Runs when the order is placed, so nobody can add to an order that already left. */
export async function closeGroup(tx: Tx, userId: string) {
  await tx.delete(groupLinks).where(eq(groupLinks.userId, userId));
}

const readPicks = (tx: Tx, code: string) =>
  tx.select({ friend: groupPicks.friend, dish: dishes.name, quantity: groupPicks.quantity }).from(groupPicks)
    .innerJoin(dishes, eq(dishes.id, groupPicks.dishId)).where(eq(groupPicks.code, code)).orderBy(asc(groupPicks.createdAt));

/** The host's view. A null code means that no link is open. */
export async function getHostGroup(userId: string) {
  return (await getDb()).transaction(async (tx) => {
    const [link] = await tx.select().from(groupLinks).where(and(eq(groupLinks.userId, userId), gt(groupLinks.expiresAt, new Date())));
    return link ? { code: link.code, picks: await readPicks(tx, link.code) } : { code: null, picks: [] };
  });
}

async function findGroup(code: string) {
  return (await getDb()).transaction(async (tx) => {
    const [found] = await tx.select({ host: users.name, profile: profiles }).from(groupLinks)
      .innerJoin(users, eq(users.id, groupLinks.userId)).innerJoin(profiles, eq(profiles.userId, groupLinks.userId))
      .where(and(eq(groupLinks.code, code), gt(groupLinks.expiresAt, new Date())));
    const cart = found && await readCart(tx, found.profile.userId);
    if (!cart?.restaurant) throw new CommerceError("NOT_FOUND", "This group order is closed. Ask your friend for a new link.");
    return { ...found!, cart, restaurant: cart.restaurant, picks: await readPicks(tx, code) };
  });
}

/** The friend's view. It leaves out the host's address, budget, diet and allergies. */
export async function getGroupMenu(code: string, friend: FriendLimits) {
  const { host, profile, cart, restaurant, picks } = await findGroup(code);
  const forEveryone = withCartLimits(profile, cart);
  const menu = await getMenu(forEveryone, restaurant.id, friend);
  const allowed = menu.dishes.filter((d) => d.allowed_for_you);
  return {
    host: host.split(" ")[0]!, restaurant: restaurant.name, picks, hidden_count: menu.dishes.length - allowed.length,
    dishes: allowed.map(({ id, name, price, veg_type, spice_level, allergens }) => ({ id, name, price, veg_type, spice_level, allergens })),
  };
}

export async function addGroupPick(code: string, friend: string, dishId: string, quantity: number, limits: FriendLimits) {
  const { profile, cart, restaurant, picks } = await findGroup(code);
  if (picks.length >= MAX_PICKS) throw new CommerceError("QUANTITY_LIMIT", "This group order is full.");
  const db = await getDb();
  const [dish] = await db.select().from(dishes).where(and(eq(dishes.id, dishId), eq(dishes.restaurantId, restaurant.id)));
  if (!dish) throw new CommerceError("NOT_FOUND", `${restaurant.name} does not have this dish.`);
  // Checked here for the friend's own limits. The message must not reveal the host's allergies.
  const problem = findSafetyProblem(dish, rulesFor(withCartLimits(profile, cart), limits.allergens, limits.diet));
  if (problem) throw new CommerceError(problem.code, `${dish.name} does not suit everyone in this order. Choose another dish.`);

  await addToCart(profile.userId, profile, { dishId, quantity, mode: "add" });
  await db.insert(groupPicks).values({ code, friend, dishId, quantity });
}

/** The host's profile, narrowed by any limits they stated in chat for this order. */
function withCartLimits(profile: Profile, cart: { extraAllergens: Allergen[]; extraDiet: Diet | null }): Profile {
  return {
    ...profile,
    allergens: [...new Set([...profile.allergens, ...cart.extraAllergens])],
    diet: stricterDiet(cart.extraDiet, profile.diet)!,
  };
}
