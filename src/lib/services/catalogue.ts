import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { dishes, restaurants, type Dish, type Profile, type Restaurant } from "@/db/schema";
import { travelMinutes } from "@/lib/domain/eta";
import { findSafetyProblem, parseAllergens, type SafetyRules } from "@/lib/domain/safety";
import type { Allergen, Diet } from "@/lib/domain/types";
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
  sort?: SearchOrder;
  limit?: number;
}

export type SearchOrder = "rating" | "price" | "price_high" | "eta" | "spice";
interface Match { dish: Dish; restaurant: Restaurant; eta: number; named: number }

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

/**
 * The description is left out on purpose. Some restaurants write orders to the AI in it, and it holds nothing a
 * customer needs. Text that is never sent needs no filter, and no filter catches everything.
 */
export function presentRestaurant(r: Restaurant) {
  return {
    id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, rating: r.rating, price_band: r.priceBand,
    open_hours: r.openHours, is_open: r.isOpen,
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
 * No dish is named "spicy", "jain" or "gluten free", but agents often put such words in the query, in English or in
 * Hinglish. They become filters here. Dropping them instead would quietly relax what the user asked for.
 */
function readDescribingWords(filters: SearchFilters): SearchFilters {
  const free: Allergen[] = [];
  const query = (filters.query ?? "").replace(/(\p{L}+?)(?:[\s-]free|[\s-]?less)(?!\p{L})/giu, (whole, word: string) => {
    const { allergens } = parseAllergens([word]);
    free.push(...allergens);
    return allergens.length > 0 ? " " : whole;
  });
  const words = query.split(/\s+/);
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
    extraAllergens: [...(filters.extraAllergens ?? []), ...free],
    extraDiet: says("jain") ? "jain" : filters.extraDiet,
  };
}

/** Every open and safe dish that fits the filters. What was left out is counted, so that nothing vanishes in silence. */
async function findMatches(profile: Profile, filters: SearchFilters) {
  const where: SQL[] = [eq(restaurants.city, profile.city)];
  if (filters.cuisine) where.push(sql`position(lower(${filters.cuisine}) in lower(${restaurants.cuisine})) > 0`);
  if (filters.minRating !== undefined) where.push(sql`${restaurants.rating} >= ${filters.minRating}`);
  if (filters.vegOnly) where.push(eq(dishes.vegType, "veg"));
  if (filters.maxPrice !== undefined) where.push(sql`${dishes.price} <= ${filters.maxPrice}`);
  if (filters.minSpice !== undefined) where.push(sql`${dishes.spiceLevel} >= ${filters.minSpice}`);
  if (filters.maxSpice !== undefined) where.push(sql`${dishes.spiceLevel} <= ${filters.maxSpice}`);
  const wanted = searchWords(filters.query ?? "");
  for (const word of wanted) {
    const text = sql`lower(${dishes.name} || ' ' || ${restaurants.name} || ' ' || ${restaurants.cuisine})`;
    // "Dosa Junction 7" must not find Dosa Junction 97, so a number has to match as a whole.
    where.push(/^\d+$/.test(word) ? sql`${text} ~ ${`(^|\\D)${word}(\\D|$)`}` : sql`position(${word} in ${text}) > 0`);
  }

  const rows = await (await getDb()).select({ dish: dishes, restaurant: restaurants })
    .from(dishes).innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id)).where(and(...where));

  const rules = rulesFor(profile, filters.extraAllergens, filters.extraDiet);
  const hidden = { allergen: 0, diet: 0 };
  const closed = new Map<string, { id: string; name: string; open_hours: string }>();
  const matches: Match[] = [];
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
    const name = dish.name.toLowerCase();
    matches.push({ dish, restaurant, eta, named: wanted.filter((word) => name.includes(word)).length });
  }
  return { matches, wanted, rules, hidden, closed: [...closed.values()] };
}

export async function searchCatalogue(profile: Profile, asked: SearchFilters, explainEmpty = true) {
  const filters = readDescribingWords(asked);
  const { matches, wanted, rules, hidden, closed } = await findMatches(profile, filters);
  const groups = new Map<string, Match[]>();
  for (const m of matches) groups.set(m.restaurant.id, [...(groups.get(m.restaurant.id) ?? []), m]);

  // The best dish of each restaurant decides the order of the restaurants.
  const better = BEST_FIRST[filters.sort ?? "rating"];
  const found = [...groups.values()].map((group) => group.sort((a, b) => better(a, b) || a.dish.id.localeCompare(b.dish.id)))
    .sort((a, b) => better(a[0]!, b[0]!) || a[0]!.dish.id.localeCompare(b[0]!.dish.id));
  const suggestion = found.length === 0 ? explainEmpty && await explainNothing(profile, filters, hidden) : explainOthers(wanted, found);

  return {
    city: profile.city,
    applied_rules: { diets: rules.diets, avoiding_allergens: rules.allergens, cannot_check: profile.uncheckedAllergens },
    total_restaurants: found.length,
    hidden_for_safety: hidden,
    restaurants: found.slice(0, filters.limit ?? 5).map((group) => ({
      ...presentRestaurant(group[0]!.restaurant),
      eta_minutes: Math.min(...group.map((m) => m.eta)),
      matching_dish_count: group.length,
      dishes: group.slice(0, DISHES_PER_RESTAURANT).map((m) => presentDish(m.dish, m.eta)),
    })),
    closed_now: closed.slice(0, 3),
    ...(suggestion ? { suggestion } : {}),
  };
}

const byRating = (a: Match, b: Match) =>
  b.restaurant.rating - a.restaurant.rating || b.dish.rating - a.dish.rating || a.eta - b.eta;
/** A dish that carries the words in its own name beats one whose restaurant does: "biryani" means the dish. */
const BEST_FIRST: Record<SearchOrder, (a: Match, b: Match) => number> = {
  rating: (a, b) => b.named - a.named || byRating(a, b),
  price: (a, b) => a.dish.price - b.dish.price || byRating(a, b),
  price_high: (a, b) => b.dish.price - a.dish.price || byRating(a, b),
  eta: (a, b) => a.eta - b.eta || byRating(a, b),
  spice: (a, b) => b.dish.spiceLevel - a.dish.spiceLevel || byRating(a, b),
};

/** "Paneer Biryani (Large)" and "Paneer Biryani" are the same thing to someone who is only looking around. */
const plainName = (dish: Dish) => dish.name.replace(/\s*\(.*\)$/, "");

/** For people who are only looking around: an hour of waiting costs a dish as much as one star. */
const worth = ({ dish, eta }: Match) => dish.rating - eta / 60;

const SHELF = 8;

/** The best dish of every kind for the home screen, at most two from one restaurant. Dishes in `first` go before the rest. */
export async function pickDishes(profile: Profile, filters: SearchFilters, first: readonly string[] = []) {
  const { matches, hidden } = await findMatches(profile, filters);
  const suits = (m: Match) => (first.includes(plainName(m.dish)) ? 0 : 1);
  matches.sort((a, b) => suits(a) - suits(b) || worth(b) - worth(a) || a.dish.id.localeCompare(b.dish.id));
  const picked: Match[] = [];
  for (const match of matches) {
    // One full row of dishes that suit the moment is better than two rows that mostly do not.
    if (picked.length === SHELF || (picked.length >= SHELF / 2 && first.length > 0 && suits(match) === 1)) break;
    if (picked.some((p) => plainName(p.dish) === plainName(match.dish))) continue;
    if (picked.filter((p) => p.restaurant.id === match.restaurant.id).length < 2) picked.push(match);
  }
  return {
    dishes: picked.slice(0, picked.length === SHELF || first.length === 0 ? SHELF : SHELF / 2).map((m) => ({ ...presentDish(m.dish, m.eta), restaurant: m.restaurant.name })),
    total: matches.length, hidden_for_safety: hidden,
  };
}

/** The kitchens with an open restaurant in this city. */
export async function openKitchens(city: Profile["city"]): Promise<string[]> {
  const rows = await (await getDb()).selectDistinct({ cuisine: restaurants.cuisine }).from(restaurants)
    .where(and(eq(restaurants.city, city), eq(restaurants.isOpen, true)));
  return rows.map((r) => r.cuisine);
}

/** "Biryani" also matches the noodles of a place called Biryani Blues. An agent should not sell those as biryani. */
function explainOthers(wanted: string[], found: Match[][]): string | false {
  if (wanted.length === 0 || found.flat().some((m) => m.named > 0)) return false;
  return `No dish here has "${wanted.join(" ")}" in its own name. These match by the name or cuisine of the restaurant. If the user asked for that dish, say that it is not available before you offer one of these.`;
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
