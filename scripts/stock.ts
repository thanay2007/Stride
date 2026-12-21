import { config } from "dotenv";
import { randomInt } from "node:crypto";
config({ path: [".env.local", ".env"], quiet: true });
async function seed() {
  const { all, setting, run, putSetting, atomic } = await import("../lib/db");
  if (!process.argv.includes("--demo"))
    throw Error("Use --demo to assign simulated quantities.");
  await atomic(async () => {
    if (await setting("initialStock", false))
      throw Error("Demo quantities already initialized.");
    const rows = await all<{ id: string }>(
      "SELECT id FROM products p WHERE external_id IS NOT NULL AND published=1 AND NOT EXISTS (SELECT 1 FROM inventory WHERE product=p.id AND qty>0) AND NOT EXISTS(SELECT 1 FROM stock_log WHERE product=p.id)",
    );
    if (!rows.length) throw Error("No untouched imports.");
    for (const row of rows) {
      const levels = Array.from({ length: 9 }, () => randomInt(1, 13));
      await run(
        "UPDATE inventory SET qty=CASE size " +
          levels.map((_, i) => "WHEN " + (i + 4) + " THEN ?").join(" ") +
          " ELSE qty END WHERE product=? AND qty=0",
        ...levels,
        row.id,
      );
    }
    await putSetting(
      "initialStock",
      rows.map((p) => p.id),
    );
    await run(
      "INSERT INTO audit(actor,action,target) VALUES(?,?,?)",
      "Store setup",
      "Initialize demo inventory",
      rows.length + " imports",
    );
    console.log(
      "Initialized",
      rows.length,
      "pairs",
      await all("SELECT count(*) AS sizes,sum(qty) AS units FROM inventory"),
    );
  });
}
seed().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
