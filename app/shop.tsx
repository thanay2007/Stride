import { useState, useEffect, useMemo } from "react";
import PhotoStudio from "./photostudio";
import dynamic from "next/dynamic";
import { DeliveryFields } from "./support";
import {
  Heart,
  Minus,
  Plus,
  Trash2,
  ArrowUpRight,
  Box,
  Undo2,
  Redo2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
  ArrowLeft,
  ArrowRight,
  Images,
  Rotate3D,
  Paintbrush,
  ShoppingBag,
  Truck,
  ShieldCheck,
  Lock,
  Tag,
  Banknote,
  CreditCard,
  ChevronDown,
  Check,
} from "lucide-react";
import {
  baseDesign,
  art,
  type Offer,
  fee,
  money,
  sizes,
  unit,
  type Design,
  type Product,
  photoDesign,
  photoVersion,
  spinFrames,
} from "@/lib/model";
import { form, link, useShop } from "./context";
const Spin = dynamic(() => import("./spin"), {
  ssr: false,
  loading: () => <p>Loading 360° view…</p>,
});
const Viewer = dynamic(() => import("./viewer"), {
  ssr: false,
  loading: () => <p>Loading 3D viewer…</p>,
});
export function Wish({ p }: { p: Product }) {
  const { state, act } = useShop(),
    saved = state.wish.includes(p.id);
  return (
    <button
      className="ring wish"
      aria-label={
        (saved ? "Remove from" : "Add to") + " wishlist for " + p.name
      }
      aria-pressed={saved}
      onClick={() => act("wish", { id: p.id })}
    >
      <Heart fill={saved ? "currentColor" : "none"} />
    </button>
  );
}
function Price({ p }: { p: Product }) {
  return (
    <b>
      {money(p.price)} {p.original > p.price && <del>{money(p.original)}</del>}
    </b>
  );
}
export function Cards({ items }: { items: Product[] }) {
  return (
    <div className="grid">
      {items.map((p) => (
        <article key={p.id}>
          <a href={link(p.id)}>
            <div className="photo">
              <img
                loading="lazy"
                style={{ viewTransitionName: "shoe-" + p.id }}
                src={p.image}
                alt={p.color}
              />
              <small>
                {!Object.values(p.stock).some(Boolean)
                  ? "Sold out"
                  : p.original > p.price
                    ? Math.round((1 - p.price / p.original) * 100) + "% off"
                    : p.fresh
                      ? "New release"
                      : spinFrames(p).length
                        ? "360° view"
                        : p.model
                          ? "3D preview"
                          : ""}
              </small>
            </div>
            <span className="muted">
              {p.brand} · {p.category}
            </span>
            <h4>{p.name}</h4>
            <Price p={p} />
          </a>
          <Wish p={p} />
        </article>
      ))}
    </div>
  );
}
const filterNames: Record<string, string> = {
  q: "Search",
  brand: "Brand",
  category: "Activity",
  size: "UK",
  only: "Show",
  min: "From ₹",
  max: "Up to ₹",
};
export function Catalogue() {
  const { products, query: q, state, path } = useShop();
  const [, route, slug] = path.split("/"),
    brands = [...new Set(products.map((p) => p.brand))].sort(),
    categories = [...new Set(products.map((p) => p.category))].sort();
  const heading =
    slug ||
    q.fit ||
    (
      {
        "new-releases": "New releases",
        shop: "All footwear",
        sale: "Sale",
        wishlist: "Wishlist",
        search: "Search",
        collections: "Collections",
        brands: "Brands",
      } as Record<string, string>
    )[route];
  const terms = (q.q || "").toLowerCase().trim().split(/\s+/);
  const items = products.filter(
    (p) =>
      (!q.fit || p.fit === "unisex" || p.fit === q.fit.toLowerCase()) &&
      (!q.min || p.price >= +q.min) &&
      (!q.brand || q.brand === p.brand) &&
      (!q.category || q.category === p.category) &&
      (!q.max || p.price <= +q.max) &&
      (!q.size || p.stock[q.size] > 0) &&
      (!q.only ||
        q.only === "Custom" ||
        (q.only === "3D" && p.model) ||
        (q.only === "360" && spinFrames(p).length > 0) ||
        (q.only === "Stock" && Object.values(p.stock).some(Boolean))) &&
      (route !== "brands" || !slug || slug === p.brand) &&
      (route !== "collections" || !slug || slug === p.category) &&
      (route !== "wishlist" || state.wish.includes(p.id)) &&
      (route !== "new-releases" || p.fresh) &&
      (route !== "sale" || p.original > p.price) &&
      terms.every((t) =>
        [p.id, p.brand, p.color, p.name, p.category, p.sku]
          .join(" ")
          .toLowerCase()
          .includes(t),
      ),
  );
  items.sort((a, b) =>
    q.sort === "Low"
      ? a.price - b.price
      : q.sort === "High"
        ? b.price - a.price
        : q.sort === "Discount"
          ? b.original - b.price - (a.original - a.price)
          : q.sort === "Newest"
            ? b.fresh - a.fresh
            : 0,
  );
  const per = 12,
    pages = Math.max(1, Math.ceil(items.length / per)),
    page = Math.min(pages, Math.max(1, Number(q.page) || 1));
  const href = (changes: Record<string, string | null>) => {
    const next: Record<string, string> = { ...q };
    for (const [k, v] of Object.entries(changes))
      if (v === null) delete next[k];
      else next[k] = v;
    const s = new URLSearchParams(next).toString();
    return path + (s ? "?" + s : "");
  };
  const active = Object.keys(filterNames).filter((k) => q[k]);
  function select(name: string, label: string, list: [string, string][]) {
    return (
      <label className="field">
        <span>{label}</span>
        <select name={name} aria-label={label} defaultValue={q[name]}>
          <option value="">All</option>
          {list.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const pairs = (list: string[]) => list.map((x) => [x, x] as [string, string]);
  return (
    <main className="wrap">
      <h1>{heading}</h1>
      {q.fit && <p>Showing this fit and unisex pairs in UK sizes.</p>}
      {!slug && ["brands", "collections"].includes(route) ? (
        (route === "brands" ? brands : categories).map((b) => (
          <a
            className="category"
            key={b}
            href={path + "/" + encodeURIComponent(b)}
          >
            {b}
            <ArrowUpRight />
          </a>
        ))
      ) : (
        <>
          <form className="filters">
            {q.fit && <input name="fit" type="hidden" value={q.fit} />}
            <div className="filterTop">
              <label className="searchField">
                <Search aria-hidden="true" />
                <input
                  name="q"
                  placeholder="Search name, style or colour"
                  aria-label="Search"
                  defaultValue={q.q}
                />
              </label>
              <label className="field sortField">
                <span>Sort by</span>
                <select name="sort" aria-label="Sort by" defaultValue={q.sort}>
                  <option value="">Featured</option>
                  <option>Newest</option>
                  <option value="Low">Price: low to high</option>
                  <option value="High">Price: high to low</option>
                  <option>Discount</option>
                </select>
              </label>
            </div>
            <div className="filterGrid">
              {select("brand", "Brand", pairs(brands))}
              {select("category", "Activity", pairs(categories))}
              {select("size", "UK size", pairs(sizes.map(String)))}
              {select("only", "Show", [
                ["Stock", "In stock"],
                ["360", "360° photo view"],
                ["3D", "3D model"],
              ])}
              <fieldset className="field priceField">
                <span>Price (₹)</span>
                <div>
                  <input
                    type="number"
                    name="min"
                    min="1"
                    aria-label="Minimum price"
                    placeholder="Min"
                    defaultValue={q.min}
                  />
                  <i aria-hidden="true">–</i>
                  <input
                    type="number"
                    name="max"
                    min="1"
                    aria-label="Maximum price"
                    placeholder="Max"
                    defaultValue={q.max}
                  />
                </div>
              </fieldset>
              <div className="filterActions">
                <button className="btn">
                  <SlidersHorizontal size={18} /> Apply
                </button>
                {active.length > 0 && (
                  <a
                    className="clearAll"
                    href={path + (q.fit ? "?fit=" + q.fit : "")}
                  >
                    Clear all
                  </a>
                )}
              </div>
            </div>
          </form>
          <div className="resultBar">
            <p>
              <b>{items.length}</b> {items.length === 1 ? "pair" : "pairs"}
              {pages > 1 && (
                <span>
                  {" "}
                  · page {page} of {pages}
                </span>
              )}
            </p>
            {active.length > 0 && (
              <div className="chips">
                {active.map((k) => (
                  <a key={k} href={href({ [k]: null, page: null })}>
                    {filterNames[k]}{" "}
                    {k === "only" && q[k] === "360" ? "360°" : q[k]}
                    <X size={14} aria-label="Remove" />
                  </a>
                ))}
              </div>
            )}
          </div>
          <Cards items={items.slice((page - 1) * per, page * per)} />
          {!items.length && (
            <div className="empty">
              <p>No pairs match these filters.</p>
              <a href="/shop" className="btn">
                Explore all footwear
              </a>
            </div>
          )}
          {pages > 1 && (
            <nav className="pager" aria-label="Pages">
              <a
                className="step"
                aria-label="Previous page"
                aria-disabled={page === 1}
                href={href({ page: String(page - 1) })}
              >
                <ArrowLeft size={18} /> Previous
              </a>
              <div>
                {Array.from({ length: pages }, (_, i) => (
                  <a
                    key={i}
                    aria-current={i + 1 === page ? "page" : undefined}
                    href={href({ page: String(i + 1) })}
                  >
                    {i + 1}
                  </a>
                ))}
              </div>
              <a
                className="step"
                aria-label="Next page"
                aria-disabled={page === pages}
                href={href({ page: String(page + 1) })}
              >
                Next <ArrowRight size={18} />
              </a>
            </nav>
          )}
        </>
      )}
    </main>
  );
}
function history_(search: string) {
  window.history.replaceState(null, "", location.pathname + search);
}
export function Detail({
  p,
  custom: customStart,
}: {
  p: Product;
  custom: boolean;
}) {
  const { stickers, state, query, open, act, busy, products, notify } =
    useShop();
  const frames = useMemo(() => spinFrames(p), [p]);
  // Single-photo meshes only know one side of the shoe. They smear from above or
  // behind, so a real photo turntable replaces them wherever StockX has one.
  const estimated =
    ["Estimate", "TripoSR"].includes(p.kind || "") ||
    p.model === "/chicago.glb";
  const showModel = !!p.model && (!estimated || !frames.length);
  const [photo, setPhoto] = useState(p.image);
  const [size, select] = useState(0),
    [custom, setCustom] = useState(customStart),
    [view, setView] = useState<"photo" | "360" | "3d">("photo"),
    [zoom, enlarge] = useState(false);
  // Every product can be personalised on its photo. Pairs with an approved print
  // area can also show the same design on the 3D model.
  const mesh: Design | null =
    p.model && (p.region || p.id === "studio")
      ? {
          ...baseDesign,
          product: p.id,
          version: p.id === "studio" ? "studio-v1" : p.model,
          region: p.region || undefined,
        }
      : null;
  const initial = photoDesign(p.id);
  const saved = state.saved[Number(query.design)];
  const [history, set] = useState<Design[]>([
      saved &&
      (saved.product || "studio") === p.id &&
      (saved.version === photoVersion || saved.version === mesh?.version)
        ? saved
        : initial,
    ]),
    [i, go] = useState(0);
  const d = history[i];
  const onModel = d.version !== photoVersion;
  function customise(on: boolean) {
    setCustom(on);
    history_(on ? "?customize=1" : "");
    if (on) scrollTo({ top: 0, behavior: "smooth" });
  }
  const change = (v: Partial<Design>) => {
    set([...history.slice(0, i + 1), { ...d, ...v }]);
    go(i + 1);
  };
  function add(buy = false) {
    if (!size) return notify("Select a UK size first.");
    act(
      "add",
      { id: p.id, qty: 1, size, design: custom ? d : undefined },
      () => {
        if (buy) location.href = "/checkout";
        else open("Your bag");
      },
    );
  }
  return (
    <main className="wrap">
      <div className="detail">
        <section className={"gallery" + (custom ? " studioStage" : "")}>
          {custom ? (
            onModel && p.model ? (
              <Viewer
                url={p.model}
                design={d}
                fallback={p.image}
                estimated={estimated}
                photo={p.kind === "Spin"}
              />
            ) : (
              <PhotoStudio
                src={p.image}
                design={d}
                move={(x, y) => change({ x, y })}
              />
            )
          ) : view === "360" && frames.length ? (
            <Spin frames={frames} alt={p.name} />
          ) : view === "3d" && p.model ? (
            <Viewer
              url={p.model}
              fallback={p.image}
              estimated={estimated}
              photo={p.kind === "Spin"}
            />
          ) : (
            <button
              className={"zoom " + (zoom ? "big" : "")}
              aria-label="Toggle image zoom"
              onClick={() => enlarge(!zoom)}
            >
              <img
                style={{ viewTransitionName: "shoe-" + p.id }}
                src={photo}
                alt={p.name}
              />
            </button>
          )}
          {!custom && (frames.length > 0 || showModel) && (
            <div className="viewSwitch" role="group" aria-label="View">
              <button
                aria-pressed={view === "photo"}
                onClick={() => setView("photo")}
              >
                <Images /> Photos
              </button>
              {frames.length > 0 && (
                <button
                  aria-pressed={view === "360"}
                  onClick={() => setView("360")}
                >
                  <Rotate3D /> {p.kind === "Spin" ? "360° photos" : "3D · 360°"}
                </button>
              )}
              {showModel && (
                <button
                  aria-pressed={view === "3d"}
                  onClick={() => setView("3d")}
                >
                  <Box /> {estimated ? "3D preview" : "3D model"}
                </button>
              )}
            </div>
          )}
          {custom && mesh && (!estimated || onModel) && (
            <div className="viewSwitch" role="group" aria-label="Preview on">
              <button
                aria-pressed={!onModel}
                onClick={() =>
                  onModel &&
                  change({
                    version: photoVersion,
                    region: undefined,
                    x: d.x ?? 0.56,
                    y: d.y ?? 0.5,
                  })
                }
              >
                <Images /> On photo
              </button>
              <button
                aria-pressed={onModel}
                onClick={() =>
                  !onModel &&
                  change({ version: mesh.version, region: mesh.region })
                }
              >
                <Box /> On 3D model
              </button>
            </div>
          )}
        </section>
        <section className="product">
          <a className="muted" href="/shop">
            Shop
          </a>{" "}
          / {p.brand}
          <h1>{p.name}</h1>
          {p.gallery.length > 0 && !custom && (
            <div className="galleryStrip">
              {[p.image, ...p.gallery].map((src, i) => (
                <button
                  key={src}
                  aria-label={"Product photo " + (i + 1)}
                  aria-pressed={view === "photo" && src === photo}
                  onClick={() => {
                    setPhoto(src);
                    setView("photo");
                    enlarge(false);
                  }}
                >
                  <img src={src} alt="" />
                </button>
              ))}
            </div>
          )}
          {((!custom && view === "3d") || (custom && onModel)) &&
            (["Estimate", "TripoSR"].includes(p.kind || "") ||
              p.model === "/chicago.glb") && (
              <p>
                Estimated from the side image. The inner side, heel, laces and
                tread are illustrative.
              </p>
            )}
          <p>{p.color}</p>
          {custom ? (
            <>
              <div className="studioHead">
                <h3>{money(p.price + fee)}</h3>
                <button className="more" onClick={() => customise(false)}>
                  Done customising
                </button>
              </div>
              <p>
                Includes {money(fee)} for personalisation. Digital preview only.
              </p>
              <div className="editor">
                <label>
                  Personalised lettering
                  <input
                    value={d.text}
                    maxLength={10}
                    placeholder="Up to 10 characters"
                    onChange={(e) =>
                      change({
                        text: e.target.value.replace(/[^a-zA-Z0-9 ]/g, ""),
                      })
                    }
                  />
                </label>
                <label>
                  Typeface
                  <select
                    value={d.font}
                    onChange={(e) => change({ font: e.target.value })}
                  >
                    <option>Italic</option>
                    <option>Block</option>
                    <option>Serif</option>
                  </select>
                </label>
                {!!stickers.length && (
                  <fieldset className="stickerSet">
                    <legend>Stickers</legend>
                    <div>
                      <button
                        aria-pressed={!d.sticker}
                        onClick={() => change({ sticker: undefined })}
                      >
                        None
                      </button>
                      {stickers.map((k) => (
                        <button
                          key={k}
                          aria-pressed={d.sticker === k}
                          onClick={() => change({ sticker: k })}
                        >
                          <svg viewBox="0 0 100 100" aria-hidden="true">
                            <path
                              fill="currentColor"
                              fillRule="evenodd"
                              d={art[k]}
                            />
                          </svg>
                          {k}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}
                {(d.sticker || !onModel) && (
                  <div className="row">
                    <label>
                      {onModel ? "Sticker size" : "Print size"}
                      <input
                        type="range"
                        min=".5"
                        max="1"
                        step=".05"
                        value={d.scale}
                        onChange={(e) => change({ scale: +e.target.value })}
                      />
                    </label>
                    <label>
                      Rotation {d.angle}°
                      <input
                        type="range"
                        min="-15"
                        max="15"
                        value={d.angle}
                        onChange={(e) => change({ angle: +e.target.value })}
                      />
                    </label>
                  </div>
                )}
                <div className="row">
                  <label>
                    Fabric tint{" "}
                    <input
                      type="color"
                      value={d.tint}
                      onChange={(e) => change({ tint: e.target.value })}
                    />
                  </label>
                  <label>
                    Print{" "}
                    <input
                      type="color"
                      value={d.ink}
                      onChange={(e) => change({ ink: e.target.value })}
                    />
                  </label>
                  <label>
                    Symbol
                    <select
                      value={d.symbol}
                      onChange={(e) => change({ symbol: e.target.value })}
                    >
                      <option value="">None</option>
                      <option>★</option>
                      <option>⚡</option>
                      <option>♥</option>
                    </select>
                  </label>
                </div>
                <div className="actions">
                  <button
                    aria-label="Undo"
                    disabled={!i}
                    onClick={() => go(i - 1)}
                  >
                    <Undo2 />
                  </button>
                  <button
                    aria-label="Redo"
                    disabled={i === history.length - 1}
                    onClick={() => go(i + 1)}
                  >
                    <Redo2 />
                  </button>
                  <button aria-label="Reset" onClick={() => change(initial)}>
                    <RotateCcw />
                  </button>
                  <button
                    className="more"
                    onClick={() =>
                      act("save", d, () =>
                        notify("Saved to your account on this device."),
                      )
                    }
                  >
                    Save design
                  </button>
                </div>
              </div>
            </>
          ) : (
            <Price p={p} />
          )}
          <div className="sizeTitle">
            <b>Choose UK size</b>
            <details>
              <summary>Size guide</summary>
              <p>
                Unisex UK sizing. Approximate foot length in cm, subject to
                brand fit.
              </p>
              {sizes.map((s, i) => (
                <span key={s}>
                  {s} — {(22.9 + i * 0.85).toFixed(1)} cm ·{" "}
                </span>
              ))}
            </details>
          </div>
          <small>Demo inventory · simulated quantities</small>
          <div className="sizes">
            {sizes.map((s) => (
              <button
                disabled={!p.stock[s]}
                key={s}
                aria-pressed={size === s}
                onClick={() => select(s)}
              >
                {s}
              </button>
            ))}
          </div>
          <p>
            {size
              ? p.stock[size] + " available in UK " + size
              : Object.values(p.stock).some(Boolean)
                ? "Select a size to check stock"
                : "Currently out of stock"}
          </p>
          <div className="actions">
            <button
              disabled={busy || !Object.values(p.stock).some(Boolean)}
              className="btn"
              onClick={() => add()}
            >
              Add to bag
            </button>
            <Wish p={p} />
          </div>
          <button
            disabled={busy || !Object.values(p.stock).some(Boolean)}
            className="btn outline"
            onClick={() => add(true)}
          >
            Buy now
          </button>
          {!custom && (
            <button
              className="btn outline customise"
              onClick={() => customise(true)}
            >
              <Paintbrush size={18} /> Customise this pair
              <small>+{money(fee)}</small>
            </button>
          )}
          <p>{p.description}</p>
          <details>
            <summary>Care & details</summary>
            <p>
              Style {p.sku || p.id.toUpperCase()} · {p.category}. Dry brush
              gently and air dry away from heat.
            </p>
          </details>
          <details>
            <summary>Shipping & returns</summary>
            <p>
              Free standard shipping in the demo. No physical delivery.{" "}
              <a className="more" href="/returns">
                Return policy
              </a>
            </p>
          </details>
        </section>
      </div>
      <h2>More to explore</h2>
      <Cards
        items={products
          .filter((x) => x.id !== p.id)
          .sort(
            (a, b) =>
              Number(b.category === p.category) -
              Number(a.category === p.category),
          )
          .slice(0, 4)}
      />
    </main>
  );
}
function useTotal() {
  const { state, products } = useShop();
  return state.cart.reduce(
    (sum, l) =>
      sum + l.qty * unit(products.find((p) => p.id === l.id)?.price || 0, l),
    0,
  );
}
function designLabel(l: { design?: Design }) {
  if (!l.design) return "";
  const { text, symbol, sticker } = l.design;
  return "Custom " + text + symbol + (sticker ? " + " + sticker : "");
}
function BagLines({
  compact = false,
  readOnly = false,
}: {
  compact?: boolean;
  readOnly?: boolean;
}) {
  const { state, act, products, busy } = useShop();
  return (
    <ul className={"bagLines" + (compact ? " compact" : "")}>
      {state.cart.map((l, index) => {
        const p = products.find((x) => x.id === l.id),
          each = unit(p?.price || 0, l),
          was = p && p.original > p.price ? unit(p.original, l) : 0,
          update = (qty: number) => act("quantity", { index, qty, id: l.id });
        return (
          <li className="bagLine" key={index}>
            <a className="bagThumb" href={link(l.id)} tabIndex={-1}>
              {p && <img src={p.image} alt="" loading="lazy" />}
            </a>
            <div className="bagInfo">
              <div className="bagTop">
                <div>
                  {p && <span className="eyebrow">{p.brand}</span>}
                  <a className="bagName" href={link(l.id)}>
                    {p?.name || "Unavailable"}
                  </a>
                </div>
                <div className="bagPrice">
                  <b>{money(each * l.qty)}</b>
                  {was > each && <s>{money(was * l.qty)}</s>}
                </div>
              </div>
              <div className="chips">
                <span>UK {l.size}</span>
                {p?.color && !compact && <span>{p.color.split("/")[0]}</span>}
                {l.design && <span className="custom">{designLabel(l)}</span>}
                {readOnly && <span>Qty {l.qty}</span>}
                {l.qty > 1 && <span>{money(each)} each</span>}
              </div>
              {!readOnly && (
                <div className="bagControls">
                  <div className="stepper" role="group" aria-label="Quantity">
                    <button
                      disabled={busy || l.qty === 1}
                      aria-label="Decrease"
                      onClick={() => update(l.qty - 1)}
                    >
                      <Minus size={15} />
                    </button>
                    <output aria-live="polite">{l.qty}</output>
                    <button
                      aria-label="Increase"
                      disabled={busy}
                      onClick={() => update(l.qty + 1)}
                    >
                      <Plus size={15} />
                    </button>
                  </div>
                  <button
                    className="bagRemove"
                    aria-label="Remove"
                    disabled={busy}
                    onClick={() => update(0)}
                  >
                    <Trash2 size={15} /> <span>Remove</span>
                  </button>
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
function useSavings() {
  const { state, products } = useShop();
  return state.cart.reduce((sum, l) => {
    const p = products.find((x) => x.id === l.id);
    return p && p.original > p.price
      ? sum + (p.original - p.price) * l.qty
      : sum;
  }, 0);
}
function EmptyBag() {
  return (
    <div className="bagEmpty">
      <div className="bagEmptyIcon" aria-hidden="true">
        <ShoppingBag size={30} />
      </div>
      <h3>Your bag is empty</h3>
      <p>Find a pair you love, pick a UK size and it will wait for you here.</p>
      <a className="btn" href="/shop">
        Shop footwear <ArrowUpRight />
      </a>
    </div>
  );
}
const perks = [
  [Truck, "Free standard delivery"],
  [RotateCcw, "30-day returns"],
  [ShieldCheck, "Test payments only"],
] as const;
export function Bag({ drawer = false }: { drawer?: boolean }) {
  const { state } = useShop(),
    total = useTotal(),
    saved = useSavings(),
    count = state.cart.reduce((n, l) => n + l.qty, 0);
  if (!state.cart.length) return <EmptyBag />;
  if (drawer)
    return (
      <div className="bagDrawer">
        <p className="bagCount">
          {count} {count === 1 ? "item" : "items"}
        </p>
        <BagLines compact />
        <div className="bagFoot">
          {saved > 0 && (
            <div className="sumRow save">
              <span>You save</span>
              <span>−{money(saved)}</span>
            </div>
          )}
          <div className="sumRow total">
            <span>Subtotal</span>
            <b>{money(total)}</b>
          </div>
          <small>Delivery and promo codes are applied at checkout.</small>
          <a className="btn full" href="/checkout">
            Checkout <ArrowUpRight />
          </a>
          <a className="btn outline" href="/cart">
            View bag
          </a>
        </div>
      </div>
    );
  return (
    <div className="bagPage">
      <section aria-label="Items">
        <BagLines />
        <a className="more" href="/shop">
          <ArrowLeft size={16} /> Continue shopping
        </a>
      </section>
      <aside className="summaryCard" aria-label="Order summary">
        <h3>Order summary</h3>
        <div className="sumRow">
          <span>
            Subtotal · {count} {count === 1 ? "item" : "items"}
          </span>
          <span>{money(total)}</span>
        </div>
        {saved > 0 && (
          <div className="sumRow save">
            <span>Sale savings</span>
            <span>−{money(saved)}</span>
          </div>
        )}
        <div className="sumRow">
          <span>Delivery</span>
          <span>Free</span>
        </div>
        <div className="sumRow total">
          <span>Total</span>
          <b>{money(total)}</b>
        </div>
        <small>Tax included. Promo codes can be added at checkout.</small>
        <a className="btn full" href="/checkout">
          Checkout <ArrowUpRight />
        </a>
        <ul className="perks">
          {perks.map(([Icon, label]) => (
            <li key={label}>
              <Icon size={17} /> {label}
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
export function Checkout() {
  const { addresses, act, online, busy, state, path, orders, query } =
      useShop(),
    subtotal = useTotal();
  const [paying, set] = useState(false),
    [express, setExpress] = useState(false),
    [offer, apply] = useState<Offer | null>(null),
    [code, enter] = useState(""),
    [billing, other] = useState(false);
  const discount =
    offer && subtotal >= offer.minimum
      ? Math.floor((subtotal * offer.percent) / 100)
      : 0;
  const total = subtotal - discount + (express ? 199 : 0);
  const [destination, choose] = useState(addresses[0]?.id || "");
  const o = orders.find((o) => o.id === query.id);
  useEffect(() => {
    if (o?.status !== "Pending" || path !== "/checkout/success") return;
    const t = setTimeout(
      () => (location.href = "/checkout/payment?id=" + o.id),
      5000,
    );
    return () => clearTimeout(t);
  }, [o, path]);
  function launch({ id, options }: { id: string; options?: object }) {
    if (!options) {
      location.href = "/checkout/success?id=" + id;
      return;
    }
    set(true);
    const finish = (ok: boolean) =>
      (location.href =
        "/checkout/" + (ok ? "success" : "failure") + "?id=" + id);
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => {
      try {
        new (window as any).Razorpay({
          ...options,
          name: "STRIDE Test",
          handler: async (data: Record<string, string>) => {
            try {
              const response = await fetch("/api/payment-verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...data, id }),
              });
              finish(response.ok);
            } catch {
              finish(false);
            }
          },
          modal: { ondismiss: () => finish(false) },
        }).open();
      } catch {
        finish(false);
      }
    };
    script.onerror = () => finish(false);
    document.head.append(script);
  }
  if (path !== "/checkout") {
    return (
      <main className="wrap narrow">
        <h1>
          {o?.status === "Confirmed"
            ? "Order confirmed"
            : o?.status === "Pending"
              ? path.endsWith("failure")
                ? "Payment incomplete"
                : "Payment pending"
              : o
                ? "Order " + o.status.toLowerCase()
                : "Order unavailable"}
        </h1>
        {o && (
          <p>
            #{o.id.slice(0, 8)} · {money(o.total)} · Payment{" "}
            {o.payment.toLowerCase()}
          </p>
        )}
        {o?.status === "Pending" && (
          <>
            <p>
              We reserve your sizes for 20 minutes. If you have paid, check the
              order status before trying again. Confirmation requires a verified
              capture.
            </p>
            <button
              className="btn"
              disabled={busy || paying}
              onClick={() => act("payment-retry", { id: o.id }, launch)}
            >
              Continue to Razorpay
            </button>
            <button className="more" onClick={() => location.reload()}>
              Check status
            </button>
          </>
        )}
        <a className="btn" href="/account/orders">
          View orders
        </a>
      </main>
    );
  }
  function submit(e: React.FormEvent<HTMLFormElement>) {
    act(
      "checkout",
      {
        ...form(e),
        express,
        coupon: discount ? offer?.code : undefined,
        total,
      },
      launch,
    );
  }
  const count = state.cart.reduce((n, l) => n + l.qty, 0);
  if (!state.cart.length)
    return (
      <main className="wrap checkoutPage">
        <h1>Checkout</h1>
        <EmptyBag />
      </main>
    );
  const summary = (
    <>
      <BagLines compact readOnly />
      <a className="more editBag" href="/cart">
        Edit bag
      </a>
      <div className="promo">
        <Tag size={16} aria-hidden="true" />
        <input
          placeholder="Promo code"
          aria-label="Promo code"
          value={code}
          onChange={(e) => {
            enter(e.target.value.toUpperCase());
            apply(null);
          }}
        />
        <button
          type="button"
          disabled={busy || !code.trim()}
          onClick={() => act("coupon", { code }, (r) => apply(r.offer))}
        >
          Apply
        </button>
      </div>
      {offer && !discount && (
        <small className="promoNote">
          {offer.code} needs a minimum order of {money(offer.minimum)}.
        </small>
      )}
      <div className="sumRow">
        <span>
          Subtotal · {count} {count === 1 ? "item" : "items"}
        </span>
        <span>{money(subtotal)}</span>
      </div>
      {discount > 0 && (
        <div className="sumRow save">
          <span>Promo {offer?.code}</span>
          <span>−{money(discount)}</span>
        </div>
      )}
      <div className="sumRow">
        <span>{express ? "Express delivery" : "Standard delivery"}</span>
        <span>{express ? money(199) : "Free"}</span>
      </div>
      <div className="sumRow total">
        <span>Total</span>
        <b>{money(total)}</b>
      </div>
      <small>Tax included · India only</small>
    </>
  );
  return (
    <main className="wrap checkoutPage">
      <div className="checkoutHead">
        <h1>Checkout</h1>
        <span className="secure">
          <Lock size={15} /> Secure test checkout
        </span>
      </div>
      <details className="mobileSummary">
        <summary>
          <span>
            Order summary <ChevronDown size={16} />
          </span>
          <b>{money(total)}</b>
        </summary>
        <div className="summaryCard">{summary}</div>
      </details>
      <div className="checkout">
        <form id="checkout-form" className="checkoutForm" onSubmit={submit}>
          <fieldset className="step">
            <legend>
              <i>1</i> Contact &amp; delivery
            </legend>
            {addresses.length > 0 && (
              <label>
                Saved address
                <select
                  value={destination}
                  onChange={(e) => choose(e.target.value)}
                >
                  {addresses.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {a.address}, {a.city}
                    </option>
                  ))}
                  <option value="">Enter another address</option>
                </select>
              </label>
            )}
            <DeliveryFields
              key={destination}
              checkout
              address={addresses.find((a) => a.id === destination)}
            />
            <label className="check">
              <input
                type="checkbox"
                checked={billing}
                onChange={(e) => other(e.target.checked)}
              />
              Use a different billing address
            </label>
            {billing && (
              <label>
                Billing address
                <textarea name="billing" maxLength={300} required />
              </label>
            )}
          </fieldset>
          <fieldset className="step">
            <legend>
              <i>2</i> Delivery method
            </legend>
            <div className="choices">
              {[
                [false, "Standard", "4–7 working days", "Free"],
                [true, "Express", "1–2 working days", money(199)],
              ].map(([fast, name, time, price]) => (
                <label
                  key={String(fast)}
                  className={"choice" + (express === fast ? " on" : "")}
                >
                  <input
                    type="radio"
                    name="speed"
                    checked={express === fast}
                    onChange={() => setExpress(fast as boolean)}
                  />
                  <Truck size={20} aria-hidden="true" />
                  <span>
                    <b>{name}</b>
                    <small>{time}</small>
                  </span>
                  <em>{price}</em>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="step">
            <legend>
              <i>3</i> Payment
            </legend>
            <div className="choices">
              <label className="choice">
                <input type="radio" name="method" value="cod" defaultChecked />
                <Banknote size={20} aria-hidden="true" />
                <span>
                  <b>Cash on delivery</b>
                  <small>Demo order · nothing is charged</small>
                </span>
                <Check className="tick" size={18} aria-hidden="true" />
              </label>
              {online && (
                <label className="choice">
                  <input type="radio" name="method" value="razorpay" />
                  <CreditCard size={20} aria-hidden="true" />
                  <span>
                    <b>Razorpay test</b>
                    <small>UPI, cards and netbanking in test mode</small>
                  </span>
                  <Check className="tick" size={18} aria-hidden="true" />
                </label>
              )}
            </div>
            <small className="note">
              Use test details only. No real shipment or charge.
            </small>
          </fieldset>
        </form>
        <aside className="summaryCard sticky" aria-label="Order summary">
          <h3>Order summary</h3>
          <div className="desktopOnly">{summary}</div>
          <div className="mobileOnly sumRow total">
            <span>Total</span>
            <b>{money(total)}</b>
          </div>
          <button
            form="checkout-form"
            disabled={busy || paying}
            className="btn full"
          >
            <Lock size={17} /> Place order · {money(total)}
          </button>
          <ul className="perks">
            {perks.map(([Icon, label]) => (
              <li key={label}>
                <Icon size={17} /> {label}
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </main>
  );
}
