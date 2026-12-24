import { sql } from "drizzle-orm";
import { Client } from "pg";
import { expect, it } from "vitest";
import { getDb } from "@/db/index";

// The embedded database has no connections to drop, so this needs a real Postgres.
it.skipIf(!process.env.DATABASE_URL)("carries on after the database drops an idle connection", async () => {
  const db = await getDb();
  const { rows } = await db.execute(sql`select pg_backend_pid() as pid`) as unknown as { rows: { pid: number }[] };

  const admin = new Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query("select pg_terminate_backend($1)", [rows[0]?.pid]);
  await admin.end();
  await new Promise((done) => setTimeout(done, 200));

  await expect(db.execute(sql`select 1`)).resolves.toBeDefined();
});
