import { requireUser, route } from "@/lib/http";
import { getHostGroup, openGroup } from "@/lib/services/group";

export const GET = route(async (request) => getHostGroup((await requireUser(request)).id));
export const POST = route(async (request) => openGroup((await requireUser(request)).id));
