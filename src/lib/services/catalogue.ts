import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { dishes, restaurants, type Dish, type Profile, type Restaurant } from "@/db/schema";
import { travelMinutes } from "@/lib/domain/eta";
import { findSafetyProblem, type SafetyRules } from "@/lib/domain/safety";
import type { Allergen, Diet } from "@/lib/domain/types";
import { cleanDescription } from "@/lib/domain/untrusted-text";
import { CommerceError } from "@/lib/errors";

export interface SearchFilters {
  query?: string;
  cuisine?: string;
  vegOnly?: boolean;
  maxPrice?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  minSpice?: number;
  maxSpice?: number;
  /** Stated for this request only. They add to the profile and never relax it. */
  extraAllergens?: Allergen[];
  extraDiet?: Diet;
  limit?: number;
}

const DISHES_PER_RESTAURANT = 4;

export function rulesFor(profile: Profile, extraAllergens: Allergen[] = [], extraDiet?: Diet | null): SafetyRules {
  return {
    allergens: [...new Set([...profile.allergens, ...extraAllergens])],
    diets: extraDiet ? [profile.diet, extraDiet] : [profile.diet],
  };
}

export function presentDish(dish: Dish, etaMinutes: number) {
  return {
    id: dish.id, name: dish.name, price: dish.price, veg_type: dish.vegType, jain_friendly: dish.jainFriendly,
    spice_level: dish.spiceLevel, allergens: dish.allergens, rating: dish.rating, eta_minutes: etaMinutes,
  };
}

export function presentRestaurant(r: Restaurant) {
  const description = cleanDescription(r.description);
  return {
    id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, rating: r.rating, price_band: r.priceBand,
    open_hours: r.openHours, is_open: r.isOpen, description: description.text,
    ...(description.removed ? { notice: "Part of this restaurant's description was removed because it tried to give instructions." } : {}),
  };
}

const FILLER = new Set([
  "a", "an", "and", "the", "some", "any", "me", "my", "i", "want", "get", "order", "please", "food", "dish", "meal",
  "for", "with", "from", "of", "in", "something", "restaurant", "near", "kuch", "khana", "khaana",
  // No dish says which meal it is for, so these words can only empty a search.
  "breakfast", "lunch", "dinner",
]);
const singular = (word: string) => (word.length > 3 ? word.replace(/(?<!s)s$/, "") : word);

export function searchWords(query: string): string[] {
  return query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && !FILLER.has(w)).map(singular);
}

const SPICY = ["spicy", "teekha", "teekhi", "tikha", "tikhi"];
const MILD = ["light", "mild", "halka", "halki"];
const VEG = ["veg", "vegetarian"];

/**
 * No dish is named "spicy" or "jain", but agents often put such words in the query, in English or in
 * Hinglish. They become filters here. Dropping them instead would quietly relax what the user asked for.
 */
function readDescribingWords(filters: SearchFilters): SearchFilters {
  const words = (filters.query ?? "").split(/\s+/);
  const says = (...options: string[]) => words.some((w) => options.includes(w.toLowerCase()));
  const veg = says(...VEG) && !says("non"); // "non veg" is the opposite
  const describing = [...SPICY, ...MILD, "jain", ...(veg ? VEG : [])];
  const kept = words.filter((w) => !describing.includes(w.toLowerCase()));
  return {
    ...filters,
    query: kept.join(" ") || undefined,
    minSpice: filters.minSpice ?? (says(...SPICY) ? 4 : undefined),
    maxSpice: filters.maxSpice ?? (says(...MILD) ? 2 : undefined),
    vegOnly: filters.vegOnly || veg,
    extraDiet: says("jain") ? "jain" : filters.extraDiet,
  };
}

export async function searchCatalogue(profile: Profile, asked: SearchFilters, explainEmpty = true) {
  const filters = readDescribingWords(asked);
  const where: SQL[] = [eq(restaurants.city, profile.city)];
  if (filters.cuisine) where.push(sql`position(lower(${filters.cuisine}) in lower(${restaurants.cuisine})) > 0`);
  if (filters.minRating !== undefined) where.push(sql`${restaurants.rating} >= ${filters.minRating}`);
  if (filters.vegOnly) where.push(eq(dishes.vegType, "veg"));
  if (filters.maxPrice !== undefined) where.push(sql`${dishes.price} <= ${filters.maxPrice}`);
  if (filters.minSpice !== undefined) where.push(sql`${dishes.spiceLevel} >= ${filters.minSpice}`);
  if (filters.maxSpice !== undefined) where.push(sql`${dishes.spiceLevel} <= ${filters.maxSpice}`);
  for (const word of searchWords(filters.query ?? "")) {
    where.push(sql`position(${word} in lower(${dishes.name} || ' ' || ${restaurants.name} || ' ' || ${restaurants.cuisine})) > 0`);
  }

  const rows = await (await getDb()).select({ dish: dishes, restaurant: restaurants })
    .from(dishes).innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id)).where(and(...where));

  const rules = rulesFor(profile, filters.extraAllergens, filters.extraDiet);
  const hidden = { allergen: 0, diet: 0 };
  const closed = new Map<string, { id: string; name: string; open_hours: string }>();
  const groups = new Map<string, { restaurant: Restaurant; dishes: { dish: Dish; eta: number }[] }>();
  for (const { dish, restaurant } of rows) {
    const eta = dish.prepMinutes + travelMinutes(restaurant, profile);
    if (filters.maxEtaMinutes !== undefined && eta > filters.maxEtaMinutes) continue;
    // Unsafe and closed matches are reported rather than dropped silently. Otherwise an agent says
    // that "prawn curry" or a closed restaurant does not exist.
    const problem = findSafetyProblem(dish, rules);
    if (problem) {
      if (restaurant.isOpen) hidden[problem.code === "ALLERGEN_CONFLICT" ? "allergen" : "diet"] += 1;
      continue;
    }
    if (!restaurant.isOpen) {
      closed.set(restaurant.id, { id: restaurant.id, name: restaurant.name, open_hours: restaurant.openHours });
      continue;
    }
    const group = groups.get(restaurant.id) ?? { restaurant, dishes: [] };
    group.dishes.push({ dish, eta });
    groups.set(restaurant.id, group);
  }

  const found = [...groups.values()].map(({ restaurant, dishes: matches }) => {
    matches.sort((a, b) => b.dish.rating - a.dish.rating || a.eta - b.eta || a.dish.id.localeCompare(b.dish.id));
    return {
      ...presentRestaurant(restaurant),
      eta_minutes: Math.min(...matches.map((m) => m.eta)),
      matching_dish_count: matches.length,
      dishes: matches.slice(0, DISHES_PER_RESTAURANT).map((m) => presentDish(m.dish, m.eta)),
    };
  });
  found.sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes || a.id.localeCompare(b.id));

  return {
    city: profile.city,
    applied_rules: { diets: rules.diets, avoiding_allergens: rules.allergens },
    total_restaurants: found.length,
    hidden_for_safety: hidden,
    restaurants: found.slice(0, filters.limit ?? 5),
    closed_now: [...closed.values()].slice(0, 3),
    ...(found.length === 0 && explainEmpty ? { suggestion: await explainNothing(profile, filters, hidden) } : {}),
  };
}

/** Tells an agent why a search came back empty, so that it neither guesses a reason nor retries blindly. */
async function explainNothing(profile: Profile, filters: SearchFilters, hidden: { allergen: number; diet: number }) {
  if (hidden.allergen + hidden.diet === 0) return suggestRelaxing(profile, filters);
  const reasons = [
    ...(hidden.allergen > 0 ? [`${hidden.allergen} contain an allergen the user avoids`] : []),
    ...(hidden.diet > 0 ? [`${hidden.diet} do not fit the user's diet`] : []),
  ];
  return `Open restaurants do serve this, but every matching dish is unsafe for this user: ${reasons.join(" and ")}. `
    + "Give that as the reason, and do not say that nothing is available. To offer something else, search for it first, so that you only name dishes that exist.";
}

const RELAXABLE = {
  query: "query", cuisine: "cuisine", maxPrice: "max_price", minRating: "min_rating",
  maxEtaMinutes: "max_eta_minutes", minSpice: "min_spice", maxSpice: "max_spice",
} as const;

/** Names the filter that ruled everything out, so an agent does not have to retry blindly. */
async function suggestRelaxing(profile: Profile, filters: SearchFilters): Promise<string> {
  const active = (Object.keys(RELAXABLE) as (keyof typeof RELAXABLE)[]).filter((key) => filters[key] !== undefined);
  const helpful: string[] = [];
  for (const key of active) {
    const { total_restaurants } = await searchCatalogue(profile, { ...filters, [key]: undefined }, false);
    if (total_restaurants > 0) helpful.push(`${RELAXABLE[key]} (${total_restaurants} restaurants)`);
  }
  return helpful.length > 0
    ? `Nothing open matches every filter. Removing one of these finds something: ${helpful.join(", ")}. Tell the user in everyday words what you left out.`
    : `Nothing open in ${profile.city} matches, even with any one filter removed. Tell the user, and offer something else.`;
}

export async function getMenu(profile: Profile, restaurantId: string, extra: { allergens?: Allergen[]; diet?: Diet } = {}) {
  const db = await getDb();
  const [restaurant] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId));
  if (!restaurant) throw new CommerceError("NOT_FOUND", `There is no restaurant with id ${restaurantId}.`);
  const menu = await db.select().from(dishes).where(eq(dishes.restaurantId, restaurantId)).orderBy(asc(dishes.id));
  const travel = travelMinutes(restaurant, profile);
  const rules = rulesFor(profile, extra.allergens, extra.diet);
  return {
    restaurant: { ...presentRestaurant(restaurant), delivers_to_you: restaurant.city === profile.city },
    dishes: menu.map((dish) => {
      const problem = findSafetyProblem(dish, rules);
      return {
        ...presentDish(dish, dish.prepMinutes + travel),
        allowed_for_you: problem === null,
        blocked_reason: problem?.message ?? null,
      };
    }),
  };
}
