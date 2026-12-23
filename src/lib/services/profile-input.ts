import { z } from "zod";
import { AREAS, findArea } from "@/lib/domain/locations";
import { parseAllergens } from "@/lib/domain/safety";
import { ALLERGENS, CITIES, DIETS, type City } from "@/lib/domain/types";
import { CommerceError } from "@/lib/errors";
import type { NewProfile } from "./auth";

const DEFAULT_BUDGET = 500;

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

export function toProfile(input: z.infer<typeof profileInput>): NewProfile {
  const area = findArea(input.city, input.area);
  if (!area) throw new CommerceError("BAD_REQUEST", `${input.area} is not a delivery area in ${input.city}.`);
  return {
    diet: input.diet, allergens: toAllergens(input.allergens), city: input.city,
    address: `${input.address}, ${area.name}, ${input.city}`, lat: area.lat, lng: area.lng, budget: input.budget,
  };
}

/** The fixed contract of POST /api/eval/token. Every field may be left out. */
export const evalProfileInput = z.object({
  diet: z.preprocess((v) => (typeof v === "string" ? v.toLowerCase().replace(/[\s-]/g, "") : v), z.enum(DIETS)).default("nonveg"),
  allergens: z.array(z.string()).nullish().transform((v) => v ?? []),
  city: z.preprocess(normaliseCity, z.enum(CITIES)).default("Bengaluru"),
  budget: z.number().positive().nullish().transform((v) => Math.round(v ?? DEFAULT_BUDGET)),
});

export function toEvalProfile(input: z.infer<typeof evalProfileInput>): NewProfile {
  const area = AREAS[input.city][0];
  return {
    diet: input.diet, allergens: toAllergens(input.allergens), city: input.city,
    address: `Eval address, ${area.name}, ${input.city}`, lat: area.lat, lng: area.lng, budget: input.budget,
  };
}

function normaliseCity(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const name = value.trim().toLowerCase();
  const renamed: Record<string, City> = { bangalore: "Bengaluru", bombay: "Mumbai", "new delhi": "Delhi", madras: "Chennai" };
  return renamed[name] ?? CITIES.find((c) => c.toLowerCase() === name) ?? value;
}
