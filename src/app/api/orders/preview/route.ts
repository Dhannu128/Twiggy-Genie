import { inputs } from "@/mcp/schemas";
import { readBody, requireUser, route } from "@/lib/http";
import { previewOrder } from "@/lib/services/orders";

export const POST = route(async (request) => {
  const user = await requireUser(request);
  const { max_total } = await readBody(request, inputs.preview_order);
  return previewOrder(user.id, user.profile, max_total);
});
