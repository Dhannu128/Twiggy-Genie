import { clearSessionCookie, readSessionToken, route } from "@/lib/http";
import { revokeToken } from "@/lib/services/auth";

export const POST = route(async () => {
  const token = await readSessionToken();
  if (token) await revokeToken(token);
  await clearSessionCookie();
  return { ok: true };
});
