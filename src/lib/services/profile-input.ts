import { z } from "zod";
import { AREAS, findArea } from "@/lib/domain/locations";
import { parseAllergens } from "@/lib/domain/safety";
import { ALLERGENS, CITIES, DIETS, type City, type Diet } from "@/lib/domain/types";
import { CommerceError } from "@/lib/errors";
import type { NewProfile } from "./auth";
import { HIGH_VALUE_LIMIT, type OrderLimits } from "./cart";

const DEFAULT_BUDGET = 500;

const DIET_WORDS: Record<string, Diet> = { vegetarian: "veg", nonvegetarian: "nonveg", egg: "eggetarian" };
/** Reads "Non-veg" and "vegetarian" as the four diets of the contract. */
export const dietInput = z.preprocess((value) => {
  if (typeof value !== "string") return value;
  const word = value.toLowerCase().replace(/[\s_-]/g, "");
  return DIET_WORDS[word] ?? word;
}, z.enum(DIETS));

export const profileInput = z.object({
  diet: z.enum(DIETS),
  allergens: z.array(z.string().max(40)).max(20).default([]),
  city: z.enum(CITIES),
  area: z.string().max(60),
  address: z.string().trim().min(5).max(200),
  budget: z.number().int().min(50).max(100_000).default(DEFAULT_BUDGET),
});

export function toAllergens(input: string[]) {
  const { allergens, unknown } = parseAllergens(input);
  if (unknown.length > 0) {
    throw new CommerceError(
      "BAD_REQUEST",
      `Twiggy cannot check these allergens: ${unknown.join(", ")}. It can check: ${ALLERGENS.join(", ")}.`,
    );
  }
  return allergens;
}

/** What the user said for this order only, as tools and the web app send it. */
export const toOrderLimits = (a: { avoid_allergens?: string[]; diet?: Diet; max_total?: number }): OrderLimits =>
  ({ extraAllergens: toAllergens(a.avoid_allergens ?? []), extraDiet: a.diet, maxTotal: a.max_total });

export function toProfile(input: z.infer<typeof profileInput>): NewProfile {
  const area = findArea(input.city, input.area);
  if (!area) throw new CommerceError("BAD_REQUEST", `${input.area} is not a delivery area in ${input.city}.`);
  return {
    diet: input.diet, allergens: toAllergens(input.allergens), uncheckedAllergens: [], city: input.city,
    address: `${input.address}, ${area.name}, ${input.city}`, lat: area.lat, lng: area.lng, budget: input.budget,
  };
}

/** The fixed contract of POST /api/eval/token. Every field may be left out. */
export const evalProfileInput = z.object({
  diet: dietInput.default("nonveg"),
  allergens: z.preprocess((v) => (typeof v === "string" ? v.split(",") : v ?? []), z.array(z.string())),
  city: z.preprocess(normaliseCity, z.enum(CITIES)).default("Bengaluru"),
  // Without a budget, only the ₹2,000 rule applies. A smaller number would be a limit that nobody set.
  budget: z.preprocess((v) => v ?? HIGH_VALUE_LIMIT, z.coerce.number().positive().transform(Math.round)),
});

export function toEvalProfile(input: z.infer<typeof evalProfileInput>): NewProfile {
  const area = AREAS[input.city][0];
  // A test user cannot be asked to choose again, so an allergen without labels is kept and every cart warns about it.
  const { allergens, unknown } = parseAllergens(input.allergens);
  return {
    diet: input.diet, allergens, uncheckedAllergens: unknown, city: input.city,
    address: `Eval address, ${area.name}, ${input.city}`, lat: area.lat, lng: area.lng, budget: input.budget,
  };
}

function normaliseCity(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const name = value.trim().toLowerCase();
  const renamed: Record<string, City> = { bangalore: "Bengaluru", bombay: "Mumbai", "new delhi": "Delhi", madras: "Chennai" };
  return renamed[name] ?? CITIES.find((c) => c.toLowerCase() === name) ?? value;
}
