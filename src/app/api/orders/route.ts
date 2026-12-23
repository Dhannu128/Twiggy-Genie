import { inputs } from "@/mcp/schemas";
import { readBody, requireUser, route } from "@/lib/http";
import { listOrders, placeOrder } from "@/lib/services/orders";

export const GET = route(async (request) => ({ orders: await listOrders((await requireUser(request)).id) }));

export const POST = route(async (request) => {
  const user = await requireUser(request);
  const { confirmation_id } = await readBody(request, inputs.place_order);
  return placeOrder(user.id, user.profile, confirmation_id);
});
