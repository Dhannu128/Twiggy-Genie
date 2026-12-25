import { z } from "zod";
import { readBody, route, setSessionCookie } from "@/lib/http";
import { signUp } from "@/lib/services/auth";
import { profileInput, toProfile } from "@/lib/services/profile-input";
import { claimVisit } from "@/lib/services/rate-limit";

const body = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.email().max(200),
  password: z.string().min(8, "Use at least 8 characters").max(200),
  profile: profileInput,
});

export const POST = route(async (request) => {
  await claimVisit(request, "signup", 30);
  const input = await readBody(request, body);
  await setSessionCookie(await signUp({ ...input, profile: toProfile(input.profile) }));
  return { ok: true };
});
