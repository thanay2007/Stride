import { NextRequest } from "next/server";
import { identity, root, one } from "@/lib/db";
import { readFile } from "node:fs/promises";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^[a-f0-9]{64}$/.test(id)) return new Response(null, { status: 404 });
  const src = "/api/photos/" + id;
  const published = one(
    "SELECT 1 FROM products p WHERE published=1 AND (image=? OR EXISTS (SELECT 1 FROM product_photos g WHERE g.product=p.id AND g.src=?))",
    src,
    src,
  );
  if (!published) {
    const { user, owner } = identity(req.cookies.get("stride")?.value || "");
    if (
      !user?.admin &&
      (!owner ||
        !one(
          "SELECT 1 FROM orders,json_each(items) line WHERE owner=? AND json_extract(line.value,'$.image')=?",
          owner,
          src,
        ))
    )
      return new Response(null, { status: 404 });
  }
  try {
    const bytes = await readFile(root + "/photos/" + id + ".webp");
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": published
          ? "public, max-age=300"
          : "private, no-store",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
