import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { atomic, one, run } from "./db";
import { sizes, spinFrames } from "./model";
import { estimate, storeMedia } from "./preview";
import { queueSpinReconstruction } from "./spin3d";

const image = z
  .string()
  .url()
  .refine((s) => {
    const u = new URL(s);
    return (
      u.origin === "https://images.stockx.com" &&
      !u.username &&
      !u.password &&
      /^\/(images|360)\//.test(u.pathname)
    );
  });
const listing = z.object({
  title: z.string(),
  brand: z.string(),
  id: z.string().uuid(),
  image_url: image,
  sku: z.string().min(1),
  product_type: z.literal("sneakers"),
});
const detail = listing.extend({
  slug: z.string(),
  description: z.string().nullish(),
  secondary_title: z.string().nullish(),
  gender: z.string().nullish(),
  categories: z.array(z.string()).nullish(),
  traits: z
    .array(z.object({ name: z.string(), value: z.coerce.string() }))
    .nullish(),
  image_360: z.array(z.string()).nullish(),
  gallery: z.array(z.unknown()).nullish(),
});
export class PacketError extends Error {}
async function packet(endpoint: string, params: Record<string, string>) {
  const key = process.env.PCKT_API_KEY;
  if (!key)
    throw new PacketError("Set PCKT_API_KEY on the server to search Packet.");
  const res = await fetch(
    "https://api.pckt.sh/v1/catalog/stockx/" +
      endpoint +
      "?" +
      new URLSearchParams(params),
    {
      headers: { Authorization: "Bearer " + key },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  ).catch(() => null);
  if (!res?.ok)
    throw new PacketError(
      res?.status === 429
        ? "Packet rate limit reached. Wait a minute before searching again."
        : res?.status === 426
          ? "Packet credits exhausted."
          : res?.status === 401
            ? "Check the Packet key."
            : "Packet could not load this request. Try again later.",
    );
  return res.json();
}
export const stockx = {
  async searchProducts(query: string) {
    const rows = await packet("search", { query });
    return z
      .array(z.unknown())
      .parse(rows)
      .flatMap((row) => {
        const p = listing.safeParse(row);
        return p.success ? [p.data] : [];
      });
  },
  async getProduct(id: string) {
    return normalize(await packet("product", { id }));
  },
};
export function normalize(raw: unknown) {
  const p = detail.parse(raw);
  const trait = (name: string) => p.traits?.find((t) => t.name === name)?.value;
  const color = trait("Colorway") || p.secondary_title || "";
  const description = (p.description || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  const gallery = p.image_360?.length
    ? [4, 9, 18, 27, 32].map((i) => p.image_360?.[i])
    : p.gallery || [];
  const category = p.categories?.find((x) => x !== "sneakers") || "sneakers";
  const turntable = (p.image_360 || []).filter(
    (x) => image.safeParse(x).success,
  );
  const frame =
    /^(https:\/\/images\.stockx\.com\/360\/[^?#]+\/img)\d{2}\.jpg/.exec(
      turntable[0] || "",
    );
  return {
    external: p.id,
    sku: p.sku.trim(),
    id: p.slug
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "")
      .slice(0, 98),
    name: p.title,
    brand: p.brand === "adidas" ? "Adidas" : p.brand,
    color,
    category: category[0].toUpperCase() + category.slice(1),
    description,
    released: trait("Release Date") || null,
    retail: Number(trait("Retail Price")) || 0,
    fit: p.gender || "unisex",
    image: p.image_url,
    gallery: gallery
      .filter((x) => image.safeParse(x).success)
      .slice(0, 6) as string[],
    spin:
      frame && turntable.length >= 8
        ? frame[1] + "{n}.jpg|" + Math.min(turntable.length, 72)
        : null,
  };
}
export type External = ReturnType<typeof normalize>;
async function getPhoto(src: string) {
  const url = new URL(image.parse(src));
  url.search = "?w=1400&fm=webp&q=94";
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(16000),
  });
  if (
    !response.ok ||
    !response.body ||
    !response.headers.get("content-type")?.startsWith("image/")
  )
    throw new PacketError("Product photo unavailable.");
  const stream = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await stream.read();
    if (done) break;
    if ((length += value.length) > 10000000) {
      await stream.cancel();
      throw new PacketError("Photo exceeds 10 MB.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
export async function importProduct(
  p: External,
  price: number,
  live = false,
  photoIndex = 0,
  options: { category?: string; stock?: boolean; build3d?: boolean } = {},
) {
  if (
    !p.id ||
    !p.sku ||
    !Number.isSafeInteger(price) ||
    price < 1 ||
    price > 1000000
  )
    throw new PacketError("Choose a valid product and INR price.");
  const duplicate = () =>
    one(
      "SELECT id FROM products WHERE external_id=? OR lower(sku)=lower(?) OR id=?",
      p.external,
      p.sku,
      p.id,
    );
  if (await duplicate())
    throw new PacketError("Already imported. Edit this SKU under Products.");
  const src = [p.image, ...p.gallery][photoIndex];
  const input = await getPhoto(src);
  const mesh =
    photoIndex === 0 ? await estimate(input).catch(() => null) : null;
  const cover =
    mesh?.cover ||
    (await sharp(input, { limitInputPixels: 24000000 })
      .resize(1400, 1400, { fit: "inside" })
      .webp()
      .toBuffer());
  const photo = "/api/photos/" + (await storeMedia(cover));
  const asset = randomUUID();
  const gallery = [p.image, ...p.gallery]
    .filter((url) => url !== src)
    .slice(0, 6);
  const publish = live && !!p.description && !!p.color;
  await atomic(async () => {
    if (await duplicate())
      throw new PacketError("SKU already in the catalogue.");
    await run(
      "INSERT INTO products(id,name,brand,price,original,category,color,description,image,fresh,published,sku,external_id,synced,released,fit,spin) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      p.id,
      p.name,
      p.brand,
      price,
      0,
      options.category && p.category === "Lifestyle"
        ? options.category
        : p.category,
      p.color,
      p.description,
      photo,
      Number(
        !!p.released &&
          Date.parse(p.released) > Date.now() - 180 * 86400000 &&
          Date.parse(p.released) <= Date.now(),
      ),
      +publish,
      p.sku,
      p.external,
      new Date().toISOString(),
      p.released,
      p.fit,
      p.spin,
    );
    // Optional illustrative stock for bulk demo imports. Never copied from StockX.
    await run(
      "INSERT INTO inventory VALUES " + sizes.map(() => "(?,?,?)").join(","),
      ...sizes.flatMap((s) => [
        p.id,
        s,
        options.stock && s >= 5 && s <= 11
          ? 2 + Math.floor(Math.random() * 9)
          : 0,
      ]),
    );
    if (gallery.length)
      await run(
        "INSERT INTO product_photos VALUES " +
          gallery.map(() => "(?,?,?)").join(","),
        ...gallery.flatMap((url, i) => [p.id, i, url]),
      );
    if (mesh) {
      await storeMedia(mesh.bytes, asset);
      await run(
        "INSERT INTO assets(id,product,status,kind,detail) VALUES(?,?,'Review','Estimate',?)",
        asset,
        p.id,
        "Single photo · depth estimated, reverse side mirrored. Check outline and placement.",
      );
    }
  });
  // Every new pair with a StockX turntable gets a full 3D build queued for the
  // worker straight away. A failed photo download never blocks the import.
  let spin: string | null = null;
  if (
    options.build3d !== false &&
    spinFrames({ spin: p.spin, gallery }).length >= 12
  )
    spin = await queueSpinReconstruction({
      id: p.id,
      spin: p.spin,
      gallery,
    }).catch(() => null);
  return {
    id: p.id,
    spin,
    asset: mesh ? asset : null,
    published: publish,
    region: mesh?.region,
  };
}
