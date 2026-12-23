import { z } from "zod";
import { readBody, route } from "@/lib/http";
import { DIETS } from "@/lib/domain/types";
import { addGroupPick, getGroupMenu } from "@/lib/services/group";
import { toAllergens } from "@/lib/services/profile-input";

// No login here: the unguessable code in the link is what lets a friend in.
type Context = { params: Promise<{ code: string }> };

const limits = { diet: z.enum(DIETS).optional(), allergens: z.array(z.string().max(40)).max(20).default([]) };
const pick = z.object({ ...limits, friend: z.string().trim().min(1).max(40), dish_id: z.string(), quantity: z.number().int().min(1).max(5) });

/** A POST body keeps a friend's allergies out of the URL and the server logs. */
export const POST = route<Context>(async (request, { params }) => {
  const { code } = await params;
  const body = await readBody(request, z.union([pick, z.object(limits)]));
  const friend = { diet: body.diet, allergens: toAllergens(body.allergens) };
  if ("dish_id" in body) await addGroupPick(code, body.friend, body.dish_id, body.quantity, friend);
  return getGroupMenu(code, friend);
});
