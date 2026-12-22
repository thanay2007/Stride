import { DatabaseSync } from "node:sqlite";
const email = process.argv[2]?.trim().toLowerCase();
if (!email) throw Error("Provide the email of an existing registered user.");
if (!process.env.STRIDE_FIXTURES && !process.env.STRIDE_TEST_DATA) {
  const { config } = await import("dotenv");
  config({ path: [".env.local", ".env"], quiet: true });
}
if (
  process.env.DATABASE_URL &&
  !process.env.STRIDE_FIXTURES &&
  !process.env.STRIDE_TEST_DATA
) {
  const { default: pg } = await import("pg");
  const db = new pg.Client({
    connectionString: process.env.DATABASE_URL.replace(
      "sslmode=require",
      "sslmode=verify-full",
    ),
  });
  await db.connect();
  const result = await db.query("UPDATE users SET admin=1 WHERE email=$1", [
    email,
  ]);
  await db.end();
  if (!result.rowCount) throw Error("Register the account in STRIDE first.");
} else {
  const db = new DatabaseSync(
    (process.env.STRIDE_DATA || ".data") + "/stride.db",
  );
  const result = db
    .prepare("UPDATE users SET admin=1 WHERE email=?")
    .run(email);
  if (!result.changes) throw Error("Register the account in STRIDE first.");
}
console.log("Administrator access granted to the selected account.");
