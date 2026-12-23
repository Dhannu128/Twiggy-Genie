import { preflight, withCors } from "@/lib/cors";
import { registerClient, registration } from "@/lib/services/oauth";

export const POST = withCors(async (request) => {
  const client = registration.safeParse(await request.json().catch(() => null));
  if (!client.success) return Response.json({ error: "invalid_client_metadata", error_description: client.error.issues[0]!.message }, { status: 400 });
  return Response.json(registerClient(client.data), { status: 201 });
});
export const OPTIONS = preflight;
