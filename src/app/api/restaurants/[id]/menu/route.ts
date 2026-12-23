import { requireUser, route } from "@/lib/http";
import { getMenu } from "@/lib/services/catalogue";

export const GET = route<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { profile } = await requireUser(request);
  return getMenu(profile, (await params).id);
});
