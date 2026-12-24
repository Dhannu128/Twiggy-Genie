import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import { seedIfEmpty } from "./seed";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const MIGRATIONS = path.join(process.cwd(), "drizzle");

async function connectPostgres(url: string): Promise<Db> {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { attachDatabasePool } = await import("@vercel/functions");
  // Neon's address says "require". The driver already checks the certificate then, but logs a warning on every start.
  const connectionString = url.replace("sslmode=require", "sslmode=verify-full");
  const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 5_000 });
  // The hosted database sleeps when nobody is ordering, and drops open connections when it does.
  // Without this listener, one dropped connection would stop the whole app. The pool opens a new one by itself.
  pool.on("error", (error) => console.warn("A database connection was dropped:", error.message));
  // On Vercel, this closes idle connections before a quiet function is paused. Elsewhere it changes nothing.
  attachDatabasePool(pool);
  return drizzle(pool, { schema }) as unknown as Db;
}

/** Embedded Postgres for local work and tests. It sets itself up, so `npm run dev` just works. */
async function connectEmbedded(): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const { mkdir } = await import("node:fs/promises");
  const dir = process.env.PGLITE_DIR || path.join(process.cwd(), ".data", "pglite");
  if (!dir.startsWith("memory://")) await mkdir(path.dirname(dir), { recursive: true });
  const db = drizzle(new PGlite(dir), { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  await seedIfEmpty(db as unknown as Db);
  return db as unknown as Db;
}

// Kept on globalThis so that Next's hot reload does not open a second connection.
const holder = globalThis as unknown as { twiggyDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!holder.twiggyDb) {
    const url = process.env.DATABASE_URL;
    if (!url && process.env.VERCEL) throw new Error("DATABASE_URL is required in production.");
    holder.twiggyDb = url ? connectPostgres(url) : connectEmbedded();
    holder.twiggyDb.catch(() => { holder.twiggyDb = undefined; });
  }
  return holder.twiggyDb;
}
