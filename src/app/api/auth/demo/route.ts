import { route, setSessionCookie } from "@/lib/http";
import { createDemoUser } from "@/lib/services/auth";
import { claimVisit } from "@/lib/services/rate-limit";
import { profileInput, toProfile } from "@/lib/services/profile-input";

/** Lets a reviewer try Genie without signing up. Every click makes a separate user. */
export const POST = route(async (request) => {
  await claimVisit(request, "guest", 60);
  const profile = toProfile(profileInput.parse({
    diet: "veg", allergens: ["peanut"], city: "Bengaluru", area: "Indiranagar", address: "42, 100 Feet Road", budget: 500,
  }));
  await setSessionCookie(await createDemoUser(profile));
  return { ok: true };
});
