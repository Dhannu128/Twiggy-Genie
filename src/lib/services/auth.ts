import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gt } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { accessTokens, profiles, users, type Profile } from "@/db/schema";
import { CommerceError } from "@/lib/errors";
import { assertUnderLimit, recordEvent } from "./rate-limit";

const scrypt = promisify(scryptCallback) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
const DAY_MS = 24 * 60 * 60 * 1000;
export const TOKEN_LIFETIME_MS = { session: 14 * DAY_MS, mcp: 60 * DAY_MS };

export interface CurrentUser { id: string; email: string; name: string; profile: Profile }
export type NewProfile = Omit<Profile, "userId">;

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `${salt.toString("base64")}:${hash.toString("base64")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt = "", hash = ""] = stored.split(":");
  const expected = Buffer.from(hash, "base64");
  const actual = await scrypt(password, Buffer.from(salt, "base64"), 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

async function insertToken(tx: Tx, userId: string, kind: "session" | "mcp"): Promise<string> {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date(Date.now() + TOKEN_LIFETIME_MS[kind]);
  await tx.insert(accessTokens).values({ tokenHash: hashToken(token), userId, kind, expiresAt });
  return token;
}

export async function createToken(userId: string, kind: "session" | "mcp"): Promise<string> {
  return (await getDb()).transaction((tx) => insertToken(tx, userId, kind));
}

export async function signUp(input: { email: string; name: string; password: string; profile: NewProfile }) {
  const passwordHash = await hashPassword(input.password);
  return (await getDb()).transaction(async (tx) => {
    const [user] = await tx.insert(users)
      .values({ email: input.email.toLowerCase(), name: input.name, passwordHash })
      .onConflictDoNothing().returning({ id: users.id });
    if (!user) throw new CommerceError("EMAIL_TAKEN", "An account with this email already exists.");
    await tx.insert(profiles).values({ userId: user.id, ...input.profile });
    return insertToken(tx, user.id, "session");
  });
}

// Checked when the email is unknown, so that response time does not reveal who has an account.
const decoyHash = hashPassword(randomBytes(16).toString("hex"));

/** Counted per email, against many guesses at one account, and per address, against one guess at many accounts. */
export async function logIn(email: string, password: string, address = "local"): Promise<string> {
  const attempts = `login:${email.toLowerCase()}`;
  await assertUnderLimit({ key: attempts, max: 10, minutes: 15, message: "Too many wrong passwords for this email. Try again in 15 minutes." });
  const fromHere = `login-from:${address}`;
  await assertUnderLimit({ key: fromHere, max: 50, minutes: 15, message: "Too many wrong passwords from this address. Try again in 15 minutes." });
  const db = await getDb();
  const [user] = await db.select().from(users).where(eq(users.email, email.toLowerCase()));
  const matches = await verifyPassword(password, user?.passwordHash ?? (await decoyHash));
  if (!user?.passwordHash || !matches) {
    await Promise.all([recordEvent(attempts), recordEvent(fromHere)]);
    throw new CommerceError("UNAUTHENTICATED", "Email or password is incorrect.");
  }
  return createToken(user.id, "session");
}

async function createGuest(name: string, kind: "session" | "mcp", profile: NewProfile): Promise<string> {
  return (await getDb()).transaction(async (tx) => {
    const email = `guest-${randomBytes(12).toString("hex")}@guest.invalid`;
    const [user] = await tx.insert(users).values({ email, name }).returning({ id: users.id });
    await tx.insert(profiles).values({ userId: user!.id, ...profile });
    return insertToken(tx, user!.id, kind);
  });
}

/** Backs POST /api/eval/token: a fresh, isolated user with an MCP token and no password. */
export const createEvalUser = (profile: NewProfile) => createGuest("Eval user", "mcp", profile);
export const createDemoUser = (profile: NewProfile) => createGuest("Guest", "session", profile);

export async function findUserByToken(token: string): Promise<{ user: CurrentUser; kind: "session" | "mcp"; expiresAt: Date } | null> {
  const [row] = await (await getDb())
    .select({ id: users.id, email: users.email, name: users.name, profile: profiles, kind: accessTokens.kind, expiresAt: accessTokens.expiresAt })
    .from(accessTokens)
    .innerJoin(users, eq(users.id, accessTokens.userId))
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .where(and(eq(accessTokens.tokenHash, hashToken(token)), gt(accessTokens.expiresAt, new Date())));
  if (!row) return null;
  const { kind, expiresAt, ...user } = row;
  return { user, kind, expiresAt };
}

export async function revokeToken(token: string): Promise<void> {
  await (await getDb()).delete(accessTokens).where(eq(accessTokens.tokenHash, hashToken(token)));
}

export async function disconnectAssistants(userId: string): Promise<void> {
  await (await getDb()).delete(accessTokens).where(and(eq(accessTokens.userId, userId), eq(accessTokens.kind, "mcp")));
}

export async function updateProfile(userId: string, profile: NewProfile): Promise<void> {
  await (await getDb()).update(profiles).set(profile).where(eq(profiles.userId, userId));
}
