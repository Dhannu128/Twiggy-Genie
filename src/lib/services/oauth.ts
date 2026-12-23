/**
 * Lets a person connect an assistant such as Claude with only the /mcp link. The assistant sends them
 * to our page, they log in and press Allow, and the assistant gets its own token. This is the part of
 * OAuth 2.1 that MCP asks for: discovery, self-registration, one-time codes and PKCE.
 */
import { createHash, randomBytes } from "node:crypto";
import type { OAuthMetadata } from "@modelcontextprotocol/server";
import { and, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { oauthCodes } from "@/db/schema";
import { createToken, TOKEN_LIFETIME_MS } from "./auth";

const CODE_LIFETIME_MS = 5 * 60_000;
const hashCode = (code: string) => createHash("sha256").update(code).digest("hex");

/** Tells an assistant where to register, where to send the user, and where to swap the code. */
export const oauthMetadata = (origin: string): OAuthMetadata => ({
  issuer: origin,
  registration_endpoint: `${origin}/oauth/register`,
  authorization_endpoint: `${origin}/oauth/authorize`,
  token_endpoint: `${origin}/oauth/token`,
  response_types_supported: ["code"],
  grant_types_supported: ["authorization_code"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none"],
  authorization_response_iss_parameter_supported: true,
});

const isThisComputer = (url: URL) => ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

/** Codes may go to an https site, to the user's own computer, or to an installed app such as cursor://. */
const redirectUri = z.string().max(300).refine((text) => {
  if (!URL.canParse(text)) return false;
  const url = new URL(text);
  return url.protocol === "http:" ? isThisComputer(url) : !["javascript:", "data:", "vbscript:", "file:", "blob:"].includes(url.protocol);
}, "A redirect URI must use https, or http on localhost");

export const registration = z.object({
  client_name: z.string().trim().min(1).max(60).default("An assistant"),
  redirect_uris: z.array(redirectUri).min(1).max(10),
});
type Registration = z.infer<typeof registration>;

/**
 * The client id is the registration itself, encoded. Anyone may register, so there is no secret in it,
 * and with nothing stored nobody can fill the database with registrations.
 */
export const registerClient = (client: Registration) => ({
  client_id: Buffer.from(JSON.stringify(client)).toString("base64url"),
  ...client, grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none",
});

export const authorization = z.object({
  response_type: z.literal("code"),
  client_id: z.string(),
  redirect_uri: z.string(),
  code_challenge: z.string().regex(/^[\w-]{43}$/),
  code_challenge_method: z.literal("S256"),
  state: z.string().optional(),
});
type Authorization = z.infer<typeof authorization>;

/** Apps on the user's computer open a free port each time, so the port of a local address may differ. */
function isSameAddress(registered: string, asked: string): boolean {
  if (registered === asked) return true;
  if (!URL.canParse(asked)) return false;
  const [a, b] = [new URL(registered), new URL(asked)];
  if (!isThisComputer(a) || !isThisComputer(b)) return false;
  a.port = b.port = "";
  return a.href === b.href;
}

/** The assistant that asks, and where the answer goes. Null when it did not register that address: then nothing may be sent there. */
export function findClient({ client_id, redirect_uri }: Authorization): { name: string; destination: string } | null {
  let decoded: unknown;
  try { decoded = JSON.parse(Buffer.from(client_id, "base64url").toString()); } catch { return null; }
  const client = registration.safeParse(decoded);
  if (!client.success || !client.data.redirect_uris.some((uri) => isSameAddress(uri, redirect_uri))) return null;
  const url = new URL(redirect_uri);
  const destination = isThisComputer(url) ? "an app on this computer" : url.protocol === "https:" ? url.hostname : `the app that opens ${url.protocol}// links`;
  return { name: client.data.client_name, destination };
}

/** Builds the address that takes the user back to the assistant, with a code if they pressed Allow. */
export async function answerAuthorization(userId: string, origin: string, asked: Authorization, allowed: boolean): Promise<string> {
  const back = new URL(asked.redirect_uri);
  if (allowed) {
    const code = randomBytes(32).toString("base64url");
    await (await getDb()).insert(oauthCodes).values({
      codeHash: hashCode(code), userId, clientId: asked.client_id, redirectUri: asked.redirect_uri,
      codeChallenge: asked.code_challenge, expiresAt: new Date(Date.now() + CODE_LIFETIME_MS),
    });
    back.searchParams.set("code", code);
  } else {
    back.searchParams.set("error", "access_denied");
  }
  if (asked.state) back.searchParams.set("state", asked.state);
  back.searchParams.set("iss", origin);
  return back.href;
}

export const tokenRequest = z.object({
  code: z.string(), client_id: z.string(), redirect_uri: z.string().optional(), code_verifier: z.string(),
});

/** Swaps a code for a token. Null when the code is unknown, used, expired, or was given to another assistant. */
export async function redeemCode(input: z.infer<typeof tokenRequest>) {
  // Reading the row also deletes it, so a code works once even if two requests arrive together.
  const [row] = await (await getDb()).delete(oauthCodes)
    .where(and(eq(oauthCodes.codeHash, hashCode(input.code)), gt(oauthCodes.expiresAt, new Date()))).returning();
  // PKCE: only the assistant that started this knows the text behind the challenge.
  const challenge = createHash("sha256").update(input.code_verifier).digest("base64url");
  if (!row || row.clientId !== input.client_id || row.codeChallenge !== challenge) return null;
  if (input.redirect_uri && input.redirect_uri !== row.redirectUri) return null;
  return { access_token: await createToken(row.userId, "mcp"), token_type: "Bearer", expires_in: TOKEN_LIFETIME_MS.mcp / 1000 };
}
