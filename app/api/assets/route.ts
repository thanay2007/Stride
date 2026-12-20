import { NextRequest, NextResponse } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { validateBytes } from "gltf-validator";
import sharp from "sharp";
import { catalog, identity, root, run } from "@/lib/db";

async function validateGlb(bytes: Buffer) {
  if (
    bytes.length > 25_000_000 ||
    bytes.toString("ascii", 0, 4) !== "glTF" ||
    bytes.readUInt32LE(4) !== 2 ||
    bytes.readUInt32LE(12) > 2_000_000
  )
    throw Error();
  const file = JSON.parse(
    bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
  );
  if (file.images?.some((image: { uri?: string }) => image.uri !== undefined))
    throw Error();
  if (
    !file.meshes?.length ||
    file.buffers?.length !== 1 ||
    file.buffers[0].uri !== undefined ||
    file.nodes?.length > 2000 ||
    file.images?.length > 32 ||
    file.extensionsUsed?.some((x: string) => x !== "KHR_materials_variants")
  )
    throw Error();
  for (const a of file.accessors)
    if (a.count > 1500000 || a.sparse) throw Error();
  const { issues } = await validateBytes(new Uint8Array(bytes), {
    maxIssues: 20,
  });
  if (issues.numErrors) throw Error();
  const offset = 28 + bytes.readUInt32LE(12);
  for (const image of file.images || []) {
    if (
      image.uri !== undefined ||
      !["image/jpeg", "image/png"].includes(image.mimeType)
    )
      throw Error();
    const v = file.bufferViews[image.bufferView],
      start = offset + (v.byteOffset || 0);
    const info = await sharp(bytes.subarray(start, start + v.byteLength), {
      limitInputPixels: 16777216,
    }).metadata();
    if (!["jpeg", "png"].includes(info.format)) throw Error();
  }
}
const fail = (error: string, status = 400) =>
  NextResponse.json({ error }, { status });
export async function POST(req: NextRequest) {
  if (
    !identity(req.cookies.get("stride")?.value || "").user?.admin ||
    !req.headers.get("origin") ||
    new URL(req.headers.get("origin")!).host !== req.headers.get("host")
  )
    return fail("Administrator access required.", 403);
  const length = Number(req.headers.get("content-length"));
  if (!length || length > 125_000_000)
    return fail("Limit uploads to 125 MB.", 413);
  const data = await req.formData();
  const files = data
    .getAll("files")
    .filter((f): f is File => typeof f !== "string")
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const product = data.get("product");
  if (
    typeof product !== "string" ||
    product === "studio" ||
    !catalog(true).some((p) => p.id === product)
  )
    return fail("Choose a catalogue product.");
  const manual = files.length === 1;
  if (!manual && (files.length < 30 || files.length > 80))
    return fail("Select one GLB or 30–80 JPEG files.");
  const id = randomUUID(),
    dir = root + "/" + id;
  await mkdir(dir);
  try {
    const seen = new Set();
    for (const [i, f] of files.entries()) {
      const bytes = Buffer.from(await f.arrayBuffer());
      if (manual) {
        await validateGlb(bytes);
        await writeFile(dir + "/model.glb", bytes);
      } else {
        const digest = createHash("sha256").update(bytes).digest("hex");
        if (seen.has(digest)) throw Error();
        seen.add(digest);
        const m = await sharp(bytes, { limitInputPixels: 24000000 }).metadata();
        if (m.format !== "jpeg" || Math.min(m.width, m.height) < 480)
          throw Error();
        await writeFile(dir + "/" + String(i).padStart(3, "0") + ".jpg", bytes);
      }
    }
    const kind = manual
      ? "GLB"
      : data.get("mode") === "colmap"
        ? "COLMAP"
        : "Turntable";
    run(
      "INSERT INTO assets(id,product,status,detail,kind) VALUES(?,?,?,?,?)",
      id,
      product,
      manual ? "Review" : "Queued",
      manual
        ? "Check geometry, materials and orientation before publishing."
        : files.length + " images · waiting for worker",
      kind,
    );
    return NextResponse.json({ id });
  } catch {
    await rm(dir, { recursive: true, force: true });
    return fail(
      manual
        ? "Invalid GLB. Use embedded PNG or JPEG textures, uncompressed geometry and a file under 25 MB."
        : "Use distinct JPEG files with the shorter edge at least 480px and at most 24 MP.",
    );
  }
}
