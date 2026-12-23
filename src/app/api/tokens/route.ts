import { requireUser, route } from "@/lib/http";
import { createToken } from "@/lib/services/auth";

/** A personal MCP token for Claude Desktop, Cursor or MCP Inspector. It is shown once. */
export const POST = route(async (request) => ({ token: await createToken((await requireUser(request)).id, "mcp") }));
