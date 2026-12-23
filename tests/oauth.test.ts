import { Client, StreamableHTTPClientTransport, UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/client";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as wellKnown } from "@/app/.well-known/[...path]/route";
import { POST as register } from "@/app/oauth/register/route";
import { POST as token } from "@/app/oauth/token/route";
import { getDb } from "@/db";
import { oauthCodes } from "@/db/schema";
import { disconnectAssistants, findUserByToken, signUp } from "@/lib/services/auth";
import { answerAuthorization, authorization, findClient } from "@/lib/services/oauth";
import { evalProfileInput, toEvalProfile } from "@/lib/services/profile-input";
import { handleMcp } from "@/mcp/handler";

const SITE = "https://twiggy.test";
const CALLBACK = "https://assistant.test/callback";
let userId = "";

/** The whole site as one fetch, so a real MCP client can discover everything by itself. */
const site = async (url: string | URL, init?: RequestInit): Promise<Response> => {
  const request = new Request(url, init);
  request.headers.set("host", "twiggy.test");
  const { pathname } = new URL(url);
  if (pathname === "/mcp") return handleMcp(request);
  if (pathname === "/oauth/register") return register(request);
  if (pathname === "/oauth/token") return token(request);
  return wellKnown(request);
};

/** An assistant that keeps its login in memory, and remembers where it wanted to send the user. */
function assistant(redirectUrl = CALLBACK) {
  const memory: { client?: any; tokens?: any; verifier?: string; sentTo?: URL } = {};
  const provider: OAuthClientProvider = {
    redirectUrl,
    clientMetadata: { client_name: "Test assistant", redirect_uris: [redirectUrl] },
    clientInformation: () => memory.client,
    saveClientInformation: (client) => { memory.client = client; },
    tokens: () => memory.tokens,
    saveTokens: (tokens) => { memory.tokens = tokens; },
    redirectToAuthorization: (url) => { memory.sentTo = url; },
    saveCodeVerifier: (verifier) => { memory.verifier = verifier; },
    codeVerifier: () => memory.verifier!,
  };
  const transport = () => new StreamableHTTPClientTransport(new URL(`${SITE}/mcp`), { authProvider: provider, fetch: site });
  return { memory, provider, transport };
}

const swap = (form: Record<string, string>) =>
  token(new Request(`${SITE}/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", ...form }) }));

/** Gets as far as the Allow button, and returns what the assistant asked for. */
async function askToConnect(redirectUrl?: string) {
  const app = assistant(redirectUrl);
  await expect(new Client({ name: "test", version: "1.0.0" }).connect(app.transport())).rejects.toThrow(UnauthorizedError);
  return { ...app, asked: authorization.parse(Object.fromEntries(app.memory.sentTo!.searchParams)) };
}
async function allow(asked: any) {
  return new URL(await answerAuthorization(userId, SITE, asked, true)).searchParams.get("code")!;
}

beforeAll(async () => {
  const session = await signUp({ email: "oauth@example.com", name: "Asha", password: "correct horse", profile: toEvalProfile(evalProfileInput.parse({ diet: "jain" })) });
  userId = (await findUserByToken(session))!.user.id;
});

describe("connecting an assistant with only the link", () => {
  it("lets a standard MCP client discover, register, log in and order as that user", async () => {
    const { memory, transport, asked } = await askToConnect();
    expect(memory.sentTo!.origin + memory.sentTo!.pathname).toBe(`${SITE}/oauth/authorize`);
    expect(findClient(asked)).toEqual({ name: "Test assistant", destination: "assistant.test" });

    const back = new URL(await answerAuthorization(userId, SITE, asked, true));
    expect(back.origin + back.pathname).toBe(CALLBACK);
    await transport().finishAuth(back.searchParams);

    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(transport());
    const result: any = await client.callTool({ name: "search_restaurants", arguments: { query: "dosa" } });
    expect(result.isError).toBeFalsy();
    expect((await findUserByToken(memory.tokens.access_token))!.user.profile.diet).toBe("jain");

    await disconnectAssistants(userId);
    expect(await findUserByToken(memory.tokens.access_token)).toBeNull();
  });

  it("gives a token once per code, and only to the assistant that asked", async () => {
    const { memory, asked } = await askToConnect();
    const right = { client_id: asked.client_id, redirect_uri: asked.redirect_uri, code_verifier: memory.verifier! };
    const other = (await askToConnect("https://other.test/callback")).asked;

    for (const wrong of [{ code_verifier: "x".repeat(43) }, { client_id: other.client_id }, { redirect_uri: other.redirect_uri }]) {
      const response = await swap({ ...right, code: await allow(asked), ...wrong });
      expect([response.status, await response.json()]).toEqual([400, { error: "invalid_grant" }]);
    }
    const code = await allow(asked);
    const answers = await Promise.all([swap({ ...right, code }), swap({ ...right, code })]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 400]);
  });

  it("refuses a code after five minutes", async () => {
    const { memory, asked } = await askToConnect();
    const code = await allow(asked);
    await (await getDb()).update(oauthCodes).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await swap({ code, client_id: asked.client_id, code_verifier: memory.verifier! })).status).toBe(400);
  });

  it("sends the answer only to an address the assistant registered", async () => {
    const { asked } = await askToConnect();
    expect(findClient({ ...asked, redirect_uri: "https://evil.test/callback" })).toBeNull();
    expect(findClient({ ...asked, client_id: "made-up" })).toBeNull();
    // An app on the user's computer opens a new port each time. Nothing else about the address may change.
    const local = (await askToConnect("http://localhost:4000/callback")).asked;
    expect(findClient({ ...local, redirect_uri: "http://localhost:5123/callback" })?.destination).toBe("an app on this computer");
    expect(findClient({ ...local, redirect_uri: "http://localhost:5123/other" })).toBeNull();
  });

  it("says no in the way assistants understand", async () => {
    const { asked } = await askToConnect();
    const back = new URL(await answerAuthorization(userId, SITE, { ...asked, state: "abc" }, false));
    expect(Object.fromEntries(back.searchParams)).toEqual({ error: "access_denied", state: "abc", iss: SITE });
  });

  it.each(["http://evil.test/callback", "javascript:alert(1)", "not a url"])("does not register %s", async (uri) => {
    const response = await register(new Request(`${SITE}/oauth/register`, { method: "POST", body: JSON.stringify({ redirect_uris: [uri] }) }));
    expect([response.status, (await response.json()).error]).toEqual([400, "invalid_client_metadata"]);
  });
});
