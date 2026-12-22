"use client";
import { useState, useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import {
  Heart,
  Menu,
  Search,
  ShoppingBag,
  UserRound,
  X,
  ArrowRight,
  ChevronDown,
} from "lucide-react";
import { spinFrames, type Store } from "@/lib/model";
import { Context, useShop, form, link } from "./context";
import { Home } from "./home";
import { Catalogue, Detail, Bag, Checkout } from "./shop";
import { Account, Info } from "./support";
const Admin = dynamic(() => import("./admin"));
const nav = [
  ["Shop", "/shop"],
  ["New Releases", "/new-releases"],
  ["Men", "/shop?fit=Men"],
  ["Women", "/shop?fit=Women"],
  ["Brands", "/brands"],
  ["Sale", "/sale"],
];
function Logo() {
  return (
    <a className="logo" href="/" aria-label="Stride home">
      <i />
      <strong>STRIDE</strong>
    </a>
  );
}
function Header() {
  const { open, state, path } = useShop();
  const [solid, set] = useState(false);
  useEffect(() => {
    const update = () => set(scrollY > 44);
    update();
    addEventListener("scroll", update);
    return () => removeEventListener("scroll", update);
  }, []);
  return (
    <header className={path === "/" && !solid ? "clear" : ""}>
      <div className="bar">
        <button
          className="mobile"
          aria-label="Menu"
          onClick={() => open("Menu")}
        >
          <Menu />
        </button>
        <Logo />
        <nav>
          {nav.map(([label, url], i) =>
            i === 0 ? (
              <button key={url} onClick={() => open("Shop")}>
                Shop <ChevronDown size={14} />
              </button>
            ) : (
              <a key={url} href={url}>
                {label}
              </a>
            ),
          )}
        </nav>
        <div className="tools">
          <button aria-label="Search" onClick={() => open("Search")}>
            <Search />
          </button>
          <a aria-label="Account" href="/account">
            <UserRound />
          </a>
          <a aria-label="Wishlist" href="/wishlist">
            <Heart fill={state.wish.length ? "currentColor" : "none"} />
          </a>
          <button aria-label="Shopping bag" onClick={() => open("Your bag")}>
            <ShoppingBag />
            {state.cart.length > 0 && (
              <b>{state.cart.reduce((s, i) => s + i.qty, 0)}</b>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
function Panel({ title, message }: { title: string; message: string }) {
  const { open, products } = useShop(),
    dialog = useRef<HTMLDialogElement>(null);
  const [q, set] = useState("");
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
      d.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={() => open("")}
      onClick={(e) => {
        if (e.target === dialog.current) open("");
      }}
      className={title === "Shop" ? "mega" : ""}
    >
      <section>
        <div className="row">
          <h3>{title}</h3>
          <button aria-label="Close" onClick={() => open("")}>
            <X />
          </button>
        </div>
        {title === "Your bag" ? (
          <Bag drawer />
        ) : title === "Search" ? (
          <>
            <form action="/search">
              <input
                autoFocus
                placeholder="Search by name, brand or colour"
                aria-label="Search footwear"
                name="q"
                value={q}
                onChange={(e) => set(e.target.value)}
              />
            </form>
            <p>{q ? "Matches" : "Featured pairs"}</p>
            {products
              .filter((p) =>
                [p.name, p.brand, p.color, p.id, p.sku]
                  .join(" ")
                  .toLowerCase()
                  .includes(q.toLowerCase()),
              )
              .slice(0, 6)
              .map((p) => (
                <a className="suggest" href={link(p.id)} key={p.id}>
                  <img src={p.image} alt="" />
                  {p.name}
                </a>
              ))}
            <a className="btn" href={"/search?q=" + encodeURIComponent(q)}>
              See all results <ArrowRight />
            </a>
          </>
        ) : title === "Shop" ? (
          <ShopMenu />
        ) : (
          <div className="menu mobileMenu">
            <div>
              {nav.map(([label, url]) => (
                <a key={url} href={url}>
                  {label}
                </a>
              ))}
              <a href="/account">Account</a>
              <a href="/wishlist">Wishlist</a>
            </div>
            <div>
              <b>Shop by brand</b>
              {[...new Set(products.map((p) => p.brand))].map((b) => (
                <a key={b} href={"/brands/" + encodeURIComponent(b)}>
                  {b}
                </a>
              ))}
            </div>
          </div>
        )}
        {message && (
          <div role="status" className="toast">
            {message}
          </div>
        )}
      </section>
    </dialog>
  );
}
function count<T extends string>(list: T[]) {
  const map = new Map<T, number>();
  for (const x of list) map.set(x, (map.get(x) || 0) + 1);
  return [...map].sort((a, b) => b[1] - a[1]);
}
/** The Shop mega menu: activities, brands and price edits, not a repeat of the header. */
function ShopMenu() {
  const { products } = useShop();
  const brands = count(products.map((p) => p.brand));
  const activities = count(products.map((p) => p.category));
  const spin = products.filter((p) => spinFrames(p).length).length;
  const picks: [string, string, number][] = [
    [
      "Under ₹8,000",
      "/shop?max=8000",
      products.filter((p) => p.price <= 8000).length,
    ],
    [
      "₹8,000 – ₹15,000",
      "/shop?min=8000&max=15000",
      products.filter((p) => p.price > 8000 && p.price <= 15000).length,
    ],
    [
      "Premium ₹15,000+",
      "/shop?min=15000",
      products.filter((p) => p.price > 15000).length,
    ],
    [
      "Biggest discounts",
      "/sale?sort=Discount",
      products.filter((p) => p.original > p.price).length,
    ],
    ["360° photo view", "/shop?only=360", spin],
  ];
  return (
    <div className="shopMenu">
      <div>
        <b>Activity</b>
        {activities.map(([c, n]) => (
          <a key={c} href={"/collections/" + encodeURIComponent(c)}>
            {c} <small>{n}</small>
          </a>
        ))}
      </div>
      <div>
        <b>Brands</b>
        <div className="brandGrid">
          {brands.map(([b, n]) => (
            <a key={b} href={"/brands/" + encodeURIComponent(b)}>
              {b} <small>{n}</small>
            </a>
          ))}
        </div>
      </div>
      <div>
        <b>Quick picks</b>
        {picks
          .filter(([, , n]) => n > 0)
          .map(([label, url]) => (
            <a key={url} href={url}>
              {label}
            </a>
          ))}
      </div>
      <a className="promo" href="/shop">
        <img src="/stride-menu-promo.webp" alt="" />
        <span>
          <b>Make any pair yours</b>
          Lettering, stickers and colour on every shoe, then spin it 360°.
        </span>
        <ArrowRight />
      </a>
    </div>
  );
}
function Footer() {
  const { act, notify } = useShop();
  return (
    <footer>
      <div>
        <Logo />
        <p>Every Step. Every Story.</p>
        <small>India · INR · Demo prices and stock</small>
      </div>
      <div>
        <b>Explore</b>
        {["Shop", "Brands", "Collections", "About"].map((t) => (
          <a href={"/" + t.toLowerCase()} key={t}>
            {t}
          </a>
        ))}
        <a href="/admin">Admin</a>
      </div>
      <div>
        <b>Help</b>
        {["Contact", "FAQ", "Shipping", "Returns", "Privacy", "Terms"].map(
          (t) => (
            <a href={"/" + t.toLowerCase()} key={t}>
              {t}
            </a>
          ),
        )}
      </div>
      <form
        onSubmit={(e) => {
          const el = e.currentTarget;
          act("newsletter", form(e), () => {
            el.reset();
            notify("You’re on the release list.");
          });
        }}
      >
        <h3>Get release updates</h3>
        <div>
          <input
            type="email"
            name="email"
            required
            placeholder="Email address"
            aria-label="Email address"
          />
          <button aria-label="Subscribe">
            <ArrowRight />
          </button>
        </div>
      </form>
    </footer>
  );
}
function Page() {
  const { path, products, query } = useShop();
  const [, route, id] = path.split("/");
  if (path === "/") return <Home />;
  if (route === "admin") return <Admin />;
  if (route === "products") {
    const p = products.find((p) => p.id === id);
    return p ? (
      <Detail p={p} custom={query.customize === "1"} key={p.id} />
    ) : (
      <main className="wrap">
        This pair is unavailable.{" "}
        <a className="more" href="/shop">
          Browse footwear
        </a>
      </main>
    );
  }
  if (route === "checkout") return <Checkout />;
  if (route === "cart")
    return (
      <main className="wrap bagWrap">
        <h1>Your bag</h1>
        <Bag />
      </main>
    );
  if (
    [
      "account",
      "register",
      "login",
      "forgot-password",
      "reset-password",
    ].includes(route)
  )
    return <Account />;
  if (
    [
      "about",
      "contact",
      "faq",
      "privacy",
      "terms",
      "shipping",
      "returns",
    ].includes(route)
  )
    return <Info />;
  return <Catalogue />;
}
export function Storefront({ data }: { data: Store }) {
  const [state, set] = useState(data.state),
    [panel, open] = useState(""),
    [message, notify] = useState(""),
    [busy, lock] = useState(false);
  useEffect(() => {
    if (message) {
      const t = setTimeout(() => notify(""), 3800);
      return () => clearTimeout(t);
    }
  }, [message]);
  async function act(
    action: string,
    body: unknown = {},
    done?: (r: any) => void,
  ) {
    if (busy) return;
    lock(true);
    try {
      const res = await fetch("/api/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await res.json();
      if (!res.ok) {
        notify(result.error);
        return;
      }
      if (result.state) set(result.state);
      done?.(result);
    } catch {
      notify("Connection lost. Refresh to check your changes.");
    } finally {
      lock(false);
    }
  }
  return (
    <Context.Provider value={{ ...data, state, act, open, busy, notify }}>
      {data.path.startsWith("/admin") ? (
        <>
          <Admin />
          {message && (
            <div role="status" className="toast">
              {message}
            </div>
          )}
        </>
      ) : (
        <>
          <Header />
          <div className={data.path === "/" ? "" : "inner"}>
            <Page />
          </div>
          <Footer />
          {panel && <Panel title={panel} key={panel} message={message} />}
          {message && !panel && (
            <div role="status" className="toast">
              {message}
            </div>
          )}
        </>
      )}
    </Context.Provider>
  );
}
