import {
  createMcpHandler, getOAuthProtectedResourceMetadataUrl, OAuthError, OAuthErrorCode, requireBearerAuth, type AuthInfo,
} from "@modelcontextprotocol/server";
import { publicOrigin } from "@/lib/http";
import { findUserByToken, type CurrentUser } from "@/lib/services/auth";
import { allowToolCall } from "@/lib/services/rate-limit";
import { buildServer } from "./server";

async function verifyAccessToken(token: string): Promise<AuthInfo> {
  const found = await findUserByToken(token);
  if (!found) throw new OAuthError(OAuthErrorCode.InvalidToken, "The token is unknown or has expired");
  return {
    token, clientId: found.user.id, scopes: [],
    expiresAt: Math.floor(found.expiresAt.getTime() / 1000),
    extra: { user: found.user },
  };
}

/** Without a valid token the answer is 401, with the address that tells an assistant how to get one. */
const authenticate = (request: Request) => requireBearerAuth({
  verifier: { verifyAccessToken },
  resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(new URL("/mcp", publicOrigin(request.headers))),
})(request);

// Stateless: every request builds a server for the user behind its token. This also answers older
// MCP clients that still open with "initialize".
const handler = createMcpHandler((ctx) => buildServer(ctx.authInfo!.extra!.user as CurrentUser));

/** The whole MCP endpoint as a function, so the route, Genie and the tests share one path. */
export async function handleMcp(request: Request): Promise<Response> {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  if (!allowToolCall(auth.clientId)) {
    return Response.json({ error: "Too many calls. Wait a minute." }, { status: 429, headers: { "Retry-After": "60" } });
  }
  const accept = request.headers.get("accept") ?? "";
  if (accept.includes("text/event-stream") && accept.includes("application/json")) return handler.fetch(request, { authInfo: auth });

  // MCP clients must accept both formats, and the SDK answers 406 otherwise. Plain scripts often
  // accept only JSON or "*/*", so they are served too, with the one result as JSON.
  const headers = new Headers(request.headers);
  headers.set("accept", "application/json, text/event-stream");
  // Built from its parts, because Next.js wraps the request and Node 24 cannot copy a wrapped one.
  const body = request.method === "POST" ? await request.text() : undefined;
  const response = await handler.fetch(new Request(request.url, { method: request.method, headers, body, signal: request.signal }), { authInfo: auth });
  const isStream = response.headers.get("content-type")?.includes("text/event-stream");
  if (!isStream || accept.includes("text/event-stream")) return response;
  const events = (await response.text()).split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim());
  return new Response(events.filter(Boolean).at(-1), { status: response.status, headers: { "Content-Type": "application/json" } });
}
