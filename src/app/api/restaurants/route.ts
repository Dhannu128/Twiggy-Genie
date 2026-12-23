import { z } from "zod";
import { parse, requireUser, route } from "@/lib/http";
import { searchCatalogue } from "@/lib/services/catalogue";

const flag = z.enum(["true", "false"]).transform((v) => v === "true").optional();
const number = z.coerce.number().min(0).optional();
const query = z.object({
  q: z.string().max(200).optional(), cuisine: z.string().max(40).optional(), veg: flag, max_price: number,
  min_rating: number, max_eta: number, min_spice: number, max_spice: number, include_closed: flag,
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const GET = route(async (request) => {
  const { profile } = await requireUser(request);
  const q = parse(query, Object.fromEntries(new URL(request.url).searchParams));
  return searchCatalogue(profile, {
    query: q.q, cuisine: q.cuisine, vegOnly: q.veg, maxPrice: q.max_price, minRating: q.min_rating,
    maxEtaMinutes: q.max_eta, minSpice: q.min_spice, maxSpice: q.max_spice, includeClosed: q.include_closed, limit: q.limit,
  });
});
