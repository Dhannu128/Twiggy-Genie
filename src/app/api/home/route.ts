import { z } from "zod";
import { indiaHour, momentFor } from "@/lib/domain/moment";
import { parse, requireUser, route } from "@/lib/http";
import { openKitchens, pickDishes } from "@/lib/services/catalogue";
import { cartLimits } from "@/lib/services/cart";
import { getWeather } from "@/lib/services/weather";

const query = z.object({
  cuisine: z.string().max(40).optional(),
  only: z.enum(["cheap", "fast", "spicy", "mild"]).optional(),
});
const ONLY = { cheap: { maxPrice: 200 }, fast: { maxEtaMinutes: 30 }, spicy: { minSpice: 4 }, mild: { maxSpice: 2 } };

/** Dishes for the home screen. No model is involved, so it is quick, free and follows the same safety rules as every search. */
export const GET = route(async (request) => {
  const { id, profile } = await requireUser(request);
  const { cuisine, only } = parse(query, Object.fromEntries(new URL(request.url).searchParams));
  const [weather, limits, kitchens] = await Promise.all([getWeather(profile), cartLimits(id), openKitchens(profile.city)]);
  const moment = momentFor(indiaHour(), weather);
  const picks = await pickDishes(profile, { cuisine, ...(only ? ONLY[only] : {}), ...limits }, cuisine ? [] : moment.dishes);
  return { sky: moment.sky, title: cuisine ?? moment.title, reason: moment.reason, has_weather: weather !== null, kitchens, ...picks };
});
