import { Import, Stickers, Sales, Merch } from "./operations";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
  Search,
  ShoppingBag,
  Sticker,
  X,
} from "lucide-react";
import { form, useShop } from "./context";
import {
  sizes,
  money,
  spinFrames,
  buildState,
  heroTitle,
  needsSpinBuild,
  slideTitle,
  type BuildState,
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
const stateLabel: Record<BuildState, [string, string]> = {
  ready: ["Live", "3D ready"],
  building: ["Building", "Building"],
  queued: ["Queued", "In queue"],
  failed: ["Failed", "Failed"],
  review: ["Review", "Check upload"],
  none: ["None", "Not built"],
  nophotos: ["None", "No 360° photos"],
};
function Studio() {
  const { products, assets, act, notify, query } = useShop();
  const [busy, setBusy] = useState(""),
    [uploading, setUploading] = useState(false),
    [q, search] = useState(""),
    [show, setShow] = useState<"all" | "ready" | "working" | "todo">("all"),
    [open, setOpen] = useState(
      assets.find((a) => a.id === query.review)?.product || "",
    );
  const items = products
    .filter((p) => p.id !== "studio")
    .map((p) => ({ p, ...buildState(p, assets) }));
  const working = ["building", "queued"];
  const groups = {
    all: items,
    ready: items.filter((x) => x.state === "ready"),
    working: items.filter((x) => working.includes(x.state)),
    todo: items.filter(
      (x) => x.state !== "ready" && !working.includes(x.state),
    ),
  };
  const todo = items.filter((x) => needsSpinBuild(x.p, assets));
  const list = groups[show].filter(({ p }) =>
    [p.name, p.brand, p.sku].join(" ").toLowerCase().includes(q.toLowerCase()),
  );
  const current = items.find((x) => x.p.id === open);
  // Keep statuses current while the worker is busy.
  useEffect(() => {
    if (!groups.working.length) return;
    const t = setTimeout(() => {
      if (!busy && !uploading && !open && !q) reload();
    }, 12000);
    return () => clearTimeout(t);
  }, [groups.working.length, busy, uploading, open, q]);
  async function queue(id: string) {
    const body = new FormData();
    body.set("mode", "stockx");
    body.set("product", id);
    const r = await fetch("/api/assets", { method: "POST", body });
    if (!r.ok) throw Error((await r.json()).error);
  }
  async function build(ids: string[]) {
    for (const [i, id] of ids.entries()) {
      setBusy(
        ids.length > 1 ? `Queueing ${i + 1} of ${ids.length}…` : "Queueing…",
      );
      try {
        await queue(id);
      } catch (e) {
        notify(
          (products.find((p) => p.id === id)?.name || id) +
            ": " +
            (e as Error).message,
        );
      }
    }
    setBusy("");
    setOpen("");
    reload();
  }
  return (
    <>
      <PageHead
        title="3D Studio"
        note="Every pair in your catalogue as a real 3D model. Finished models go live on their product page by themselves."
        actions={
          todo.length > 0 && (
            <button
              className="btn"
              disabled={!!busy}
              onClick={() => build(todo.map((x) => x.p.id))}
            >
              {busy || `Build ${todo.length} missing`}
            </button>
          )
        }
      />
      <Card className="studioCard">
        <div className="studioProgress">
          <div>
            <b>{groups.ready.length}</b>
            <span>of {items.length} pairs ready in 3D</span>
          </div>
          <div className="meter" aria-hidden="true">
            <i
              style={{
                width:
                  (100 * groups.ready.length) / Math.max(1, items.length) + "%",
              }}
            />
          </div>
          {groups.working.length > 0 && (
            <small>
              {groups.working.length} building now, about 4 minutes each. Keep
              the STRIDE window open and the laptop plugged in.
            </small>
          )}
        </div>
        <div className="toolbar">
          <label className="search">
            <Search size={17} aria-hidden="true" />
            <input
              aria-label="Find a pair"
              placeholder="Find a pair or brand"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div className="segmented" role="group" aria-label="Show pairs">
            {(
              [
                ["all", "All"],
                ["ready", "Ready"],
                ["working", "Building"],
                ["todo", "To do"],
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
        <div className="modelGrid">
          {list.map(({ p, state }) => (
            <button
              key={p.id}
              className={"modelTile " + state}
              onClick={() => setOpen(p.id)}
            >
              <img src={p.image} alt="" loading="lazy" />
              <b>{p.name}</b>
              <Badge
                status={stateLabel[state][0]}
                label={stateLabel[state][1]}
              />
            </button>
          ))}
        </div>
        {!list.length && <p className="empty">Nothing here.</p>}
      </Card>

      {current && (
        <ModelDialog title={current.p.name} close={() => setOpen("")}>
          <div className="preview">
            {current.state === "review" && current.job ? (
              <Viewer
                url={"/api/assets/" + current.job.id}
                photo={current.job.kind !== "GLB"}
              />
            ) : current.p.model ? (
              <Viewer
                url={current.p.model}
                photo={current.p.kind === "Spin"}
                fallback={current.p.image}
              />
            ) : (
              <img src={current.p.image} alt="" />
            )}
          </div>
          <div className="dialogFoot">
            <p className="muted">
              {
                {
                  ready: "This model is live on the product page.",
                  building: current.job?.detail || "Building now.",
                  queued: "Waiting for its turn in the STRIDE window.",
                  failed: "Last build failed: " + (current.job?.detail || ""),
                  review: "Your upload is private until you approve it.",
                  none: current.p.model
                    ? "This is an older version. Build it again for the full-quality model."
                    : "No 3D model yet.",
                  nophotos:
                    "StockX has no 360° photos of this pair, so it can't be built automatically. Upload a .glb or your own turntable photos below.",
                }[current.state]
              }
            </p>
            <div className="cardActions">
              {current.state === "review" && current.job && (
                <>
                  <button
                    className="ghost"
                    onClick={() =>
                      act(
                        "admin-asset",
                        { id: current.job!.id, approve: false },
                        reload,
                      )
                    }
                  >
                    Reject
                  </button>
                  <button
                    className="btn"
                    onClick={() =>
                      act(
                        "admin-asset",
                        { id: current.job!.id, approve: true },
                        reload,
                      )
                    }
                  >
                    Approve
                  </button>
                </>
              )}
              {current.state === "queued" && current.job && (
                <button
                  className="ghost"
                  onClick={() =>
                    act(
                      "admin-job",
                      { id: current.job!.id, retry: false },
                      reload,
                    )
                  }
                >
                  Remove from queue
                </button>
              )}
              {!!current.p.published && (
                <a className="ghost" href={"/products/" + current.p.id}>
                  View product <ExternalLink size={14} />
                </a>
              )}
              {["ready", "none", "failed"].includes(current.state) &&
                spinFrames(current.p).length >= 12 && (
                  <button
                    className={current.state === "ready" ? "ghost" : "btn"}
                    disabled={!!busy}
                    onClick={() => build([current.p.id])}
                  >
                    {busy || (current.p.model ? "Build again" : "Build 3D")}
                  </button>
                )}
            </div>
          </div>
        </ModelDialog>
      )}

      <details className="card uploadFold">
        <summary>Use your own photos or model</summary>
        <p className="muted">
          For pairs without StockX 360° photos. Upload a .glb, or 4–80 photos
          taken around the shoe on a turntable against a plain white background.
          One side photo gives a rough estimate.
        </p>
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
              {items.map(({ p }) => (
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
          <input type="hidden" name="mode" value="hull" />
          <button disabled={uploading} className="btn">
            {uploading ? "Uploading…" : "Upload"}
          </button>
        </form>
      </details>
    </>
  );
}
function ModelDialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modelDialog"
      aria-label={title}
      onClose={close}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
    >
      <div className="dialogHead">
        <h3>{title}</h3>
        <button aria-label="Close" onClick={() => ref.current?.close()}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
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
      products.filter((p) => buildState(p, assets).state === "review").length,
      "uploaded 3D models to check",
      "/admin/studio",
    ],
    [
      products.filter((p) => needsSpinBuild(p, assets)).length,
      "pairs without a finished 3D model",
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
  const nameOf = (id: string) => products.find((p) => p.id === id)?.name;
  // Titles follow the product unless someone typed their own.
  const load = (list: typeof campaigns) =>
    list
      .filter((s) => live.some((p) => p.id === s.id))
      .map((s) => ({ ...s, title: slideTitle(s, nameOf(s.id)) }));
  const [slides, set] = useState(load(draft ?? campaigns));
  // A title cleared by hand goes back to the product name.
  const tidy = (list: typeof slides) =>
    list.map((s) =>
      s.title.trim()
        ? s
        : { ...s, title: heroTitle(nameOf(s.id) || ""), custom: false },
    );
  const [menu, setMenu] = useState(false);
  const tab = path.split("/")[2] || "overview";
  const counts: Record<string, number> = {
    studio: products.filter(
      (p) => p.id !== "studio" && buildState(p, assets).state === "review",
    ).length,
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
              onClick={() => {
                const next =
                  live.find((p) => !slides.some((s) => s.id === p.id)) ??
                  live[0];
                set([
                  ...slides,
                  { id: next.id, title: heroTitle(next.name), hue: 0 },
                ]);
              }}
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
                        onChange={(e) =>
                          change({
                            id: e.target.value,
                            title: heroTitle(nameOf(e.target.value) || ""),
                            custom: false,
                          })
                        }
                      >
                        {live.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span className="labelRow">
                        Big title
                        {s.custom ? (
                          <button
                            type="button"
                            className="textLink"
                            onClick={() =>
                              change({
                                title: heroTitle(nameOf(s.id) || ""),
                                custom: false,
                              })
                            }
                          >
                            Use product name
                          </button>
                        ) : (
                          <small>From the product name</small>
                        )}
                      </span>
                      <input
                        aria-label="Campaign title"
                        maxLength={14}
                        required
                        value={s.title}
                        onChange={(e) =>
                          change({ title: e.target.value, custom: true })
                        }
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
              set(load(campaigns));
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
              act(
                "admin-campaigns",
                { slides: tidy(slides), home, draft: true },
                reload,
              )
            }
          >
            Save draft
          </button>
          <button
            className="btn"
            onClick={() =>
              act("admin-campaigns", { slides: tidy(slides), home }, reload)
            }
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
