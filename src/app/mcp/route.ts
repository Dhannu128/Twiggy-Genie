import { preflight, withCors } from "@/lib/cors";
import { handleMcp } from "@/mcp/handler";

export const maxDuration = 60;

const serve = withCors(handleMcp);
export { serve as DELETE, serve as GET, serve as POST, preflight as OPTIONS };
