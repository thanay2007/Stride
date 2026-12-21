import dynamic from "next/dynamic";
import { useState } from "react";
import {
  art,
  baseDesign,
  defaultStickers,
  homeDefault,
  money,
  type Region,
  type HomeSettings,
  type Product,
} from "@/lib/model";
import type { External, stockx } from "@/lib/packet";
import { useShop, form } from "./context";
import { Card, Badge } from "./ui";
const Viewer = dynamic(() => import("./viewer"), { ssr: false });
const refresh = () => location.reload();
export function Import() {
  const { packet, products, act, busy } = useShop();
  const [results, show] = useState<Awaited<
    ReturnType<typeof stockx.searchProducts>
  > | null>(null);
  const [p, select] = useState<External | null>(null),
    [photo, cover] = useState(0);
  return (
    <>
      {!packet ? (
        <p>
          Set the server’s PCKT_API_KEY to enable StockX search. You can still
          add products manually.
        </p>
      ) : (
        <>
          <form
            className="toolbar"
            onSubmit={(e) => {
              select(null);
              act("admin-search", form(e), (r) => show(r.matches));
            }}
          >
            <label className="search">
              <input
                aria-label="Find footwear"
                required
                name="query"
                placeholder="Search StockX: brand, model or SKU"
              />
            </label>
            <button className="btn" disabled={busy}>
              Search
            </button>
          </form>
          {busy && <p role="status">Loading catalogue…</p>}
          {p ? (
            <form
              className="stack importPreview"
              onSubmit={(e) =>
                act(
                  "admin-import",
                  { id: p.external, price: Number(form(e).price), photo },
                  () => (location.href = "/admin/products?edit=" + p.id),
                )
              }
            >
              <h3>{p.name}</h3>
              <p>
                {p.sku} · {p.color} · {p.category}
              </p>
              <div className="galleryStrip">
                {[p.image, ...p.gallery].map((src, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={i === photo}
                    onClick={() => cover(i)}
                  >
                    <img src={src} alt={"Cover option " + (i + 1)} />
                  </button>
                ))}
              </div>
              <p>
                {p.description ||
                  "Description missing. Add one before publishing."}
              </p>
              <label>
                Store price in INR {p.retail > 0 && " · US retail $" + p.retail}
                <input
                  type="number"
                  name="price"
                  min={1}
                  max={1000000}
                  required
                />
              </label>
              <p>
                Only import photos you can use. New products start as drafts
                with zero inventory. The first image can generate an estimated
                model for review.
              </p>
              <div className="actions">
                <button className="btn" disabled={busy}>
                  Import draft
                </button>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => select(null)}
                >
                  Back to results
                </button>
              </div>
            </form>
          ) : results?.length === 0 ? (
            <p>No footwear found.</p>
          ) : (
            <div className="resultGrid">
              {results?.map((x) => (
                <div className="result" key={x.id}>
                  <img src={x.image_url} alt="" />
                  <div>
                    <b>{x.title}</b>
                    <small>{x.sku}</small>
                    {products.some(
                      (p) => p.external_id === x.id || p.sku === x.sku,
                    ) ? (
                      <Badge status="Approved" label="In catalogue" />
                    ) : (
                      <button
                        disabled={busy}
                        className="ghost small"
                        onClick={() =>
                          act("admin-detail", { id: x.id }, (r) => {
                            cover(0);
                            select(r.product);
                            scrollTo(0, 0);
                          })
                        }
                      >
                        Preview import
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
export function Multi({
  ids,
  change,
}: {
  ids: string[];
  change: (ids: string[]) => void;
}) {
  const { products } = useShop();
  const live = products.filter((p) => p.published);
  const [q, search] = useState("");
  return (
    <div>
      <div className="toolbar">
        <label className="search">
          <input
            placeholder="Find a pair or brand"
            aria-label="Filter products"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <span className="muted">
          {ids.length} selected, in the order you tick them
        </span>
        <button className="ghost small" onClick={() => change([])}>
          Clear
        </button>
      </div>
      <div className="picker">
        {live
          .filter((p) =>
            (p.name + " " + p.brand + " " + p.sku)
              .toLowerCase()
              .includes(q.toLowerCase()),
          )
          .map((p) => (
            <label key={p.id}>
              <input
                type="checkbox"
                checked={ids.includes(p.id)}
                onChange={(e) =>
                  change(
                    e.target.checked
                      ? [...ids, p.id]
                      : ids.filter((id) => id !== p.id),
                  )
                }
              />
              <img loading="lazy" src={p.image} alt="" />
              <span>
                {ids.includes(p.id) && ids.indexOf(p.id) + 1 + ". "}
                {p.name}
                <br />
                <small>
                  {money(p.price)}{" "}
                  {p.original > p.price && <del>{money(p.original)}</del>}
                </small>
              </span>
            </label>
          ))}
      </div>
    </div>
  );
}
export function Sales() {
  const { act, busy, offers } = useShop();
  const [ids, change] = useState<string[]>([]),
    [percent, set] = useState(20);
  return (
    <>
      <Card
        title="Sale pricing"
        note="Tick live products, choose a discount and apply it. Sale prices show on the Sale page straight away."
      >
        <Multi ids={ids} change={change} />
        <div className="saleBar">
          <label>
            <span>
              Discount · <b>{percent}%</b>
            </span>
            <input
              type="range"
              min={1}
              max={90}
              value={percent}
              onChange={(e) => set(+e.target.value)}
            />
          </label>
          <button
            className="ghost"
            disabled={!ids.length || busy}
            onClick={() => act("admin-sale", { ids, percent: 0 }, refresh)}
          >
            End sale
          </button>
          <button
            className="btn"
            disabled={!ids.length || busy}
            onClick={() => act("admin-sale", { ids, percent }, refresh)}
          >
            Apply {percent}% off{ids.length ? " to " + ids.length : ""}
          </button>
        </div>
      </Card>
      <Card title="Promo codes" note="Codes customers type at checkout.">
        <div className="table">
          <div className="tr th codes">
            <span>Code</span>
            <span>Discount</span>
            <span>Minimum spend</span>
            <span>Status</span>
            <span />
          </div>
          {offers.map((o) => (
            <div className="tr codes" key={o.code}>
              <b>{o.code}</b>
              <span>{o.percent}% off</span>
              <span>{money(o.minimum)}</span>
              <span>
                <Badge
                  status={o.active ? "Active" : "Cancelled"}
                  label={o.active ? "Active" : "Off"}
                />
              </span>
              <span>
                <button
                  className="ghost small"
                  onClick={() =>
                    act("admin-coupon", { ...o, active: !o.active }, refresh)
                  }
                >
                  {o.active ? "Turn off" : "Turn on"}
                </button>
              </span>
            </div>
          ))}
          {!offers.length && <p className="empty">No codes yet.</p>}
        </div>
        <form
          className="fields four newCode"
          onSubmit={(e) => {
            const b = form(e);
            act(
              "admin-coupon",
              { ...b, percent: +b.percent, minimum: +b.minimum, active: true },
              refresh,
            );
          }}
        >
          <label>
            New code
            <input
              required
              pattern="[A-Za-z0-9\\-]{3,20}"
              name="code"
              placeholder="DIWALI20"
            />
          </label>
          <label>
            Discount (%)
            <input name="percent" type="number" min={1} max={90} required />
          </label>
          <label>
            Minimum spend (₹)
            <input
              name="minimum"
              defaultValue={0}
              type="number"
              min={0}
              required
            />
          </label>
          <button className="btn" disabled={busy}>
            Add code
          </button>
        </form>
      </Card>
    </>
  );
}
export function Merch({
  home,
  change,
}: {
  home: HomeSettings;
  change: (home: HomeSettings) => void;
}) {
  const { products } = useShop();
  return (
    <Card
      title="Homepage settings"
      note="Banner, headings and which sections appear."
    >
      <div className="fields two">
        <label>
          Sale banner · optional
          <input
            value={home.banner}
            maxLength={100}
            onChange={(e) => change({ ...home, banner: e.target.value })}
          />
        </label>
        <label>
          Featured heading
          <input
            value={home.heading}
            maxLength={38}
            onChange={(e) => change({ ...home, heading: e.target.value })}
          />
        </label>
        <label>
          Scroll feature
          <select
            value={home.story}
            onChange={(e) => change({ ...home, story: e.target.value })}
          >
            <option value="">First featured pair</option>
            {products
              .filter((p) => p.published)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="stack">
        <details>
          <summary>
            Featured pairs · {home.featured.length || "Automatic"}
          </summary>
          <Multi
            ids={home.featured}
            change={(featured) =>
              change({ ...home, featured: featured.slice(0, 12) })
            }
          />
        </details>
        <details>
          <summary>Section order & visibility</summary>
          {[...new Set([...home.sections, ...homeDefault.sections])].map(
            (section, i) => (
              <div className="row" key={section}>
                <label>
                  <input
                    type="checkbox"
                    checked={home.sections.includes(section)}
                    onChange={(e) =>
                      change({
                        ...home,
                        sections: e.target.checked
                          ? [...home.sections, section]
                          : home.sections.filter((x) => x !== section),
                      })
                    }
                  />
                  {section}
                </label>
                <button
                  className="more"
                  disabled={!i || i >= home.sections.length}
                  onClick={() => {
                    const sections = home.sections.slice();
                    sections.splice(i, 1);
                    sections.splice(i - 1, 0, section);
                    change({ ...home, sections });
                  }}
                >
                  Move up
                </button>
              </div>
            ),
          )}
        </details>
      </div>
    </Card>
  );
}
function Placement({ p }: { p: Product }) {
  const { act } = useShop();
  const [region, set] = useState<Region | null>(p.region);
  return (
    <>
      <div className="preview">
        <Viewer
          url={p.model!}
          pick={set}
          design={
            region
              ? {
                  ...baseDesign,
                  region,
                  text: "NAME",
                  ink: "#f95f25",
                  sticker: "Star",
                }
              : undefined
          }
        />
      </div>
      <p>
        Tap an unbranded panel to place the print. Rotate to check edges and
        seams before enabling custom orders.
      </p>
      {region && (
        <label>
          Print width on {region.mesh}
          <input
            type="range"
            min={0.02}
            max={1}
            step={0.01}
            value={region.width}
            onChange={(e) => set({ ...region, width: +e.target.value })}
          />
        </label>
      )}
      <div className="actions">
        <button
          className="btn"
          disabled={!region}
          onClick={() =>
            act("admin-region", { id: p.id, version: p.model, region }, refresh)
          }
        >
          Enable & save placement
        </button>
        <button
          className="ghost"
          disabled={!p.region}
          onClick={() =>
            act(
              "admin-region",
              { id: p.id, version: p.model, region: null },
              refresh,
            )
          }
        >
          Disable
        </button>
      </div>
    </>
  );
}
export function Stickers() {
  const { stickers, products, act } = useShop(),
    [items, set] = useState(stickers);
  const live = products.filter((p) => p.model && p.id !== "studio");
  const [id, choose] = useState(live[0]?.id);
  const p = live.find((p) => p.id === id);
  return (
    <>
      <Card
        title="Sticker library"
        note="Stickers customers can add next to their lettering."
        actions={
          <button
            className="btn"
            onClick={() => act("admin-stickers", { stickers: items }, refresh)}
          >
            Save library
          </button>
        }
      >
        <fieldset className="stickerSet">
          <legend>Enabled designs</legend>
          <div>
            {defaultStickers.map((k) => (
              <button
                key={k}
                aria-pressed={items.includes(k)}
                onClick={() =>
                  set(
                    items.includes(k)
                      ? items.filter((x) => x !== k)
                      : [...items, k],
                  )
                }
              >
                <svg viewBox="0 0 100 100">
                  <path fillRule="evenodd" fill="currentColor" d={art[k]} />
                </svg>
                {k}
              </button>
            ))}
          </div>
        </fieldset>
      </Card>
      <Card
        title="Print placement on 3D models"
        note="Optional. Customers can always place prints on the product photo. This sets where a print sits when they preview on an approved 3D model."
      >
        {p ? (
          <>
            <select
              aria-label="Shoe"
              value={id}
              onChange={(e) => choose(e.target.value)}
            >
              {live.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                  {x.region ? " · Enabled" : ""}
                </option>
              ))}
            </select>
            <Placement key={id} p={p} />
          </>
        ) : (
          <p className="empty">Approve a 3D model in 3D Studio first.</p>
        )}
      </Card>
    </>
  );
}
