import {
  createMcpHandler, OAuthError, OAuthErrorCode, requireBearerAuth, type AuthInfo,
} from "@modelcontextprotocol/server";
import { findUserByToken, type CurrentUser } from "@/lib/services/auth";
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

const authenticate = requireBearerAuth({ verifier: { verifyAccessToken } });

// Stateless: every request builds a server for the user behind its token. This also answers older
// MCP clients that still open with "initialize".
const handler = createMcpHandler((ctx) => buildServer(ctx.authInfo!.extra!.user as CurrentUser));

/** The whole MCP endpoint as a function, so the route, Genie and the tests share one path. */
export async function handleMcp(request: Request): Promise<Response> {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  return handler.fetch(request, { authInfo: auth });
}
