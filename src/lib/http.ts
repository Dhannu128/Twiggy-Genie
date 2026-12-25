import { cookies } from "next/headers";
import { z } from "zod";
import { CommerceError } from "./errors";
import { findUserByToken, type CurrentUser } from "./services/auth";

const SESSION_COOKIE = "twiggy_session";

export async function setSessionCookie(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 14 * 24 * 60 * 60,
  });
}

export const readSessionToken = async () => (await cookies()).get(SESSION_COOKIE)?.value ?? null;
export const clearSessionCookie = async () => { (await cookies()).delete(SESSION_COOKIE); };

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const token = await readSessionToken();
  const found = token ? await findUserByToken(token) : null;
  // An assistant's token does not become a login by being sent as a cookie.
  return found?.kind === "session" ? found.user : null;
}

/** The address the visitor sees. Behind a proxy, request.url can hold an internal one. */
export function publicOrigin(headers: Headers): string {
  const host = headers.get("x-forwarded-host") ?? headers.get("host") ?? "localhost";
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(host);
  return `${headers.get("x-forwarded-proto")?.split(",")[0] ?? (local ? "http" : "https")}://${host}`;
}

/** Accepts the web session cookie or the same bearer token that MCP uses. */
export async function requireUser(request: Request): Promise<CurrentUser> {
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const user = bearer ? (await findUserByToken(bearer))?.user : await getCurrentUser();
  if (!user) throw new CommerceError("UNAUTHENTICATED", "Log in first.");
  return user;
}

/**
 * For what only the person may do in the web app: change the diet and allergies, drop limits said in chat, and hand out
 * access. An assistant's token is refused here. Otherwise an assistant that read a trick in a menu could switch an allergy off.
 */
export async function requirePerson(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new CommerceError("UNAUTHENTICATED", "Log in to the web app first. An assistant's token cannot do this.");
  return user;
}

export async function readBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.output<T>> {
  const body = await request.json().catch(() => { throw new CommerceError("BAD_REQUEST", "The body must be JSON."); });
  return parse(schema, body);
}

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new CommerceError("BAD_REQUEST", z.prettifyError(result.error));
  return result.data;
}

type Handler<C> = (request: Request, context: C) => Promise<unknown>;

/** Turns a result or a CommerceError into JSON. */
export function route<C>(handler: Handler<C>) {
  return async (request: Request, context: C): Promise<Response> => {
    try {
      const result = await handler(request, context);
      return result instanceof Response ? result : Response.json(result);
    } catch (error) {
      if (error instanceof CommerceError) return Response.json({ error: error.toJSON() }, { status: error.httpStatus });
      console.error(error);
      return Response.json({ error: { code: "INTERNAL", message: "Something went wrong. Try again." } }, { status: 500 });
    }
  };
}
