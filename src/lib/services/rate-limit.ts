import { and, count, eq, gt, lt, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { rateEvents } from "@/db/schema";
import { CommerceError } from "@/lib/errors";

interface Limit { key: string; max: number; minutes: number; message: string }

/** Counted in the database, because on Vercel each request may run in a different process. */
export async function assertUnderLimit({ key, max, minutes, message }: Limit): Promise<void> {
  const since = new Date(Date.now() - minutes * 60_000);
  const [row] = await (await getDb()).select({ used: count() }).from(rateEvents)
    .where(and(eq(rateEvents.key, key), gt(rateEvents.createdAt, since)));
  if (row!.used >= max) throw new CommerceError("TOO_MANY_REQUESTS", message);
}

export async function recordEvent(key: string): Promise<void> {
  const db = await getDb();
  await db.insert(rateEvents).values({ key });
  // No limit looks back further than an hour, so older rows are only clutter.
  await db.delete(rateEvents).where(and(eq(rateEvents.key, key), lt(rateEvents.createdAt, sql`now() - interval '1 hour'`)));
}

/** Vercel sets this header itself, so a visitor cannot choose it. Without Vercel, all visitors share one count. */
export const addressOf = (request: Request) => request.headers.get("x-real-ip") ?? "local";

/** For pages that anyone can call without logging in, so that a script cannot fill the database with users. */
export async function claimVisit(request: Request, what: string, max: number): Promise<void> {
  const key = `${what}:${addressOf(request)}`;
  await assertUnderLimit({ key, max, minutes: 10, message: "Too many new users from this address. Try again in 10 minutes." });
  await recordEvent(key);
}

const WINDOW_MS = 60_000;
const calls = new Map<string, { since: number; used: number }>();

/**
 * Counts tool calls per user for a minute. This one lives in memory: two more database trips on every tool call
 * would slow down each order, and a runaway loop keeps hitting the same warm process anyway.
 */
export function allowToolCall(userId: string, max = 300, now = Date.now()): boolean {
  const seen = calls.get(userId);
  if (!seen || now - seen.since >= WINDOW_MS) {
    for (const [id, { since }] of calls) if (now - since >= WINDOW_MS) calls.delete(id);
    calls.set(userId, { since: now, used: 1 });
    return true;
  }
  seen.used += 1;
  return seen.used <= max;
}

/** Protects the shared model quota from one visitor using all of it. */
export async function claimChatTurn(userId: string): Promise<void> {
  const key = `chat:${userId}`;
  await assertUnderLimit({ key, max: 30, minutes: 10, message: "That is 30 messages in 10 minutes. Take a short break and try again." });
  await recordEvent(key);
}
