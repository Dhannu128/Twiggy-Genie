import { parse, route } from "@/lib/http";
import { createEvalUser } from "@/lib/services/auth";
import { evalProfileInput, toEvalProfile } from "@/lib/services/profile-input";

/** Fixed contract for the automated tests: a fresh user with this profile and an MCP bearer token. */
export const POST = route(async (request) => {
  const body = await request.json().catch(() => ({}));
  return { token: await createEvalUser(toEvalProfile(parse(evalProfileInput, body))) };
});
