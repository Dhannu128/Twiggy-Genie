import { readBody, requireUser, route } from "@/lib/http";
import { updateProfile } from "@/lib/services/auth";
import { profileInput, toProfile } from "@/lib/services/profile-input";

export const GET = route(async (request) => {
  const { name, email, profile } = await requireUser(request);
  return { name, email, profile };
});

export const PUT = route(async (request) => {
  const user = await requireUser(request);
  await updateProfile(user.id, toProfile(await readBody(request, profileInput)));
  return { ok: true };
});
