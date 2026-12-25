import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { CITIES, LABELLED_ALLERGENS, VEG_TYPES } from "@/lib/domain/types";
import type { Db } from "./index";
import { dishes, restaurants } from "./schema";

const restaurantRow = z.object({
  id: z.string(), name: z.string(), city: z.enum(CITIES), cuisine: z.string(), description: z.string(),
  lat: z.number(), lng: z.number(), rating: z.number(), open_hours: z.string(), is_open: z.boolean(),
  price_band: z.number().int(),
});

const dishRow = z.object({
  id: z.string(), restaurant_id: z.string(), name: z.string(), veg_type: z.enum(VEG_TYPES),
  jain_friendly: z.boolean(), spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.enum(LABELLED_ALLERGENS)), price: z.number().int().positive(),
  prep_minutes: z.number().int(), rating: z.number(),
});

async function load<T>(file: string, row: z.ZodType<T>): Promise<T[]> {
  const raw = await readFile(path.join(process.cwd(), "data", file), "utf8");
  // An unknown allergen or diet value stops the seed: a bad label here would become a safety bug.
  return z.array(row).parse(JSON.parse(raw));
}

export async function seedIfEmpty(db: Db): Promise<boolean> {
  const existing = await db.select({ id: restaurants.id }).from(restaurants).limit(1);
  if (existing.length > 0) return false;

  const restaurantRows = await load("restaurants.json", restaurantRow);
  const dishRows = await load("dishes.json", dishRow);

  await db.transaction(async (tx) => {
    await tx.insert(restaurants).values(restaurantRows.map((r) => ({
      ...r, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band,
    })));
    const rows = dishRows.map((d) => ({
      ...d, restaurantId: d.restaurant_id, vegType: d.veg_type, jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level, prepMinutes: d.prep_minutes,
    }));
    for (let i = 0; i < rows.length; i += 500) await tx.insert(dishes).values(rows.slice(i, i + 500));
  });
  return true;
}
