import { loadMedia } from "@/lib/preview";
import { NextRequest } from "next/server";
import { readFile } from "node:fs/promises";
import { identity, one, root } from "@/lib/db";
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (
    /^draft-[a-f0-9]{64}$/.test(id) &&
    (await identity(req.cookies.get("stride")?.value || "")).user?.admin
  ) {
    const bytes = await loadMedia(id);
    if (bytes)
      return new Response(new Uint8Array(bytes), {
        headers: {
          "Content-Type": "model/gltf-binary",
          "Cache-Control": "private, no-store",
        },
      });
  }
  if (!/^[a-f0-9-]{36}$/.test(id)) return new Response(null, { status: 404 });
  const asset = await one<{ status: string }>(
    "SELECT status FROM assets WHERE id=?",
    id,
  );
  if (
    !asset ||
    !(
      asset.status === "Approved" ||
      (asset.status === "Review" &&
        (await identity(req.cookies.get("stride")?.value || "")).user?.admin)
    )
  )
    return new Response(null, { status: 404 });
  return new Response(
    new Uint8Array(
      (await loadMedia(id)) ?? (await readFile(root + "/" + id + "/model.glb")),
    ),
    {
      headers: {
        "Content-Type": "model/gltf-binary",
        "Cache-Control": "private, no-store",
      },
    },
  );
}
