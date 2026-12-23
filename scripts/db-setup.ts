/** Creates the tables and loads the dataset. Safe to run again. */
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import type { Db } from "../src/db/index";
import { seedIfEmpty } from "../src/db/seed";

const url = process.env.DATABASE_URL;
if (!url) {
  console.log("DATABASE_URL is empty. The embedded database sets itself up when the app starts.");
  process.exit(0);
}
const pool = new Pool({ connectionString: url });
const db = drizzle(pool);
await migrate(db, { migrationsFolder: "drizzle" });
const seeded = await seedIfEmpty(db as unknown as Db);
const { rows } = await db.execute(sql`select (select count(*) from restaurants) r, (select count(*) from dishes) d`);
console.log(seeded ? "Seeded." : "Already seeded.", rows[0]);
await pool.end();
