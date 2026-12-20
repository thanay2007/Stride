import { DatabaseSync } from "node:sqlite";
const email = process.argv[2]?.trim().toLowerCase();
if (!email) throw Error("Provide the email of an existing registered user.");
const db = new DatabaseSync(
  (process.env.STRIDE_DATA || ".data") + "/stride.db",
);
const result = db.prepare("UPDATE users SET admin=1 WHERE email=?").run(email);
if (!result.changes) throw Error("Register the account in STRIDE first.");
console.log("Administrator access granted to the selected account.");
