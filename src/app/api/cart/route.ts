import { inputs } from "@/mcp/schemas";
import { readBody, requireUser, route } from "@/lib/http";
import { addToCart, viewCart } from "@/lib/services/cart";
import { toAllergens } from "@/lib/services/profile-input";

export const GET = route(async (request) => {
  const user = await requireUser(request);
  return viewCart(user.id, user.profile);
});

export const POST = route(async (request) => {
  const user = await requireUser(request);
  const a = await readBody(request, inputs.add_to_cart);
  return addToCart(user.id, user.profile, {
    dishId: a.dish_id, quantity: a.quantity, mode: a.mode, replaceDishId: a.replace_dish_id,
    startNewCart: a.start_new_cart, extraAllergens: toAllergens(a.avoid_allergens ?? []), extraDiet: a.diet,
  });
});
