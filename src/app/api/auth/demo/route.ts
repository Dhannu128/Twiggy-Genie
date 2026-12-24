import { z } from "zod";
import { GUESTS, type Guest } from "@/lib/domain/guests";
import { parse, route, setSessionCookie } from "@/lib/http";
import { createDemoUser } from "@/lib/services/auth";
import { claimVisit } from "@/lib/services/rate-limit";
import { profileInput, toProfile } from "@/lib/services/profile-input";

const body = z.object({ guest: z.enum(Object.keys(GUESTS) as [Guest, ...Guest[]]).default("veg") });

/** Lets a reviewer try Genie without signing up. Every click makes a separate user. */
export const POST = route(async (request) => {
  await claimVisit(request, "guest", 60);
  const { guest } = parse(body, await request.json().catch(() => ({})));
  await setSessionCookie(await createDemoUser(toProfile(profileInput.parse(GUESTS[guest]))));
  return { ok: true };
});
