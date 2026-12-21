import sharp from "sharp";
import { Document, NodeIO } from "@gltf-transform/core";
import { createHash } from "node:crypto";
import { run, one } from "./db";
import type { Region } from "./model";

export async function storeMedia(
  bytes: Buffer,
  id = createHash("sha256").update(bytes).digest("hex"),
) {
  await run(
    "INSERT INTO media VALUES(?,?) ON CONFLICT(id) DO NOTHING",
    id,
    bytes,
  );
  return id;
}
export async function loadMedia(id: string) {
  const result = await one<{ bytes: Buffer }>(
    "SELECT bytes FROM media WHERE id=?",
    id,
  );
  return result ? Buffer.from(result.bytes) : null;
}

// Extract only edge-connected backdrop pixels. Interior white leather is retained.
export async function profile(input: Buffer) {
  const {
    data,
    info: { width: w, height: h },
  } = await sharp(input, { limitInputPixels: 24000000 })
    .rotate()
    .resize(1400, 1400, { fit: "inside", withoutEnlargement: true })
    .ensureAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const alpha = data[3];
  const visited = new Uint8Array(w * h),
    queue = new Uint32Array(w * h);
  let head = 0,
    tail = 0;
  function visit(i: number) {
    if (visited[i]) return;
    visited[i] = 1;
    const j = i * 4;
    const delta = Math.max(
      ...[0, 1, 2].map((k) => Math.abs(data[j + k] - data[k])),
    );
    if (data[j + 3] > 32 && (alpha < 32 || delta > 18)) return;
    data[j + 3] = 0;
    queue[tail++] = i;
  }
  for (let x = 0; x < w; x++) {
    visit(x);
    visit(w * (h - 1) + x);
  }
  for (let y = 0; y < h; y++) {
    visit(y * w);
    visit(y * w + w - 1);
  }
  while (head < tail) {
    const i = queue[head++];
    if (i >= w) visit(i - w);
    if (i < w * (h - 1)) visit(i + w);
    if (i % w) visit(i - 1);
    if (i % w < w - 1) visit(i + 1);
  }
  const columns = Array.from({ length: w }, (_, x) => {
    let a = h,
      b = -1;
    for (let y = 0; y < h; y++)
      if (data[(y * w + x) * 4 + 3] > 96) {
        a = Math.min(a, y);
        b = y;
      }
    return [a, b];
  });
  const valid = columns
    .map(([a, b], x) => (b - a > h * 0.015 ? x : -1))
    .filter((x) => x >= 0);
  const left = valid[0],
    right = valid.at(-1)!,
    width = right - left + 1;
  const slice = columns.slice(left, right + 1);
  const top = Math.min(...slice.map((c) => c[0])),
    bottom = Math.max(...slice.map((c) => c[1])),
    height = bottom - top + 1;
  if (
    !valid.length ||
    width < 100 ||
    valid.length < width * 0.97 ||
    height / width < 0.19 ||
    height / width > 0.92 ||
    tail < w * h * 0.13
  )
    throw Error(
      "Use a full, side-on shoe against a plain contrasting backdrop with clear margins.",
    );
  const raw = { width: w, height: h, channels: 4 as const };
  const cover = await sharp(data, { raw })
    .extract({ left, top, width, height })
    .webp({ quality: 94 })
    .toBuffer();
  return { cover, width, height, top, slice };
}

export async function estimate(input: Buffer) {
  const { cover, width, height, top, slice } = await profile(input);
  const doc = new Document(),
    buf = doc.createBuffer();
  const xyz: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const steps = 192,
    rings = 56;
  // Sweep a smoothly varying elliptical cross-section along the measured silhouette.
  for (let i = 0; i <= steps; i++) {
    const u = i / steps,
      x = Math.round((width - 1) * u);
    const around = slice
      .slice(Math.max(0, x - 4), x + 5)
      .filter(([a, b]) => b > a);
    if (!around.length) throw Error("The shoe outline is interrupted.");
    const mid = (k: number) =>
      around.map((p) => p[k]).sort((a, b) => a - b)[
        Math.floor(around.length / 2)
      ] - top;
    const a = mid(0),
      b = mid(1);
    const depth =
      (0.29 +
        0.075 * Math.exp(-((u - 0.73) ** 2) / 0.045) -
        0.045 * Math.exp(-((u - 0.4) ** 2) / 0.02)) *
      Math.sqrt(Math.min(1, u * 10, (1 - u) * 7));
    for (let j = 0; j < rings; j++) {
      const angle = (j / rings) * Math.PI * 2;
      const curve = (n: number) => Math.sign(n) * Math.pow(Math.abs(n), 0.69);
      const y = (a + b + (b - a) * curve(Math.cos(angle))) / 2;
      xyz.push(
        u * 2 - 1,
        (height - 2 * y) / width,
        depth * curve(Math.sin(angle)),
      );
      uv.push(0.004 + 0.992 * u, (y * 0.97 + (a + b) * 0.015) / height);
      if (i < steps) {
        const k = i * rings + j,
          l = i * rings + ((j + 1) % rings);
        idx.push(k, k + rings, l, l, k + rings, l + rings);
      }
    }
  }
  const texture = doc
    .createTexture()
    .setImage(
      await sharp(cover)
        .flatten({ background: "#efefef" })
        .jpeg({ quality: 94 })
        .toBuffer(),
    )
    .setMimeType("image/jpeg");
  const mat = doc
    .createMaterial()
    .setBaseColorTexture(texture)
    .setMetallicFactor(0)
    .setRoughnessFactor(0.88)
    .setDoubleSided(true);
  const attr = (type: "VEC3" | "VEC2", values: number[]) =>
    doc
      .createAccessor()
      .setType(type)
      .setArray(new Float32Array(values))
      .setBuffer(buf);
  const prim = doc
    .createPrimitive()
    .setAttribute("POSITION", attr("VEC3", xyz))
    .setAttribute("TEXCOORD_0", attr("VEC2", uv))
    .setIndices(
      doc
        .createAccessor()
        .setType("SCALAR")
        .setArray(new Uint16Array(idx))
        .setBuffer(buf),
    )
    .setMaterial(mat);
  doc
    .createScene()
    .addChild(
      doc
        .createNode("Profile")
        .setMesh(doc.createMesh("Profile").addPrimitive(prim)),
    );
  const region: Region = {
    mesh: "Profile",
    point: [-0.68, xyz[31 * rings * 3 + 1 + 14 * 3], 0.29],
    normal: [0, 0, 1],
    width: 0.36,
  };
  return {
    bytes: Buffer.from(await new NodeIO().writeBinary(doc)),
    cover,
    region,
  };
}
