import { z } from "zod";

/**
 * Assistants do not all write arguments the way a schema asks. Some send dishId for dish_id, null for
 * "not given", or "peanut, soy" where a list belongs. This tidies the arguments, and then the strict
 * schema checks them, so tidying can never skip a rule. Clients still see the plain schema.
 */
export function forgiving<T extends z.ZodObject>(schema: T) {
  return z.preprocess((input) => {
    if (typeof input !== "object" || input === null) return input ?? {};
    const given = new Map(Object.entries(input)
      .filter(([, value]) => value !== null && value !== "")
      .map(([key, value]) => [toSnakeCase(key), value === "true" ? true : value === "false" ? false : value]));
    const tidy: Record<string, unknown> = {};
    for (const field of Object.keys(schema.shape)) {
      const name = [field, ...(OTHER_NAMES[field] ?? [])].find((n) => given.has(n));
      if (name) tidy[field] = given.get(name);
    }
    if (typeof tidy.avoid_allergens === "string") tidy.avoid_allergens = tidy.avoid_allergens.split(",");
    return tidy;
  }, schema);
}

const toSnakeCase = (key: string) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/** Names that mean the same thing. Anything else unknown is ignored, as JSON Schema allows. */
const OTHER_NAMES: Record<string, readonly string[]> = {
  restaurant_id: ["restaurant", "id"],
  dish_id: ["dish", "item_id", "item", "id"],
  quantity: ["qty", "count"],
  confirmation_id: ["confirmation", "id"],
  order_id: ["order", "id"],
  query: ["q", "search", "text"],
  veg_only: ["veg", "is_veg", "vegetarian"],
  max_price: ["price_max", "max_dish_price"],
  min_rating: ["rating"],
  max_eta_minutes: ["max_eta", "eta", "max_delivery_minutes"],
  avoid_allergens: ["allergens", "allergies", "exclude_allergens"],
  max_total: ["max_budget", "budget"],
};
