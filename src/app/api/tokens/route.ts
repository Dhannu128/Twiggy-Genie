import { requirePerson, route } from "@/lib/http";
import { createToken, disconnectAssistants } from "@/lib/services/auth";

/** A personal MCP token for scripts and clients that cannot log in through the browser. It is shown once. */
export const POST = route(async () => ({ token: await createToken((await requirePerson()).id, "mcp") }));

/** Disconnects every assistant and script of this user. The web app stays logged in. */
export const DELETE = route(async () => {
  await disconnectAssistants((await requirePerson()).id);
  return { disconnected: true };
});
