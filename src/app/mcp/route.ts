import { handleMcp } from "@/mcp/handler";

export const maxDuration = 60;

// Browser-based MCP clients need CORS. This is safe because access needs a bearer token and never a cookie.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
};

async function serve(request: Request) {
  const response = await handleMcp(request);
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(CORS)) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
}

export { serve as DELETE, serve as GET, serve as POST };
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
