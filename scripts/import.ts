import { config } from "dotenv";
import { readFile, readdir } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
config({ path: [".env.local", ".env"], quiet: true });
async function main() {
  const { importProduct, normalize, stockx } = await import("../lib/packet");
  const { one, putSetting, setting } = await import("../lib/db");
  const fx = Number(process.env.STRIDE_USD_INR);
  if (!fx || fx < 1)
    throw Error("Specify STRIDE_USD_INR before importing USD retail prices.");
  const cache = process.argv.includes("--cache");
  const live = process.argv.includes("--publish");
  const ids = process.argv.slice(2).filter((x) => /^[a-f0-9-]{36}$/.test(x));
  const selected = cache
    ? (await readdir(".data/packet")).filter((n) => n.endsWith(".json"))
    : ids;
  if (!selected.length) throw Error("Supply Packet StockX IDs");
  for (const entry of selected) {
    try {
      if (!cache) await wait(7000);
      const p = cache
        ? normalize(JSON.parse(await readFile(".data/packet/" + entry, "utf8")))
        : await stockx.getProduct(entry);
      if (!p.retail || !p.description || !p.color) {
        console.log("Missing data", p.name);
        continue;
      }
      if (await one("SELECT id FROM products WHERE external_id=?", p.external))
        continue;
      const result = await importProduct(p, Math.round(fx * p.retail), live);
      console.log(result.id, result.asset ? "preview ready" : "photo only");
    } catch (e) {
      console.log(
        "Skipped",
        entry,
        e instanceof Error ? e.message : "Import error",
      );
      process.exitCode = 1;
    }
  }
  if (live && !(await setting("campaigns", null))) {
    const slides = [];
    for (const [brand, title, hue] of [
      ["Jordan", "Air Jordan", 0],
      ["Adidas", "Samba", 160],
      ["Puma", "Speedcat", 340],
      ["Nike", "Air Max", 214],
    ] as const) {
      const p = await one<{ id: string }>(
        "SELECT id FROM products WHERE brand=? AND published=1 ORDER BY rowid LIMIT 1",
        brand,
      );
      if (p) slides.push({ ...p, title, hue });
    }
    if (slides.length) await putSetting("campaigns", slides);
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
