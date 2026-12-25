import { inputs } from "@/mcp/schemas";
import { readBody, requirePerson, requireUser, route } from "@/lib/http";
import { addToCart, forgetLimits, viewCart } from "@/lib/services/cart";
import { toOrderLimits } from "@/lib/services/profile-input";

export const GET = route(async (request) => {
  const user = await requireUser(request);
  return viewCart(user.id, user.profile);
});

export const POST = route(async (request) => {
  const user = await requireUser(request);
  const a = await readBody(request, inputs.add_to_cart);
  return addToCart(user.id, user.profile, {
    dishId: a.dish_id, quantity: a.quantity, mode: a.mode, replaceDishId: a.replace_dish_id,
    startNewCart: a.start_new_cart, ...toOrderLimits(a),
  });
});

/** Forgets what was said for this order only. The dishes and the profile's own limits stay. */
export const DELETE = route(async () => {
  const user = await requirePerson();
  await forgetLimits(user.id);
  return viewCart(user.id, user.profile);
});
