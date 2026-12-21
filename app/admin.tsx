import { Import, Stickers, Sales, Merch } from "./operations";
import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import {
  Box,
  CreditCard,
  Download,
  ExternalLink,
  History,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Mail,
  Menu,
  Package,
  Percent,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Sticker,
  TriangleAlert,
  X,
} from "lucide-react";
import { form, useShop } from "./context";
import {
  sizes,
  money,
  spinFrames,
  needsSpinBuild,
  type Asset,
  type Product,
} from "@/lib/model";
import { Orders } from "./support";
import { Badge, Card } from "./ui";
const Viewer = dynamic(() => import("./viewer"), { ssr: false });
const reload = () => location.reload();

function PageHead({
  title,
  note,
  actions,
}: {
  title: string;
  note?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="pageHead">
      <div>
        <h1>{title}</h1>
        {note && <p>{note}</p>}
      </div>
      {actions && <div className="cardActions">{actions}</div>}
    </div>
  );
}
const stockOf = (p: Product) =>
  Object.values(p.stock).reduce((a, b) => a + (b || 0), 0);

/* ---------- Products ---------- */
function Editor({ p, close }: { p?: Product; close: () => void }) {
  const { products, act, notify, busy } = useShop();
  const [photos, change] = useState(p ? [p.image, ...p.gallery] : []);
  const [estimate, preview] = useState("");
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
        if (result.preview) preview((last) => last || result.src);
        change((existing) => [...new Set([...existing, result.src as string])]);
      }
    } catch {
      notify("Upload failed. Please check the files.");
    } finally {
      setUploading(false);
    }
  }
  const field = (
    name: "name" | "brand" | "category" | "color" | "id",
    label: string,
    hint?: string,
  ) => (
    <label>
      {label}
      {hint && <small>{hint}</small>}
      <input
        name={name}
        required
        defaultValue={p?.[name]}
        readOnly={!!p && name === "id"}
        pattern={name === "id" ? "[a-z0-9\\-]+" : undefined}
      />
    </label>
  );
  return (
    <form
      className="productForm"
      onSubmit={(e) => {
        const b = form(e);
        if (!photos.length) return notify("Add a product image.");
        act(
          "admin-product",
          {
            ...b,
            create: !p,
            generate: !!estimate && photos[0] === estimate,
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
      <div className="editorGrid">
        <div className="editorMain">
          <fieldset>
            <legend>Details</legend>
            <div className="fields two">
              {field("name", "Product name")}
              {field("brand", "Brand")}
              {field("category", "Activity", "Running, Lifestyle…")}
              {field("color", "Colourway")}
              <label>
                SKU / style code
                <input required name="sku" defaultValue={p?.sku || p?.id} />
              </label>
              <label>
                Fit
                <select name="fit" defaultValue={p?.fit || "unisex"}>
                  <option value="unisex">Unisex</option>
                  <option value="men">Men</option>
                  <option value="women">Women</option>
                </select>
              </label>
              {field(
                "id",
                "Page address",
                p ? "Fixed after creation" : "lowercase-with-dashes",
              )}
            </div>
            <label>
              Description
              <textarea
                name="description"
                required
                rows={5}
                maxLength={8000}
                defaultValue={p?.description}
              />
            </label>
            {p?.external_id && (
              <small className="muted">
                Imported from StockX via{" "}
                {p.external_id.startsWith("sneaks:") ? "Sneaks-API" : "Packet"}{" "}
                on {p.synced?.slice(0, 10)}
              </small>
            )}
          </fieldset>
          <fieldset>
            <legend>Photos</legend>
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
                      onClick={() => {
                        if (estimate === src) preview("");
                        change(photos.filter((s) => s !== src));
                      }}
                    >
                      Remove
                    </button>
                  </figcaption>
                </figure>
              ))}
            </div>
            <div className="fields two">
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
              <label>
                Or reuse a catalogue photo
                <select
                  disabled={uploading || photos.length >= 8}
                  value=""
                  onChange={(e) =>
                    change([...new Set([...photos, e.target.value])])
                  }
                >
                  <option value="" disabled>
                    Select a product…
                  </option>
                  {products.map((x) => (
                    <option key={x.id} value={x.image}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {estimate && (
              <>
                <p className="muted">
                  Rough 3D estimate from this photo. Keep it as the cover and
                  save to send the estimate to 3D Studio for review.
                </p>
                <div className="preview">
                  <Viewer
                    key={estimate}
                    url={"/api/assets/draft-" + estimate.slice(12)}
                  />
                </div>
              </>
            )}
          </fieldset>
        </div>
        <div className="editorSide">
          <fieldset>
            <legend>Visibility</legend>
            <label className="toggle">
              <input
                type="checkbox"
                name="published"
                defaultChecked={!!p?.published}
              />
              <span>
                Live on the store
                <small>Unticked products stay as drafts.</small>
              </span>
            </label>
            <label className="toggle">
              <input type="checkbox" name="fresh" defaultChecked={!!p?.fresh} />
              <span>
                New release
                <small>Shown under New Releases.</small>
              </span>
            </label>
          </fieldset>
          <fieldset>
            <legend>Pricing</legend>
            <label>
              Selling price (₹)
              <input
                name="price"
                type="number"
                required
                defaultValue={p?.price}
              />
            </label>
            <label>
              Price before sale (₹)
              <small>0 means not on sale</small>
              <input
                name="original"
                type="number"
                defaultValue={p?.original ?? 0}
              />
            </label>
          </fieldset>
          <fieldset>
            <legend>Stock by UK size</legend>
            <div className="sizeGrid">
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
          </fieldset>
        </div>
      </div>
      <div className="formBar">
        <button type="button" className="ghost" onClick={close}>
          Cancel
        </button>
        <button className="btn" disabled={uploading || busy}>
          {uploading ? "Uploading…" : p ? "Save changes" : "Create product"}
        </button>
      </div>
    </form>
  );
}
function Products() {
  const { products, query } = useShop();
  const [q, search] = useState("");
  const [show, setShow] = useState<"all" | "live" | "draft" | "out">("all");
  const [open, setOpen] = useState<string>(query.edit || "");
  const groups = {
    all: products,
    live: products.filter((p) => p.published),
    draft: products.filter((p) => !p.published),
    out: products.filter((p) => p.published && !stockOf(p)),
  };
  const list = groups[show].filter((p) =>
    [p.name, p.sku, p.brand, p.id]
      .join(" ")
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  return (
    <>
      <PageHead
        title="Products"
        note="Edit details, prices, photos and stock. Drafts are hidden from customers."
        actions={
          <>
            <a className="ghost" href="/admin/import">
              <Download size={17} /> Import
            </a>
            <button className="btn" onClick={() => setOpen("new")}>
              <Plus size={17} /> Add product
            </button>
          </>
        }
      />
      {open === "new" && (
        <Card title="New product">
          <Editor close={() => setOpen("")} />
        </Card>
      )}
      <Card>
        <div className="toolbar">
          <label className="search">
            <Search size={17} aria-hidden="true" />
            <input
              aria-label="Filter catalogue"
              placeholder="Search name, brand or SKU"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div className="segmented" role="group" aria-label="Show">
            {(
              [
                ["all", "All"],
                ["live", "Live"],
                ["draft", "Drafts"],
                ["out", "Out of stock"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                aria-pressed={show === k}
                onClick={() => setShow(k)}
              >
                {label} <b>{groups[k].length}</b>
              </button>
            ))}
          </div>
        </div>
        <div className="table">
          <div className="tr th products">
            <span />
            <span>Product</span>
            <span>Price</span>
            <span>Stock</span>
            <span>Status</span>
            <span>3D</span>
            <span />
          </div>
          {list.map((p) => (
            <div key={p.id}>
              <div className="tr products">
                <img src={p.image} alt="" loading="lazy" />
                <span className="cellMain">
                  <b>{p.name}</b>
                  <small>
                    {p.brand} · {p.category} · {p.sku || p.id}
                  </small>
                </span>
                <span>
                  {money(p.price)}
                  {p.original > p.price && <del>{money(p.original)}</del>}
                </span>
                <span className={stockOf(p) ? "" : "warnText"}>
                  {stockOf(p) ? stockOf(p) + " pairs" : "None"}
                </span>
                <span>
                  <Badge status={p.published ? "Live" : "Draft"} />
                </span>
                <span className="muted">
                  {p.model && p.kind === "Spin"
                    ? "3D model"
                    : spinFrames(p).length
                      ? "360° photos"
                      : p.model
                        ? "Estimate"
                        : "—"}
                </span>
                <span>
                  <button
                    className="ghost small"
                    onClick={() => setOpen(open === p.id ? "" : p.id)}
                  >
                    {open === p.id ? "Close" : "Edit"}
                  </button>
                </span>
              </div>
              {open === p.id && (
                <div className="rowPanel">
                  <Editor p={p} close={() => setOpen("")} />
                </div>
              )}
            </div>
          ))}
          {!list.length && <p className="empty">No products match.</p>}
        </div>
      </Card>
    </>
  );
}

/* ---------- 3D Studio ---------- */
const kinds: Record<string, string> = {
  Spin: "From 360° photos",
  Estimate: "Photo estimate",
  Turntable: "Your turntable photos",
  GLB: "Uploaded model",
  TripoSR: "TripoSR",
  Nerfacto: "Nerfacto",
  Splatfacto: "Splatfacto",
  COLMAP: "COLMAP",
};
const done = ["Review", "Failed", "Approved", "Rejected", "Cancelled"];
function Studio() {
  const { products, assets, act, notify, query } = useShop();
  const [busy, setBusy] = useState(""),
    [uploading, setUploading] = useState(false),
    [filter, setFilter] = useState<
      "review" | "working" | "failed" | "approved" | "all"
    >(assets.some((a) => a.status === "Review") ? "review" : "all"),
    [preview, show] = useState(query.review || "");
  const name = (id: string) => products.find((p) => p.id === id)?.name || id;
  const image = (id: string) => products.find((p) => p.id === id)?.image;
  const count = {
    review: assets.filter((a) => a.status === "Review"),
    working: assets.filter((a) => !done.includes(a.status)),
    failed: assets.filter((a) => a.status === "Failed"),
    approved: assets.filter((a) => a.status === "Approved"),
    all: assets,
  };
  const ready = products.filter((p) => needsSpinBuild(p, assets));
  const spinReview = count.review.filter((a) => a.kind === "Spin").length;
  // Keep the job list current while the worker is busy.
  useEffect(() => {
    if (!count.working.length) return;
    const t = setTimeout(() => {
      if (!busy && !uploading && !preview) reload();
    }, 12000);
    return () => clearTimeout(t);
  }, [count.working.length, busy, uploading, preview]);
  async function queue(id: string) {
    const body = new FormData();
    body.set("mode", "stockx");
    body.set("product", id);
    const r = await fetch("/api/assets", { method: "POST", body });
    if (!r.ok) throw Error((await r.json()).error);
  }
  return (
    <>
      <PageHead
        title="3D Studio"
        note="Turn product photos into 3D models. Nothing appears on the store until you approve it."
        actions={
          <button className="ghost" onClick={reload}>
            <RefreshCw size={16} /> Refresh
          </button>
        }
      />
      <div className="steps">
        <Card className="step">
          <span className="stepNo">1</span>
          <h3>Build</h3>
          <p>
            Make 3D models from the StockX 360° photos with pipeline v2. New
            imports are queued automatically; older models can be rebuilt here.
            The worker in the STRIDE window takes about two to four minutes per
            pair.
          </p>
          <div className="stat">
            <b>{ready.length}</b> to build or rebuild
          </div>
          <div className="cardActions">
            <button
              className="btn"
              disabled={!!busy || !ready.length}
              onClick={async () => {
                for (const [i, p] of ready.entries()) {
                  setBusy(`Queueing ${i + 1} of ${ready.length}…`);
                  try {
                    await queue(p.id);
                  } catch (e) {
                    notify(p.name + ": " + (e as Error).message);
                  }
                }
                reload();
              }}
            >
              {busy ||
                (ready.length ? `Build all ${ready.length}` : "All built")}
            </button>
            {ready.length > 0 && (
              <select
                aria-label="Build one product"
                disabled={!!busy}
                value=""
                onChange={async (e) => {
                  const id = e.target.value;
                  if (!id) return;
                  setBusy("Fetching photos…");
                  try {
                    await queue(id);
                    reload();
                  } catch (err) {
                    notify((err as Error).message);
                    setBusy("");
                  }
                }}
              >
                <option value="">Or build one…</option>
                {ready.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </Card>
        <Card className="step">
          <span className="stepNo">2</span>
          <h3>Building</h3>
          <p>Queued and in-progress jobs. This page refreshes itself.</p>
          <div className="stat">
            <b>{count.working.length}</b> in progress
          </div>
          {count.failed.length > 0 && (
            <button className="ghost small" onClick={() => setFilter("failed")}>
              <TriangleAlert size={15} /> {count.failed.length} failed
            </button>
          )}
        </Card>
        <Card className="step">
          <span className="stepNo">3</span>
          <h3>Review &amp; approve</h3>
          <p>
            Check each model, then approve it to show it on its product page.
          </p>
          <div className="stat">
            <b>{count.review.length}</b> waiting for you
          </div>
          <div className="cardActions">
            <button
              className="btn"
              disabled={!spinReview}
              onClick={() => {
                if (
                  confirm(
                    `Approve all ${spinReview} 3D models built from 360° photos? They go live on their product pages.`,
                  )
                )
                  act("admin-asset-approve-all", {}, reload);
              }}
            >
              Approve all {spinReview}
            </button>
          </div>
        </Card>
      </div>

      <Card
        title="Jobs"
        actions={
          <div className="segmented" role="group" aria-label="Show jobs">
            {(
              [
                ["review", "To review"],
                ["working", "Building"],
                ["failed", "Failed"],
                ["approved", "Approved"],
                ["all", "All"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                aria-pressed={filter === k}
                onClick={() => setFilter(k)}
              >
                {label} <b>{count[k].length}</b>
              </button>
            ))}
          </div>
        }
      >
        <div className="table">
          {count[filter].map((a: Asset) => (
            <div key={a.id}>
              <div className="tr jobs">
                <img src={image(a.product)} alt="" loading="lazy" />
                <span className="cellMain">
                  <b>{name(a.product)}</b>
                  <small>{kinds[a.kind] || a.kind}</small>
                </span>
                <span>
                  <Badge status={a.status} />
                </span>
                <span className="muted jobDetail">{a.detail}</span>
                <span className="rowActions">
                  {a.status === "Review" && (
                    <button
                      className="ghost small"
                      onClick={() => show(preview === a.id ? "" : a.id)}
                    >
                      {preview === a.id ? "Hide" : "Preview"}
                    </button>
                  )}
                  {["Failed", "Cancelled"].includes(a.status) && (
                    <button
                      className="ghost small"
                      onClick={() =>
                        act("admin-job", { id: a.id, retry: true }, reload)
                      }
                    >
                      Retry
                    </button>
                  )}
                  {a.status === "Queued" && (
                    <button
                      className="ghost small"
                      onClick={() =>
                        act("admin-job", { id: a.id, retry: false }, reload)
                      }
                    >
                      Cancel
                    </button>
                  )}
                  {a.status === "Approved" && (
                    <a className="ghost small" href={"/products/" + a.product}>
                      View <ExternalLink size={14} />
                    </a>
                  )}
                </span>
              </div>
              {a.status === "Review" && preview === a.id && (
                <div className="rowPanel">
                  <div className="preview">
                    <Viewer url={"/api/assets/" + a.id} />
                  </div>
                  <div className="formBar">
                    <button
                      className="ghost"
                      onClick={() =>
                        act("admin-asset", { id: a.id, approve: false }, reload)
                      }
                    >
                      Reject
                    </button>
                    <button
                      className="btn"
                      onClick={() =>
                        act("admin-asset", { id: a.id, approve: true }, reload)
                      }
                    >
                      Approve
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
          {!count[filter].length && <p className="empty">Nothing here.</p>}
        </div>
      </Card>

      <Card
        title="Upload your own"
        note="One side photo gives an instant rough estimate. 4–80 photos taken around the shoe on a turntable (plain white background, fixed camera) give a full build. A .glb file is used as it is."
      >
        <form
          className="fields three"
          onSubmit={async (e) => {
            e.preventDefault();
            setUploading(true);
            try {
              const r = await fetch("/api/assets", {
                method: "POST",
                body: new FormData(e.currentTarget),
              });
              if (r.ok) {
                const result = await r.json();
                location.href = "/admin/studio?review=" + result.id;
              } else notify((await r.json()).error);
            } catch {
              notify("Upload failed.");
            } finally {
              setUploading(false);
            }
          }}
        >
          <label>
            Product
            <select name="product" aria-label="Product">
              {products
                .filter((p) => p.id !== "studio")
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Files
            <input
              aria-label="Upload files"
              name="files"
              type="file"
              accept=".glb,.jpg,.jpeg,.png,.webp"
              multiple
              required
            />
          </label>
          <label>
            Method
            <select name="mode">
              <option value="hull">Standard (works on this computer)</option>
              <optgroup label="Advanced · needs an NVIDIA GPU and extra setup">
                <option value="triposr">TripoSR · AI from one photo</option>
                <option value="nerfacto">Nerfacto · 30–80 photos</option>
                <option value="splatfacto">Splatfacto · 30–80 photos</option>
                <option value="colmap">COLMAP · photogrammetry</option>
              </optgroup>
            </select>
          </label>
          <div className="formBar">
            <button disabled={uploading} className="btn">
              {uploading ? "Uploading…" : "Submit asset"}
            </button>
          </div>
        </form>
      </Card>
    </>
  );
}

/* ---------- Overview ---------- */
function Overview() {
  const { orders, products, messages, assets } = useShop();
  const paid = orders.filter((o) => o.payment === "Paid");
  const revenue = paid.reduce((v, o) => v + o.total, 0);
  const todo: [number, string, string][] = [
    [
      orders.filter((o) =>
        ["Confirmed", "Processing", "Packed"].includes(o.status),
      ).length,
      "orders to fulfil",
      "/admin/orders",
    ],
    [
      assets.filter((a) => a.status === "Review").length,
      "3D models to review",
      "/admin/studio",
    ],
    [
      assets.filter((a) => a.status === "Failed").length,
      "failed 3D jobs",
      "/admin/studio",
    ],
    [
      products.filter((p) => p.published && !stockOf(p)).length,
      "live products out of stock",
      "/admin/products",
    ],
    [
      messages.filter((m) => m.status === "Open").length,
      "open customer messages",
      "/admin/messages",
    ],
    [
      products.filter((p) => !p.published).length,
      "draft products",
      "/admin/products",
    ],
  ];
  return (
    <>
      <PageHead title="Overview" note="Today at a glance." />
      <div className="kpis">
        {(
          [
            ["Paid revenue", money(revenue)],
            ["Orders", orders.length],
            [
              "Average paid order",
              money(Math.round(revenue / Math.max(1, paid.length))),
            ],
            ["Live products", products.filter((p) => p.published).length],
          ] as const
        ).map(([label, value]) => (
          <Card key={label} className="kpi">
            <small>{label}</small>
            <b>{value}</b>
          </Card>
        ))}
      </div>
      <div className="split">
        <Card title="Needs attention">
          <div className="todo">
            {todo
              .filter(([n]) => n > 0)
              .map(([n, label, href]) => (
                <a key={label} href={href}>
                  <b>{n}</b> {label}
                </a>
              ))}
            {!todo.some(([n]) => n > 0) && <p className="empty">All clear.</p>}
          </div>
        </Card>
        <Card
          title="Recent orders"
          actions={
            <a className="ghost small" href="/admin/orders">
              All orders
            </a>
          }
        >
          <div className="orderList">
            <Orders list={orders.slice(0, 5)} admin />
          </div>
        </Card>
      </div>
    </>
  );
}

/* ---------- Shell ---------- */
const sections: [string, [string, string, typeof Box][]][] = [
  ["", [["overview", "Overview", LayoutDashboard]]],
  [
    "Catalogue",
    [
      ["products", "Products", Package],
      ["import", "Import", Download],
      ["studio", "3D Studio", Box],
      ["stickers", "Stickers", Sticker],
    ],
  ],
  [
    "Selling",
    [
      ["orders", "Orders", ShoppingBag],
      ["payments", "Payments", CreditCard],
      ["sales", "Sales & codes", Percent],
    ],
  ],
  [
    "Storefront",
    [
      ["campaigns", "Homepage", LayoutTemplate],
      ["messages", "Messages", Mail],
    ],
  ],
  ["", [["audit", "Activity log", History]]],
];
export default function Admin() {
  const { products, orders, campaigns, path, act, messages, draft, user } =
    useShop();
  const { home: published, draftHome, audit, online, assets } = useShop();
  const [home, update] = useState(draftHome ?? published);
  const live = products.filter((p) => p.published);
  const [slides, set] = useState(
    (draft ?? campaigns).filter((s) => live.some((p) => p.id === s.id)),
  );
  const [menu, setMenu] = useState(false);
  const tab = path.split("/")[2] || "overview";
  const counts: Record<string, number> = {
    studio: assets.filter((a) => a.status === "Review").length,
    orders: orders.filter((o) =>
      ["Confirmed", "Processing", "Packed"].includes(o.status),
    ).length,
    messages: messages.filter((m) => m.status === "Open").length,
  };
  let page: ReactNode;
  if (tab === "import")
    page = (
      <>
        <PageHead
          title="Import"
          note="Search StockX through Packet, pick a cover photo and set a price. Imports start as drafts with no stock."
        />
        <Card>
          <Import />
        </Card>
      </>
    );
  else if (tab === "sales")
    page = (
      <>
        <PageHead
          title="Sales & codes"
          note="Put products on sale and manage checkout promo codes."
        />
        <Sales />
      </>
    );
  else if (tab === "stickers")
    page = (
      <>
        <PageHead
          title="Stickers"
          note="Choose the stickers customers can add, and where prints sit on 3D models."
        />
        <Stickers />
      </>
    );
  else if (tab === "audit")
    page = (
      <>
        <PageHead title="Activity log" note="The latest 80 admin changes." />
        <Card>
          <div className="table">
            <div className="tr th audit">
              <span>When (UTC)</span>
              <span>Who</span>
              <span>Action</span>
              <span>Target</span>
            </div>
            {audit.map((a, i) => (
              <div className="tr audit" key={i}>
                <span className="muted">{a.created}</span>
                <span>{a.actor}</span>
                <span>
                  {a.action.replace(/^admin-/, "").replace(/-/g, " ")}
                </span>
                <span className="muted jobDetail">{a.target}</span>
              </div>
            ))}
            {!audit.length && <p className="empty">No changes recorded.</p>}
          </div>
        </Card>
      </>
    );
  else if (tab === "payments")
    page = (
      <>
        <PageHead
          title="Payments"
          note={
            <>
              Razorpay test mode:{" "}
              <Badge
                status={online ? "Active" : "Pending"}
                label={online ? "Connected" : "Keys not set"}
              />{" "}
              · Cash on delivery is on.
            </>
          }
        />
        <Card>
          <div className="table">
            <div className="tr th pay">
              <span>Order</span>
              <span>Date</span>
              <span>Payment</span>
              <span>Status</span>
              <span>Total</span>
            </div>
            {orders.map((o) => (
              <div className="tr pay" key={o.id}>
                <b>#{o.id.slice(0, 8)}</b>
                <span className="muted">{o.created.slice(0, 16)}</span>
                <span>
                  <Badge status={o.payment} />
                </span>
                <span>
                  <Badge status={o.status} />
                </span>
                <b>{money(o.total)}</b>
              </div>
            ))}
            {!orders.length && <p className="empty">No transactions yet.</p>}
          </div>
        </Card>
      </>
    );
  else if (tab === "products") page = <Products />;
  else if (tab === "orders")
    page = (
      <>
        <PageHead
          title="Orders"
          note="Open an order to move it to the next step, add tracking or download print details."
        />
        <Card>
          <div className="orderList">
            <Orders admin list={orders} />
          </div>
        </Card>
      </>
    );
  else if (tab === "studio") page = <Studio />;
  else if (tab === "messages")
    page = (
      <>
        <PageHead
          title="Messages"
          note="Requests sent from the contact form."
        />
        {messages.map((m) => (
          <Card
            key={m.id}
            title={m.email}
            actions={
              <>
                <Badge status={m.status} />
                {m.status === "Open" && (
                  <button
                    className="ghost small"
                    onClick={() => act("admin-message", { id: m.id }, reload)}
                  >
                    Mark resolved
                  </button>
                )}
                <a className="ghost small" href={"mailto:" + m.email}>
                  Reply
                </a>
              </>
            }
          >
            <p className="message">{m.body}</p>
          </Card>
        ))}
        {!messages.length && (
          <Card>
            <p className="empty">No messages yet.</p>
          </Card>
        )}
      </>
    );
  else if (tab === "campaigns")
    page = (
      <>
        <PageHead
          title="Homepage"
          note={
            <>
              {draft ? (
                <Badge status="Draft" label="Unpublished draft" />
              ) : (
                <Badge status="Live" label="Editing live version" />
              )}{" "}
              Save a draft to preview changes privately, then publish.
            </>
          }
        />
        <Merch home={home} change={update} />
        <Card
          title="Hero carousel"
          note="The big slides at the top of the homepage, in order."
          actions={
            <button
              className="ghost small"
              disabled={slides.length >= 8 || !live.length}
              onClick={() =>
                set([
                  ...slides,
                  slides[0] ?? { id: live[0].id, title: live[0].brand, hue: 0 },
                ])
              }
            >
              <Plus size={15} /> Add slide
            </button>
          }
        >
          <div className="slides">
            {slides.map((s, i) => {
              const change = (v: Partial<typeof s>) =>
                set(slides.map((a, j) => (i === j ? { ...a, ...v } : a)));
              return (
                <div className="slide" key={i}>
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
                    <span className="slideNo">{i + 1}</span>
                  </div>
                  <div className="fields">
                    <label>
                      Product
                      <select
                        aria-label="Campaign product"
                        value={s.id}
                        onChange={(e) => change({ id: e.target.value })}
                      >
                        {live.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Big title
                      <input
                        aria-label="Campaign title"
                        maxLength={14}
                        value={s.title}
                        onChange={(e) => change({ title: e.target.value })}
                      />
                    </label>
                    <label>
                      Background colour shift · {s.hue}°
                      <input
                        type="range"
                        min={0}
                        max={360}
                        value={s.hue}
                        onChange={(e) => change({ hue: +e.target.value })}
                      />
                    </label>
                  </div>
                  <div className="slideActions">
                    <button
                      className="ghost small"
                      disabled={!i}
                      onClick={() => {
                        const copy = [...slides];
                        copy.splice(i, 1);
                        copy.splice(i - 1, 0, s);
                        set(copy);
                      }}
                    >
                      Move earlier
                    </button>
                    <button
                      className="ghost small"
                      disabled={slides.length === 1}
                      onClick={() => set(slides.filter((_, j) => i !== j))}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
        <div className="stickyBar">
          <button
            className="ghost"
            onClick={() => {
              set(campaigns.filter((s) => live.some((p) => p.id === s.id)));
              update(published);
            }}
          >
            Discard changes
          </button>
          {draft && (
            <a
              className="ghost"
              href="/?preview=1"
              target="_blank"
              rel="noreferrer"
            >
              Preview draft <ExternalLink size={15} />
            </a>
          )}
          <button
            className="ghost"
            onClick={() =>
              act("admin-campaigns", { slides, home, draft: true }, reload)
            }
          >
            Save draft
          </button>
          <button
            className="btn"
            onClick={() => act("admin-campaigns", { slides, home }, reload)}
          >
            Publish homepage
          </button>
        </div>
      </>
    );
  else page = <Overview />;
  return (
    <div className={"adminApp" + (menu ? " menuOpen" : "")}>
      <aside className="sidebar">
        <a className="brand" href="/admin">
          <b>STRIDE</b> <span>Admin</span>
        </a>
        <button
          className="closeMenu"
          aria-label="Close menu"
          onClick={() => setMenu(false)}
        >
          <X />
        </button>
        <nav>
          {sections.map(([group, items], i) => (
            <div key={i}>
              {group && <small>{group}</small>}
              {items.map(([key, label, Icon]) => (
                <a
                  key={key}
                  href={"/admin/" + key}
                  aria-current={tab === key ? "page" : undefined}
                >
                  <Icon size={18} />
                  {label}
                  {!!counts[key] && <em>{counts[key]}</em>}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="sideFoot">
          <a href="/" target="_blank" rel="noreferrer">
            <ExternalLink size={17} /> View store
          </a>
          <button
            onClick={() => act("logout", {}, () => (location.href = "/"))}
          >
            <LogOut size={17} /> Log out
          </button>
          {user && <small>Signed in as {user.name || user.email}</small>}
        </div>
      </aside>
      <div className="adminMain">
        <div className="adminTop">
          <button aria-label="Menu" onClick={() => setMenu(true)}>
            <Menu />
          </button>
          <b>STRIDE Admin</b>
        </div>
        <main className="adminPage">{page}</main>
      </div>
    </div>
  );
}
