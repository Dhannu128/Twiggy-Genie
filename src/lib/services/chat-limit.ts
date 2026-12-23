import { and, count, eq, gt } from "drizzle-orm";
import { getDb } from "@/db";
import { chatTurns } from "@/db/schema";
import { CommerceError } from "@/lib/errors";

const WINDOW_MINUTES = 10;
const TURNS_PER_WINDOW = 30;

/** Protects the shared model quota from one visitor using all of it. */
export async function claimChatTurn(userId: string): Promise<void> {
  const db = await getDb();
  const since = new Date(Date.now() - WINDOW_MINUTES * 60_000);
  const [row] = await db.select({ used: count() }).from(chatTurns)
    .where(and(eq(chatTurns.userId, userId), gt(chatTurns.createdAt, since)));
  if (row!.used >= TURNS_PER_WINDOW) {
    throw new CommerceError("TOO_MANY_REQUESTS", `That is ${TURNS_PER_WINDOW} messages in ${WINDOW_MINUTES} minutes. Take a short break and try again.`);
  }
  await db.insert(chatTurns).values({ userId });
}
