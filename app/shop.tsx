import { useState } from "react";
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
} from "lucide-react";
import {
  baseDesign,
  fee,
  money,
  sizes,
  unit,
  type Design,
  type Product,
} from "@/lib/model";
import { form, link, useShop } from "./context";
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
export function Catalogue() {
  const { products, query: q, state, path } = useShop();
  const [, route, slug] = path.split("/"),
    brands = [...new Set(products.map((p) => p.brand))],
    categories = [...new Set(products.map((p) => p.category))];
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
      (!q.brand || q.brand === p.brand) &&
      (!q.category || q.category === p.category) &&
      (!q.max || p.price <= +q.max) &&
      (!q.size || p.stock[q.size] > 0) &&
      (!q.only ||
        (q.only === "3D" && p.model) ||
        (q.only === "Stock" && Object.values(p.stock).some(Boolean)) ||
        (q.only === "Custom" && p.id === "studio")) &&
      (route !== "brands" || !slug || slug === p.brand) &&
      (route !== "collections" || !slug || slug === p.category) &&
      (route !== "wishlist" || state.wish.includes(p.id)) &&
      (route !== "new-releases" || p.fresh) &&
      (route !== "sale" || p.original > p.price) &&
      terms.every((t) =>
        [p.id, p.brand, p.color, p.name, p.category]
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
          : q.sort === "Rating"
            ? b.rating - a.rating
            : q.sort === "Newest"
              ? b.fresh - a.fresh
              : 0,
  );
  const page = Math.max(1, Number(q.page) || 1);
  function select(name: string, label: string, list: string[]) {
    return (
      <select aria-label={label} name={name} defaultValue={q[name]}>
        <option value="">{label}</option>
        {list.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    );
  }
  return (
    <main className="wrap">
      <h1>{heading}</h1>
      {q.fit && <p>All pairs use unisex UK sizing.</p>}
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
            <input
              name="q"
              placeholder="Name, style or colour"
              aria-label="Search"
              defaultValue={q.q}
            />
            {select("brand", "Brand", brands)}
            {select("category", "Activity", categories)}
            {select("size", "UK size", sizes.map(String))}
            {select("only", "Availability", ["Stock", "3D", "Custom"])}
            <input
              type="number"
              name="max"
              min="1"
              aria-label="Maximum price"
              placeholder="Max ₹"
              defaultValue={q.max}
            />
            <select name="sort" aria-label="Sort by" defaultValue={q.sort}>
              <option value="">Featured</option>
              <option>Newest</option>
              <option value="Low">Price ↑</option>
              <option value="High">Price ↓</option>
              <option>Discount</option>
              <option>Rating</option>
            </select>
            <button className="btn">Apply</button>
            <a href={path}>Clear</a>
          </form>
          <p>
            {items.length} {items.length === 1 ? "pair" : "pairs"}
          </p>
          <Cards items={items.slice((page - 1) * 12, page * 12)} />
          {!items.length && (
            <a href="/shop" className="btn">
              Explore all footwear
            </a>
          )}
          {items.length > 12 && (
            <div className="actions">
              {Array.from({ length: Math.ceil(items.length / 12) }, (_, i) => (
                <a
                  key={i}
                  className="ring"
                  href={
                    "?" + new URLSearchParams({ ...q, page: String(i + 1) })
                  }
                >
                  {i + 1}
                </a>
              ))}
            </div>
          )}
        </>
      )}
    </main>
  );
}
export function Detail({ p, custom }: { p: Product; custom: boolean }) {
  const { state, query, open, act, busy, products, reviews, notify } =
    useShop();
  const [photo, setPhoto] = useState(p.image);
  const [size, select] = useState(0),
    [three, view] = useState(custom),
    [zoom, enlarge] = useState(false);
  const [history, set] = useState<Design[]>([
      state.saved[Number(query.design)] || baseDesign,
    ]),
    [i, go] = useState(0);
  const d = history[i];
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
        <section className="gallery">
          {three && p.model ? (
            <Viewer
              url={p.model}
              design={custom ? d : undefined}
              fallback={p.image}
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
          {p.model && !custom && (
            <button className="btn switch" onClick={() => view(!three)}>
              <Box />
              {three
                ? "View photo"
                : p.model === "/chicago.glb"
                  ? "Estimated 3D preview"
                  : "View in 3D"}
            </button>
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
                  aria-pressed={!three && src === photo}
                  onClick={() => {
                    setPhoto(src);
                    view(false);
                    enlarge(false);
                  }}
                >
                  <img src={src} alt="" />
                </button>
              ))}
            </div>
          )}
          {three && p.model === "/chicago.glb" && (
            <p>
              Estimated from the side image. The inner side, heel, laces and
              tread are illustrative.
            </p>
          )}
          <p>{p.color}</p>
          {custom ? (
            <>
              <h3>{money(p.price + fee)}</h3>
              <p>
                Includes {money(fee)} for personalisation. Digital preview only.
              </p>
              <div className="editor">
                <label>
                  Outer heel lettering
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
                  <button aria-label="Reset" onClick={() => change(baseDesign)}>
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
              : "Select a size to check stock"}
          </p>
          <div className="actions">
            <button disabled={busy} className="btn" onClick={() => add()}>
              Add to bag
            </button>
            <Wish p={p} />
          </div>
          <button className="btn outline" onClick={() => add(true)}>
            Buy now
          </button>
          {p.id === "studio" && !custom && (
            <a className="btn outline" href="/customize">
              Customize in 3D <ArrowUpRight />
            </a>
          )}
          <p>{p.description}</p>
          <details>
            <summary>Care & details</summary>
            <p>
              Style {p.id.toUpperCase()} · {p.category}. Dry brush gently and
              air dry away from heat.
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
          {!custom && (
            <details>
              <summary>Customer reviews ({reviews.length})</summary>
              {reviews.map((r, i) => (
                <p key={i}>
                  {r.name} · {r.stars}/5 — {r.body}
                </p>
              ))}
              <form
                className="stack"
                onSubmit={(e) => {
                  const b = form(e);
                  act("review", { ...b, id: p.id, stars: +b.stars }, () =>
                    location.reload(),
                  );
                }}
              >
                <label>
                  Rate a delivered purchase
                  <select name="stars">
                    {[5, 4, 3, 2, 1].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <textarea
                  required
                  name="body"
                  maxLength={500}
                  aria-label="Review"
                />
                <button className="btn">Post review</button>
              </form>
            </details>
          )}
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
export function Bag({
  drawer = false,
  summary = false,
}: {
  drawer?: boolean;
  summary?: boolean;
}) {
  const { state, act, products, busy } = useShop(),
    total = useTotal();
  if (!state.cart.length)
    return (
      <>
        <p>Your bag is empty.</p>
        <a className="btn" href="/shop">
          Shop footwear
        </a>
      </>
    );
  return (
    <>
      <div>
        {state.cart.map((l, index) => {
          const p = products.find((x) => x.id === l.id),
            update = (qty: number) => act("quantity", { index, qty, id: l.id });
          return (
            <div className="line" key={index}>
              {p && <img src={p.image} alt="" />}
              <div>
                <a href={link(l.id)}>{p?.name || "Unavailable"}</a>
                <p>
                  UK {l.size} ·{" "}
                  {l.design &&
                    "Custom " + l.design.text + l.design.symbol + " · "}
                  {money(unit(p?.price || 0, l) * l.qty)}
                </p>
                {summary ? (
                  "Qty " + l.qty
                ) : (
                  <div className="actions">
                    <button
                      disabled={busy || l.qty === 1}
                      aria-label="Decrease"
                      onClick={() => update(l.qty - 1)}
                    >
                      <Minus />
                    </button>
                    {l.qty}
                    <button
                      aria-label="Increase"
                      disabled={busy}
                      onClick={() => update(l.qty + 1)}
                    >
                      <Plus />
                    </button>
                    <button aria-label="Remove" onClick={() => update(0)}>
                      <Trash2 />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="row">
        <b>Total</b>
        <h3>{money(total)}</h3>
      </div>
      {!summary && (
        <>
          <a className="btn full" href="/checkout">
            Checkout <ArrowUpRight />
          </a>
          {drawer && (
            <a className="more" href="/cart">
              View bag
            </a>
          )}
        </>
      )}
    </>
  );
}
export function Checkout() {
  const { addresses, act, online, busy, state, path, orders, query } =
      useShop(),
    total = useTotal();
  const [paying, set] = useState(false);
  const [destination, choose] = useState(addresses[0]?.id || "");
  if (path !== "/checkout") {
    const o = orders.find((o) => o.id === query.id);
    return (
      <main className="wrap narrow">
        <h1>
          {o?.status === "Confirmed"
            ? "Order confirmed"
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
        <a className="btn" href="/account/orders">
          View orders
        </a>
      </main>
    );
  }
  function submit(e: React.FormEvent<HTMLFormElement>) {
    act("checkout", { ...form(e), total }, ({ id, options }) => {
      const finish = (ok: boolean) =>
        (location.href =
          "/checkout/" + (ok ? "success" : "failure") + "?id=" + id);
      if (!options) return finish(true);
      set(true);
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () =>
        new (window as any).Razorpay({
          ...options,
          name: "STRIDE Test",
          handler: () => finish(true),
          modal: { ondismiss: () => finish(false) },
        }).open();
      script.onerror = () => finish(false);
      document.head.append(script);
    });
  }
  return (
    <main className="wrap">
      <h1>Checkout</h1>
      <div className="checkout">
        {!!state.cart.length && (
          <form className="stack" onSubmit={submit}>
            <h3>Delivery details</h3>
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
            <label>
              Payment
              <select name="method">
                <option value="cod">Cash on delivery · demo</option>
                {online && <option value="razorpay">Razorpay test</option>}
              </select>
            </label>
            <small>
              India · Free delivery. Use test details only. No real shipment or
              charge.
            </small>
            <button disabled={busy || paying} className="btn">
              Place order · {money(total)}
            </button>
          </form>
        )}
        <section>
          <Bag summary />
        </section>
      </div>
    </main>
  );
}
