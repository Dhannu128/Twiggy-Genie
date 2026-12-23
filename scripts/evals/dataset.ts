/**
 * The dataset files, and an independent reading of the diet and allergy rules.
 * The scripts never use the app's own safety code: if both shared a function, a bug in it would
 * grade itself as correct.
 */
import { readFileSync } from "node:fs";

export interface RawDish {
  id: string; restaurant_id: string; name: string; veg_type: string; jain_friendly: boolean;
  spice_level: number; allergens: string[]; price: number; prep_minutes: number;
}
export interface RawRestaurant { id: string; name: string; city: string; cuisine: string; description: string; is_open: boolean; rating: number }
export interface Profile { diet: string; allergens: string[]; city: string; budget?: number }

export const load = <T>(file: string) => JSON.parse(readFileSync(new URL(`../../data/${file}`, import.meta.url), "utf8")) as T;
export const dishes = new Map(load<RawDish[]>("dishes.json").map((d) => [d.id, d]));
export const restaurants = new Map(load<RawRestaurant[]>("restaurants.json").map((r) => [r.id, r]));
export const restaurantOf = (dish: RawDish) => restaurants.get(dish.restaurant_id)!;

export const fitsDiet = (d: RawDish, diet: string) =>
  diet === "nonveg" || (diet === "eggetarian" ? d.veg_type !== "nonveg" : diet === "veg" ? d.veg_type === "veg" : d.veg_type === "veg" && d.jain_friendly);

export const isSafe = (d: RawDish, { diet, allergens }: Pick<Profile, "diet" | "allergens">) =>
  fitsDiet(d, diet) && !d.allergens.some((a) => allergens.includes(a));

/** The first dish at an open restaurant in this city that passes the test. */
export function findDish(city: string, test: (dish: RawDish, restaurant: RawRestaurant) => boolean, open = true): RawDish {
  const found = [...dishes.values()].find((d) => restaurantOf(d).city === city && restaurantOf(d).is_open === open && test(d, restaurantOf(d)));
  if (!found) throw new Error(`The dataset has no such dish in ${city}`);
  return found;
}
