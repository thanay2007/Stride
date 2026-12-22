import { storeMedia, estimate } from "@/lib/preview";
import { NextRequest, NextResponse } from "next/server";
import { identity } from "@/lib/db";

import sharp from "sharp";

export async function POST(req: NextRequest) {
  const fail = (error: string, status = 400) =>
    NextResponse.json({ error }, { status });
  if (
    !(await identity(req.cookies.get("stride")?.value || "")).user?.admin ||
    !req.headers.get("origin") ||
    new URL(req.headers.get("origin")!).host !== req.headers.get("host")
  )
    return fail("Administrator access required.", 403);
  const bytes = Number(req.headers.get("content-length"));
  if (!bytes || bytes > 12_000_000)
    return fail("Use a photo smaller than 12 MB.", 413);
  try {
    const input = sharp(Buffer.from(await req.arrayBuffer()), {
      limitInputPixels: 24000000,
      failOn: "warning",
    });
    const meta = await input.metadata();
    if (
      !["jpeg", "png", "webp"].includes(meta.format) ||
      (meta.pages || 1) > 1 ||
      Math.min(meta.width, meta.height) < 240
    )
      return fail(
        "Choose a still JPEG, PNG or WebP at least 240 pixels on each side.",
      );
    const out = await input
      .rotate()
      .resize({
        width: 2048,
        height: 2048,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 92 })
      .toBuffer();
    const id = await storeMedia(out);
    const preview = await estimate(out).catch(() => null);
    if (preview) await storeMedia(preview.bytes, "draft-" + id);
    return NextResponse.json({ src: "/api/photos/" + id, preview: !!preview });
  } catch {
    return fail(
      "Could not read this photo. Check the format and use at most 24 megapixels.",
    );
  }
}
