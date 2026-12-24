import { inputs } from "@/mcp/schemas";
import { readBody, requireUser, route } from "@/lib/http";
import { previewOrder } from "@/lib/services/orders";
import { toOrderLimits } from "@/lib/services/profile-input";

export const POST = route(async (request) => {
  const user = await requireUser(request);
  return previewOrder(user.id, user.profile, toOrderLimits(await readBody(request, inputs.preview_order)));
});
