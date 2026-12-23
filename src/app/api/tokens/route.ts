import { requireUser, route } from "@/lib/http";
import { createToken, disconnectAssistants } from "@/lib/services/auth";

/** A personal MCP token for scripts and clients that cannot log in through the browser. It is shown once. */
export const POST = route(async (request) => ({ token: await createToken((await requireUser(request)).id, "mcp") }));

/** Disconnects every assistant and script of this user. The web app stays logged in. */
export const DELETE = route(async (request) => {
  await disconnectAssistants((await requireUser(request)).id);
  return { disconnected: true };
});
