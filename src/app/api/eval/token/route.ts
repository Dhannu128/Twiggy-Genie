import { parse, route } from "@/lib/http";
import { createEvalUser } from "@/lib/services/auth";
import { claimVisit } from "@/lib/services/rate-limit";
import { evalProfileInput, toEvalProfile } from "@/lib/services/profile-input";

/** Fixed contract for the automated tests: a fresh user with this profile and an MCP bearer token. */
export const POST = route(async (request) => {
  await claimVisit(request, "eval", 600);
  const body = await request.json().catch(() => ({}));
  return { token: await createEvalUser(toEvalProfile(parse(evalProfileInput, body))) };
});
