import { z } from "zod";
import { readBody, route, setSessionCookie } from "@/lib/http";
import { logIn } from "@/lib/services/auth";

const body = z.object({ email: z.string().max(200), password: z.string().max(200) });

export const POST = route(async (request) => {
  const { email, password } = await readBody(request, body);
  await setSessionCookie(await logIn(email, password));
  return { ok: true };
});
