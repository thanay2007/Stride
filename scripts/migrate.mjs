import pg from "pg";
import { readFile, readdir } from "node:fs/promises";
import { config } from "dotenv";
config({ path: [".env.local", ".env"], quiet: true });
const connectionString =
  process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!connectionString || process.env.STRIDE_FIXTURES)
  throw Error("Set DATABASE_URL for the target database");
// STRIDE_DB_WEBSOCKET=1: port 5432 is blocked, so use Postgres over WebSocket (443).
const db =
  process.env.STRIDE_DB_WEBSOCKET === "1"
    ? new (await import("@neondatabase/serverless")).Client({
        connectionString,
      })
    : new pg.Client({
        connectionString: connectionString.replace(
          "sslmode=require",
          "sslmode=verify-full",
        ),
      });
await db.connect();
try {
  await db.query("BEGIN");
  await db.query("SELECT pg_advisory_xact_lock(894319)");
  await db.query(
    "CREATE TABLE IF NOT EXISTS stride_migrations(name text PRIMARY KEY, applied_at timestamptz DEFAULT now())",
  );
  for (const name of (await readdir("migrations"))
    .filter((n) => n.endsWith(".sql"))
    .sort()) {
    if (
      (await db.query("SELECT 1 FROM stride_migrations WHERE name=$1", [name]))
        .rowCount
    )
      continue;
    await db.query(await readFile("migrations/" + name, "utf8"));
    await db.query("INSERT INTO stride_migrations(name) VALUES($1)", [name]);
    console.log("Applied", name);
  }
  await db.query("COMMIT");
} catch (e) {
  await db.query("ROLLBACK");
  throw e;
} finally {
  await db.end();
}
