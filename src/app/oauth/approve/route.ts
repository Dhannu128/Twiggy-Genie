import { CommerceError } from "@/lib/errors";
import { parse, publicOrigin, requireUser, route } from "@/lib/http";
import { answerAuthorization, authorization, findClient } from "@/lib/services/oauth";

/** The Allow and Cancel buttons post here. The session cookie is SameSite=Lax, so another site cannot press them for the user. */
export const POST = route(async (request) => {
  const user = await requireUser(request);
  const form = await request.formData();
  const asked = parse(authorization, Object.fromEntries(form));
  if (!findClient(asked)) throw new CommerceError("BAD_REQUEST", "This assistant did not register that address.");
  const next = await answerAuthorization(user.id, publicOrigin(request.headers), asked, form.get("answer") === "allow");
  return new Response(null, { status: 303, headers: { Location: next } });
});
