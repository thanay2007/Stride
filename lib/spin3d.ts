import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { root, run } from "./db";
import { PIPELINE, spinFrames, type Product } from "./model";

/**
 * Queue a full 3D reconstruction from a product's StockX turntable photos.
 * The Python worker (services/reconstruction/spin.py) calibrates the camera, fits a
 * generated shape to every photo outline, bakes the texture from the photos and puts
 * the finished model live on the product page (kind "Spin").
 */
export async function queueSpinReconstruction(
  p: Pick<Product, "id" | "spin" | "gallery">,
) {
  const frames = spinFrames(p, 1200).map((u) => u.replace("fm=webp", "fm=jpg"));
  if (frames.length < 12)
    throw Error("This product has no StockX 360° photos.");
  const id = randomUUID(),
    dir = root + "/" + id;
  await mkdir(dir, { recursive: true });
  try {
    // Download every frame; StockX sometimes misses one or two of a set.
    const photos: (Buffer | null)[] = [];
    for (const src of frames) {
      const url = new URL(src);
      if (
        url.origin !== "https://images.stockx.com" ||
        !url.pathname.startsWith("/360/")
      )
        throw Error("Unexpected photo host.");
      const res = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      }).catch(() => null);
      const ok =
        res?.ok && res.headers.get("content-type")?.startsWith("image/");
      const bytes = ok ? Buffer.from(await res!.arrayBuffer()) : null;
      if (bytes && bytes.length > 12_000_000) throw Error("Photo too large.");
      photos.push(bytes);
    }
    // Some listings claim 72 photos but only have the standard set of 36: a full
    // turn on its own. Correct the listing too, or its 360° view would have gaps.
    if (
      photos.length === 72 &&
      photos.slice(0, 36).every(Boolean) &&
      !photos.slice(36).some(Boolean)
    ) {
      photos.length = frames.length = 36;
      if (p.spin)
        await run(
          "UPDATE products SET spin=? WHERE id=?",
          p.spin.replace(/\|72$/, "|36"),
          p.id,
        );
    }
    // The worker needs evenly spaced views. If photos are missing, use the
    // densest evenly spaced subset that skips them (e.g. every second photo).
    const pick = evenSubset(photos.map((b) => !!b));
    if (!pick)
      throw Error(
        `${photos.filter((b) => !b).length} of ${frames.length} 360° photos are unavailable.`,
      );
    for (const [n, i] of pick.entries())
      await sharp(photos[i]!, { limitInputPixels: 24_000_000 })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 95 })
        .toFile(dir + "/" + String(n).padStart(3, "0") + ".jpg");
    const note =
      pick.length === frames.length
        ? frames.length + " StockX turntable photos"
        : `${pick.length} of ${frames.length} StockX turntable photos (some missing)`;
    await run(
      "INSERT INTO assets(id,product,status,detail,kind,pipeline) VALUES(?,?,'Queued',?,'Spin',?)",
      id,
      p.id,
      note + " · waiting for worker",
      PIPELINE,
    );
    return id;
  } catch (e) {
    await rm(dir, { recursive: true, force: true });
    throw e;
  }
}

/** Indices of the largest evenly spaced subset of a turntable (every k-th
 * frame from some start) where every frame exists, with at least 12 views. */
export function evenSubset(have: boolean[]) {
  const n = have.length;
  for (let k = 1; k <= n / 12; k++) {
    if (n % k) continue;
    for (let start = 0; start < k; start++) {
      const idx = Array.from({ length: n / k }, (_, j) => start + j * k);
      if (idx.every((i) => have[i])) return idx;
    }
  }
  return null;
}
