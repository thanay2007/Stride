import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { root, run } from "./db";
import { PIPELINE, spinFrames, type Product } from "./model";

/**
 * Queue a full 3D reconstruction from a product's StockX turntable photos.
 * The Python worker (pipeline v2, services/reconstruction/spin.py) calibrates the
 * camera, carves the shape from every silhouette and bakes a texture from the
 * photos that see each point (kind "Spin").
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
    for (const [i, src] of frames.entries()) {
      const url = new URL(src);
      if (
        url.origin !== "https://images.stockx.com" ||
        !url.pathname.startsWith("/360/")
      )
        throw Error("Unexpected photo host.");
      const res = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok || !res.headers.get("content-type")?.startsWith("image/"))
        throw Error(`Photo ${i + 1} of ${frames.length} is unavailable.`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > 12_000_000) throw Error("Photo too large.");
      await sharp(bytes, { limitInputPixels: 24_000_000 })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 95 })
        .toFile(dir + "/" + String(i).padStart(3, "0") + ".jpg");
    }
    await run(
      "INSERT INTO assets(id,product,status,detail,kind,pipeline) VALUES(?,?,'Queued',?,'Spin',?)",
      id,
      p.id,
      frames.length + " StockX turntable photos · waiting for worker",
      PIPELINE,
    );
    return id;
  } catch (e) {
    await rm(dir, { recursive: true, force: true });
    throw e;
  }
}
