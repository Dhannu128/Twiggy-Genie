/**
 * Lets MCP clients that run in a browser call these routes. This is safe because access needs a
 * bearer token or a one-time code, and never a cookie.
 */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
};

export const withCors = (handle: (request: Request) => Promise<Response>) => async (request: Request) => {
  const response = await handle(request);
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(CORS)) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
};

export const preflight = () => new Response(null, { status: 204, headers: CORS });
