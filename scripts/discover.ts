// Bulk-load more brands and activities from Packet's StockX catalogue.
//
//   npm run catalog:discover -- --per 2 --publish --demo-stock
//   npm run catalog:discover -- --brands "Nike,Puma" --per 3 --publish
//   npm run catalog:discover -- --spin-only        (360° frames for existing products, no credits)
//   npm run catalog:discover -- --dry              (search only, imports nothing)
//   npm run catalog:discover -- --source sneaks    (Sneaks-API only, no Packet credits)
//   --source both (default) merges Packet and Sneaks-API results by style code.
//   --build-3d                                     (queue real 3D models from the 360° photos)
//   npm run catalog:discover -- --approve          (publish every finished 3D model in review)
//   npm run catalog:discover -- --spin-only --build-3d  (build or rebuild 3D models with pipeline v2)
//   Imports queue a 3D build for every pair with a turntable; add --no-3d to skip.
//
// Each search and each product detail uses Packet credits. Responses are cached
// in .data/packet so re-runs and --spin-only never repeat a paid request.
import { config } from "dotenv";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import type { External } from "../lib/packet";
config({ path: [".env.local", ".env"], quiet: true });

type Plan = [query: string, brand: string, activity: string];
const plan: Plan[] = [
  ["Nike Air Max 90", "Nike", "Lifestyle"],
  ["Nike Dunk Low", "Nike", "Lifestyle"],
  ["Nike Cortez", "Nike", "Lifestyle"],
  ["Nike Pegasus 41", "Nike", "Running"],
  ["Nike Vomero 5", "Nike", "Running"],
  ["Nike Kobe 6 Protro", "Nike", "Basketball"],
  ["Nike LeBron 21", "Nike", "Basketball"],
  ["Nike SB Dunk Low", "Nike", "Skateboarding"],
  ["Jordan 4 Retro", "Jordan", "Basketball"],
  ["Jordan 11 Retro", "Jordan", "Basketball"],
  ["Jordan 3 Retro", "Jordan", "Basketball"],
  ["adidas Campus 00s", "Adidas", "Lifestyle"],
  ["adidas Handball Spezial", "Adidas", "Lifestyle"],
  ["adidas Superstar", "Adidas", "Lifestyle"],
  ["adidas Ultraboost", "Adidas", "Running"],
  ["adidas Adizero Adios Pro", "Adidas", "Running"],
  ["adidas Forum Low", "Adidas", "Basketball"],
  ["Puma Suede Classic", "Puma", "Lifestyle"],
  ["Puma Palermo", "Puma", "Lifestyle"],
  ["Puma MB.03 LaMelo", "Puma", "Basketball"],
  ["Puma Velocity Nitro", "Puma", "Running"],
  ["New Balance 550", "New Balance", "Lifestyle"],
  ["New Balance 9060", "New Balance", "Lifestyle"],
  ["New Balance 2002R", "New Balance", "Running"],
  ["New Balance 990v6", "New Balance", "Running"],
  ["ASICS Gel-1130", "ASICS", "Running"],
  ["ASICS Gel-NYC", "ASICS", "Lifestyle"],
  ["ASICS Gel-Nimbus", "ASICS", "Running"],
  ["Onitsuka Tiger Mexico 66", "Onitsuka Tiger", "Lifestyle"],
  ["Vans Sk8-Hi", "Vans", "Skateboarding"],
  ["Vans Knu Skool", "Vans", "Skateboarding"],
  ["Converse Chuck 70", "Converse", "Lifestyle"],
  ["Converse Run Star Hike", "Converse", "Lifestyle"],
  ["Hoka Clifton 9", "Hoka", "Running"],
  ["Hoka Speedgoat", "Hoka", "Trail"],
  ["On Cloudmonster", "On", "Running"],
  ["Salomon XT-6", "Salomon", "Trail"],
  ["Reebok Club C 85", "Reebok", "Lifestyle"],
  ["Saucony Shadow 6000", "Saucony", "Lifestyle"],
];
const arg = (name: string) => {
  const i = process.argv.indexOf("--" + name);
  return i < 0 ? undefined : process.argv[i + 1];
};
const flag = (name: string) => process.argv.includes("--" + name);
const kids =
  /\b(GS|PS|TD|Kids|Infant|Toddler|Preschool|Grade School|Little Kids|Big Kids)\b/i;
const cache = ".data/packet";

async function main() {
  const { stockx, normalize, importProduct } = await import("../lib/packet");
  const { all, run } = await import("../lib/db");
  await mkdir(cache, { recursive: true });

  // 1. Turntable frames for products that are already in the store (cached, free).
  const files = (await readdir(cache)).filter((n) => n.endsWith(".json"));
  let spun = 0;
  for (const name of files) {
    try {
      const p = normalize(
        JSON.parse(await readFile(cache + "/" + name, "utf8")),
      );
      if (!p.spin) continue;
      const done = await all(
        "SELECT id FROM products WHERE external_id=? AND (spin IS NULL OR spin<>?)",
        p.external,
        p.spin,
      );
      if (!done.length) continue;
      await run(
        "UPDATE products SET spin=? WHERE external_id=?",
        p.spin,
        p.external,
      );
      spun++;
    } catch {
      /* Cached search pages and partial files are ignored. */
    }
  }
  console.log(`360° frames saved for ${spun} existing product(s).`);
  if (flag("approve")) {
    // Publish every finished 360° reconstruction that is waiting for review.
    const ready = await all<{ id: string; product: string }>(
      "SELECT id,product FROM assets WHERE status='Review' AND kind='Spin' ORDER BY rowid",
    );
    for (const a of ready) {
      await run(
        "UPDATE products SET model=?,region=NULL WHERE id=?",
        "/api/assets/" + a.id,
        a.product,
      );
      await run("UPDATE assets SET status='Approved' WHERE id=?", a.id);
    }
    const pending = await all(
      "SELECT id FROM assets WHERE kind='Spin' AND status NOT IN ('Review','Approved','Rejected','Failed','Cancelled')",
    );
    console.log(
      `Approved ${ready.length} 3D model(s).` +
        (pending.length
          ? ` ${pending.length} still building; run again when the worker finishes.`
          : ""),
    );
    if (!flag("build-3d") && !flag("publish") && !flag("dry")) return;
  }
  if (flag("spin-only")) {
    if (flag("build-3d")) await build3d();
    return;
  }

  const fx = Number(process.env.STRIDE_USD_INR);
  if (!fx || fx < 1) throw Error("Set STRIDE_USD_INR in .env.local first.");
  const per = Math.max(1, Math.min(8, Number(arg("per")) || 2));
  const max = Number(arg("max")) || 80;
  const brands = arg("brands")
    ?.split(",")
    .map((b) => b.trim().toLowerCase());
  const live = flag("publish"),
    dry = flag("dry"),
    demo = flag("demo-stock");
  const known = new Set(
    (
      await all<{ external_id: string | null; sku: string | null }>(
        "SELECT external_id,sku FROM products",
      )
    ).flatMap(
      (r) => [r.external_id, r.sku?.toLowerCase()].filter(Boolean) as string[],
    ),
  );
  let imported = 0;
  const source = (arg("source") || "both").toLowerCase();
  const usePacket = source !== "sneaks" && !!process.env.PCKT_API_KEY;
  const useSneaks = source !== "packet";
  if (source !== "sneaks" && !process.env.PCKT_API_KEY)
    console.log("PCKT_API_KEY is not set: using Sneaks-API only.");
  let sneaksDown = false;
  // Import one Packet listing by its StockX id (detail is cached after the first paid call).
  async function viaPacket(id: string, activity: string) {
    const file = cache + "/" + id + ".json";
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(file, "utf8"));
    } catch {
      await wait(7000);
      raw = await fetchDetail(id);
      await writeFile(file, JSON.stringify(raw));
    }
    return normalize(raw);
  }
  for (const [query, brand, activity] of plan) {
    if (brands && !brands.includes(brand.toLowerCase())) continue;
    if (imported >= max) break;
    const slug = query.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const ours = (b: string) =>
      b.toLowerCase().startsWith(brand.toLowerCase().split(" ")[0]);
    type Candidate = {
      title: string;
      sku: string;
      packet?: string;
      sneaks?: SneaksShoe;
    };
    const candidates = new Map<string, Candidate>();
    if (usePacket) {
      const key = cache + "/search-" + slug + ".json";
      let rows: Awaited<ReturnType<typeof stockx.searchProducts>>;
      try {
        rows = JSON.parse(await readFile(key, "utf8"));
      } catch {
        await wait(7000);
        rows = await stockx.searchProducts(query);
        await writeFile(key, JSON.stringify(rows));
      }
      for (const r of rows)
        if (!kids.test(r.title) && ours(r.brand) && !known.has(r.id))
          candidates.set(r.sku.trim().toLowerCase(), {
            title: r.title,
            sku: r.sku.trim(),
            packet: r.id,
          });
    }
    if (useSneaks && !sneaksDown) {
      const shoes = await sneaksSearch(query, slug);
      if (shoes === null) sneaksDown = true;
      for (const s of shoes || []) {
        const sku = s.styleID.trim().toLowerCase();
        if (kids.test(s.shoeName) || !ours(s.brand || "")) continue;
        const c = candidates.get(sku);
        if (c) c.sneaks = s;
        else
          candidates.set(sku, { title: s.shoeName, sku: s.styleID, sneaks: s });
      }
    }
    const picks = [...candidates.values()]
      .filter((c) => !known.has(c.sku.toLowerCase()))
      .slice(0, per);
    console.log(
      `${query}: ${
        picks.map((p) => p.title + (p.packet ? "" : " [Sneaks]")).join(" · ") ||
        "nothing new"
      }`,
    );
    if (dry) continue;
    for (const pick of picks) {
      if (imported >= max) break;
      try {
        let p: External | null = null;
        if (pick.packet) p = await viaPacket(pick.packet, activity);
        else if (usePacket) {
          // A Sneaks-API find: look up the same SKU on Packet for the full
          // record and turntable photos. Falls back to the Sneaks data.
          await wait(7000);
          const hit = (await stockx.searchProducts(pick.sku)).find(
            (r) => r.sku.trim().toLowerCase() === pick.sku.toLowerCase(),
          );
          if (hit && !known.has(hit.id)) p = await viaPacket(hit.id, activity);
        }
        if (!p && pick.sneaks) p = await fromSneaks(pick.sneaks);
        if (!p || !p.retail || !p.description || !p.color) {
          console.log(
            "  skipped (missing photo, retail price, colour or description)",
            pick.title,
          );
          continue;
        }
        const r = await importProduct(p, Math.round(fx * p.retail), live, 0, {
          category: activity,
          stock: demo,
          build3d: !flag("no-3d"),
        });
        known.add(p.external);
        known.add(p.sku.toLowerCase());
        imported++;
        console.log(
          `  + ${p.name} (${activity}${p.spin ? ", 360°" : ""}${
            p.external.startsWith("sneaks:") ? ", via Sneaks-API" : ""
          }${r.published ? ", live" : ", draft"})`,
        );
      } catch (e) {
        console.log(
          "  skipped",
          pick.title,
          e instanceof Error ? e.message : "",
        );
      }
    }
  }
  console.log(`Imported ${imported} product(s).`);
  if (flag("build-3d")) await build3d();
}
/** Queue real 3D reconstructions from StockX turntables (run the Python worker afterwards). */
async function build3d() {
  const { catalog, all } = await import("../lib/db");
  const { needsSpinBuild } = await import("../lib/model");
  const { queueSpinReconstruction } = await import("../lib/spin3d");
  // Builds anything without a model from the current pipeline, so older
  // carved models are rebuilt with pipeline v2.
  const assets = await all<{
    product: string;
    kind: string;
    status: string;
    pipeline: number | null;
  }>("SELECT product,kind,status,pipeline FROM assets WHERE kind='Spin'");
  const todo = (await catalog(true)).filter((p) => needsSpinBuild(p, assets));
  console.log(`Queueing 3D reconstruction for ${todo.length} product(s).`);
  for (const p of todo) {
    try {
      await queueSpinReconstruction(p);
      console.log("  queued", p.name);
    } catch (e) {
      console.log("  skipped", p.name, e instanceof Error ? e.message : "");
    }
  }
  if (todo.length)
    console.log(
      "Start the worker (see README) and approve each model in Admin → Studio.",
    );
}
// ---------- Sneaks-API (github.com/druv5319/Sneaks-API) ----------
type SneaksShoe = {
  shoeName: string;
  brand?: string;
  styleID: string;
  colorway?: string;
  retailPrice?: number;
  thumbnail?: string;
  releaseDate?: string;
  description?: string;
  urlKey?: string;
};
const sneaksCache = ".data/sneaks";
/** StockX search through Sneaks-API. Returns null when the source is unreachable. */
async function sneaksSearch(query: string, slug: string) {
  const file = sneaksCache + "/search-" + slug + ".json";
  try {
    return JSON.parse(await readFile(file, "utf8")) as SneaksShoe[];
  } catch {
    /* not cached yet */
  }
  let scraper: {
    getProductsAndInfo: (
      key: string,
      count: number,
      cb: (e: Error | null, p: unknown[] | null) => void,
    ) => void;
  };
  try {
    const { createRequire } = await import("node:module");
    scraper = createRequire(import.meta.url)(
      "sneaks-api/scrapers/stockx-scraper",
    );
  } catch {
    console.log(
      "Sneaks-API is not installed. Run: npm install --save-dev sneaks-api (or use --source packet).",
    );
    return null;
  }
  const silence = console.log;
  const found = await new Promise<SneaksShoe[] | null>((done) => {
    const timer = setTimeout(() => done(null), 20000);
    console.log = () => {};
    scraper.getProductsAndInfo(query, 20, (error, products) => {
      clearTimeout(timer);
      done(
        error || !products
          ? null
          : products.map((p) => JSON.parse(JSON.stringify(p)) as SneaksShoe),
      );
    });
  }).finally(() => (console.log = silence));
  if (!found) {
    console.log(
      "  Sneaks-API returned nothing. Its StockX search may no longer work, so Packet is used on its own.",
    );
    return null;
  }
  await mkdir(sneaksCache, { recursive: true });
  await writeFile(file, JSON.stringify(found));
  return found;
}
/** Build an import record from Sneaks-API data. Only StockX-hosted photos are accepted. */
async function fromSneaks(s: SneaksShoe): Promise<External | null> {
  const src = (s.thumbnail || "")
    .replace(
      /^https:\/\/stockx(-assets)?\.imgix\.net\//,
      "https://images.stockx.com/images/",
    )
    .split("?")[0];
  const m =
    /^https:\/\/images\.stockx\.com\/images\/([^/]+?)(?:-Product)?(?:_V\d)?\.(?:jpg|png|webp)$/i.exec(
      src,
    );
  if (!m) return null;
  // StockX names its turntable after the product photo. Keep it only if frame 1 exists.
  const template = `https://images.stockx.com/360/${m[1]}/Images/${m[1]}/Lv2/img{n}.jpg`;
  const head = await fetch(template.replace("{n}", "01") + "?w=200", {
    method: "HEAD",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  const description = (s.description || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  const name = s.shoeName;
  return {
    external: "sneaks:" + s.styleID.trim(),
    sku: s.styleID.trim(),
    id: (s.urlKey || name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 98),
    name,
    brand: s.brand === "adidas" ? "Adidas" : s.brand || "",
    color: s.colorway || "",
    category: "Lifestyle",
    description,
    released: s.releaseDate || null,
    retail: Number(s.retailPrice) || 0,
    fit: /\(W\)|Women/i.test(name) ? "women" : "men",
    image: src,
    gallery: [],
    spin: head?.ok ? template + "|36" : null,
  };
}
// Raw product JSON (kept whole so later runs can re-normalise it).
async function fetchDetail(id: string) {
  const res = await fetch(
    "https://api.pckt.sh/v1/catalog/stockx/product?" +
      new URLSearchParams({ id }),
    {
      headers: { Authorization: "Bearer " + process.env.PCKT_API_KEY },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  );
  if (res.status === 429) {
    await wait(15000);
    return fetchDetail(id);
  }
  if (!res.ok) throw Error("Packet returned " + res.status);
  return res.json();
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
