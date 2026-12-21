import { NextRequest } from "next/server";
import { loadMedia } from "@/lib/preview";
import { orderLines, itemField, identity, root, one } from "@/lib/db";
import { readFile } from "node:fs/promises";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^[a-f0-9]{64}$/.test(id)) return new Response(null, { status: 404 });
  const src = "/api/photos/" + id;
  const published = await one(
    "SELECT 1 FROM products p WHERE published=1 AND (image=? OR EXISTS (SELECT 1 FROM product_photos g WHERE g.product=p.id AND g.src=?))",
    src,
    src,
  );
  if (!published) {
    const { user, owner } = await identity(
      req.cookies.get("stride")?.value || "",
    );
    if (
      !user?.admin &&
      (!owner ||
        !(await one(
          `SELECT 1 FROM orders,${orderLines} item WHERE owner=? AND ${itemField("image")}=?`,
          owner,
          src,
        )))
    )
      return new Response(null, { status: 404 });
  }
  try {
    const bytes =
      (await loadMedia(id)) ??
      (await readFile(root + "/photos/" + id + ".webp"));
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": published
          ? "public, max-age=86400"
          : "private, no-store",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
