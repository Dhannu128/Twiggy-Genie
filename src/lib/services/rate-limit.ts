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

/** Protects the shared model quota from one visitor using all of it. */
export async function claimChatTurn(userId: string): Promise<void> {
  const key = `chat:${userId}`;
  await assertUnderLimit({ key, max: 30, minutes: 10, message: "That is 30 messages in 10 minutes. Take a short break and try again." });
  await recordEvent(key);
}
