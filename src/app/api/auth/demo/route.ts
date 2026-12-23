import { route, setSessionCookie } from "@/lib/http";
import { createDemoUser } from "@/lib/services/auth";
import { profileInput, toProfile } from "@/lib/services/profile-input";

/** Lets a reviewer try Genie without signing up. Every click makes a separate user. */
export const POST = route(async () => {
  const profile = toProfile(profileInput.parse({
    diet: "veg", allergens: ["peanut"], city: "Bengaluru", area: "Indiranagar", address: "42, 100 Feet Road", budget: 500,
  }));
  await setSessionCookie(await createDemoUser(profile));
  return { ok: true };
});
