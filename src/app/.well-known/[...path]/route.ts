import { oauthMetadataResponse } from "@modelcontextprotocol/server";
import { publicOrigin } from "@/lib/http";
import { oauthMetadata } from "@/lib/services/oauth";

/** Tells assistants where to register and log in (RFC 9728 and RFC 8414). */
async function serve(request: Request) {
  const origin = publicOrigin(request.headers);
  const { pathname } = new URL(request.url);
  return oauthMetadataResponse(new Request(origin + pathname, { method: request.method }), {
    oauthMetadata: oauthMetadata(origin), resourceServerUrl: new URL("/mcp", origin), resourceName: "Twiggy",
  }) ?? new Response("Not found", { status: 404 });
}

export { serve as GET, serve as OPTIONS };
