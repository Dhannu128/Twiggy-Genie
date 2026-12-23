import { preflight, withCors } from "@/lib/cors";
import { redeemCode, tokenRequest } from "@/lib/services/oauth";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };
const refuse = (error: string) => Response.json({ error }, { status: 400, ...NO_STORE });

export const POST = withCors(async (request) => {
  const form = Object.fromEntries(new URLSearchParams(await request.text()));
  if (form.grant_type !== "authorization_code") return refuse("unsupported_grant_type");
  const input = tokenRequest.safeParse(form);
  if (!input.success) return refuse("invalid_request");
  const token = await redeemCode(input.data);
  return token ? Response.json(token, NO_STORE) : refuse("invalid_grant");
});
export const OPTIONS = preflight;
