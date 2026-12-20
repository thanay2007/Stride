import { useState } from "react";
import dynamic from "next/dynamic";
import { form, useShop } from "./context";
import { sizes, money, type Product } from "@/lib/model";
import { Orders } from "./support";
const Viewer = dynamic(() => import("./viewer"), { ssr: false });
const reload = () => location.reload();
function Edit({ p }: { p?: Product }) {
  const { products, act, notify, busy } = useShop();
  const [photos, change] = useState(p ? [p.image, ...p.gallery] : []);
  const [uploading, setUploading] = useState(false);
  async function upload(files: File[]) {
    if (files.length + photos.length > 8)
      return notify("Choose up to eight photos per product.");
    setUploading(true);
    try {
      for (const file of files) {
        const r = await fetch("/api/photos", { method: "POST", body: file });
        const result = await r.json();
        if (!r.ok) return notify(result.error);
        change((existing) => [...new Set([...existing, result.src as string])]);
      }
    } catch {
      notify("Upload failed. Please check the files.");
    } finally {
      setUploading(false);
    }
  }
  return (
    <details>
      <summary>
        {p
          ? p.name + " · " + money(p.price) + (p.published ? "" : " · Draft")
          : "Add product"}
      </summary>
      <form
        className="stack"
        onSubmit={(e) => {
          const b = form(e);
          if (!photos.length) return notify("Add a product image.");
          act(
            "admin-product",
            {
              ...b,
              create: !p,
              previousStock: p ? sizes.map((size) => p.stock[size]) : undefined,
              image: photos[0],
              gallery: photos.slice(1),
              price: +b.price,
              original: +b.original,
              fresh: !!b.fresh,
              published: !!b.published,
              stock: sizes.map((s) => +b[s]),
            },
            reload,
          );
        }}
      >
        {(
          [
            "id",
            "name",
            "brand",
            "category",
            "color",
            "description",
            "price",
            "original",
          ] as const
        ).map((k) => (
          <label key={k}>
            {k}
            <input
              name={k}
              required={k !== "original"}
              type={k === "price" || k === "original" ? "number" : "text"}
              defaultValue={p?.[k]}
              readOnly={!!p && k === "id"}
              pattern={k === "id" ? "[a-z0-9\\-]+" : undefined}
            />
          </label>
        ))}
        <label>
          Add from library
          <select
            disabled={uploading || photos.length >= 8}
            value=""
            onChange={(e) => change([...new Set([...photos, e.target.value])])}
          >
            <option value="" disabled>
              Select a photo
            </option>
            {products.map((x) => (
              <option key={x.id} value={x.image}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Upload photos
          <input
            disabled={uploading}
            type="file"
            multiple
            accept="image/jpeg,image/webp,image/png"
            onChange={(e) => {
              upload(Array.from(e.target.files || []));
              e.target.value = "";
            }}
          />
        </label>
        <div className="photoEditor">
          {photos.map((src, i) => (
            <figure key={src}>
              <img src={src} alt={"Photo " + (i + 1)} />
              <figcaption>
                <button
                  type="button"
                  disabled={uploading || !i}
                  onClick={() =>
                    change([src, ...photos.filter((s) => s !== src)])
                  }
                >
                  {i ? "Make cover" : "Cover"}
                </button>
                <button
                  disabled={uploading}
                  type="button"
                  onClick={() => change(photos.filter((s) => s !== src))}
                >
                  Remove
                </button>
              </figcaption>
            </figure>
          ))}
        </div>
        <div className="sizes">
          {sizes.map((s) => (
            <label key={s}>
              UK {s}
              <input
                name={String(s)}
                type="number"
                min={0}
                required
                defaultValue={p?.stock[s] || 0}
              />
            </label>
          ))}
        </div>
        <label>
          <input type="checkbox" name="fresh" defaultChecked={!!p?.fresh} /> New
          release
        </label>
        <label>
          <input
            type="checkbox"
            name="published"
            defaultChecked={!!p?.published}
          />{" "}
          Published
        </label>
        <button className="btn" disabled={uploading || busy}>
          {uploading ? "Uploading…" : "Save product"}
        </button>
      </form>
    </details>
  );
}
function Studio() {
  const { products, assets, act, notify } = useShop();
  const [busy, set] = useState(false),
    [preview, show] = useState("");
  return (
    <>
      <h3>3D assets</h3>
      <p>
        Submit one self-contained GLB or 30–80 equally spaced JPEGs in filename
        order. Use one complete, level turn around a centred shoe on a white
        background with a fixed, distant camera. Photos require the separate
        reconstruction worker. Results stay private until approval.
      </p>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          set(true);
          try {
            const r = await fetch("/api/assets", {
              method: "POST",
              body: new FormData(e.currentTarget),
            });
            if (r.ok) {
              await r.json();
              reload();
            } else notify((await r.json()).error);
          } catch {
            notify("Upload failed.");
          } finally {
            set(false);
          }
        }}
      >
        <label>
          Input mode
          <select name="mode">
            <option value="hull">Turntable silhouettes or GLB</option>
            <option value="colmap">
              COLMAP · moving camera, CUDA required
            </option>
          </select>
        </label>
        <select name="product" aria-label="Product">
          {products
            .filter((p) => p.id !== "studio")
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
        <input
          aria-label="Upload files"
          name="files"
          type="file"
          accept=".glb,.jpg,.jpeg"
          multiple
          required
        />
        <button disabled={busy} className="btn">
          Submit asset
        </button>
      </form>
      <button className="more" onClick={reload}>
        Refresh jobs
      </button>
      {assets.map((a) => (
        <details
          key={a.id}
          onToggle={(e) => {
            if (e.currentTarget.open) show(a.id);
            else if (preview === a.id) show("");
          }}
        >
          <summary>
            {a.product} · {a.kind} · {a.status}
          </summary>
          <p>{a.detail}</p>
          {a.status === "Review" && preview === a.id && (
            <>
              <div className="preview">
                <Viewer url={"/api/assets/" + a.id} />
              </div>
              <div className="actions">
                {[true, false].map((approve) => (
                  <button
                    className="btn"
                    key={String(approve)}
                    onClick={() =>
                      act("admin-asset", { id: a.id, approve }, reload)
                    }
                  >
                    {approve ? "Approve" : "Reject"}
                  </button>
                ))}
              </div>
            </>
          )}
        </details>
      ))}
    </>
  );
}
export default function Admin() {
  const { products, orders, campaigns, path, act, messages, draft, notify } =
    useShop();
  const [slides, set] = useState(draft ?? campaigns);
  const tab = path.split("/")[2];
  return (
    <main className="wrap">
      <h1>Store management</h1>
      <div className="tabs">
        {[
          "Overview",
          "Products",
          "Orders",
          "Campaigns",
          "Studio",
          "Messages",
        ].map((t) => (
          <a
            key={t}
            aria-current={
              (tab || "overview") === t.toLowerCase() ? "page" : undefined
            }
            href={"/admin/" + t.toLowerCase()}
          >
            {t}
          </a>
        ))}
      </div>
      <div className="admin">
        {tab === "products" ? (
          <>
            <Edit />
            {products.map((p) => (
              <Edit p={p} key={p.id} />
            ))}
          </>
        ) : tab === "orders" ? (
          <Orders admin list={orders} />
        ) : tab === "studio" ? (
          <Studio />
        ) : tab === "messages" ? (
          messages.map((m) => (
            <details key={m.id}>
              <summary>
                {m.email} · {m.status}
              </summary>
              <p>{m.body}</p>
              {m.status === "Open" && (
                <button
                  className="btn"
                  onClick={() => act("admin-message", { id: m.id }, reload)}
                >
                  Close request
                </button>
              )}
            </details>
          ))
        ) : tab === "campaigns" ? (
          <>
            <p>
              {draft
                ? "Editing an unpublished draft."
                : "Editing the live campaign lineup."}{" "}
              Save a draft to review changes before publishing.
            </p>
            {slides.map((s, i) => {
              const change = (v: Partial<typeof s>) =>
                set(slides.map((a, j) => (i === j ? { ...a, ...v } : a)));
              return (
                <div className="line" key={i}>
                  <div className="campaignScene">
                    <div
                      className="stage"
                      style={{ filter: "hue-rotate(" + s.hue + "deg)" }}
                    />
                    <strong>{s.title}</strong>
                    <img
                      alt=""
                      src={products.find((p) => p.id === s.id)?.image}
                    />
                  </div>
                  <div className="stack">
                    <select
                      aria-label="Campaign product"
                      value={s.id}
                      onChange={(e) => change({ id: e.target.value })}
                    >
                      {products
                        .filter((p) => p.published)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                    <input
                      aria-label="Campaign title"
                      maxLength={14}
                      value={s.title}
                      onChange={(e) => change({ title: e.target.value })}
                    />
                    <label>
                      Hue {s.hue}°
                      <input
                        type="range"
                        min={0}
                        max={360}
                        value={s.hue}
                        onChange={(e) => change({ hue: +e.target.value })}
                      />
                    </label>
                    <div className="actions">
                      <button
                        disabled={!i}
                        onClick={() => {
                          const copy = [...slides];
                          copy.splice(i, 1);
                          copy.splice(i - 1, 0, s);
                          set(copy);
                        }}
                      >
                        Move up
                      </button>
                      <button
                        disabled={slides.length === 1}
                        onClick={() => set(slides.filter((_, j) => i !== j))}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
            <div className="actions">
              <button
                disabled={slides.length >= 8}
                onClick={() => set([...slides, slides[0]])}
              >
                Add slide
              </button>
              <button
                onClick={() =>
                  act("admin-campaigns", { slides, draft: true }, () =>
                    notify("Draft saved. The storefront is unchanged."),
                  )
                }
              >
                Save draft
              </button>
              <button onClick={() => set(campaigns)}>
                Restore live slides
              </button>
              <button
                className="btn"
                onClick={() => act("admin-campaigns", { slides }, reload)}
              >
                Publish homepage
              </button>
            </div>
          </>
        ) : (
          <>
            <h2>
              {money(
                orders.reduce(
                  (n, o) => (o.payment === "Paid" ? n + o.total : n),
                  0,
                ),
              )}{" "}
              paid
            </h2>
            <p>
              {orders.length} orders ·{" "}
              {products.filter((p) => p.published).length} live products ·{" "}
              {messages.filter((m) => m.status === "Open").length} open requests
            </p>
            <h3>Recent orders</h3>
            <Orders list={orders.slice(0, 5)} admin />
          </>
        )}
      </div>
    </main>
  );
}
