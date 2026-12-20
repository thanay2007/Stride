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
import type { Store } from "@/lib/model";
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
  ["Customize", "/customize"],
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
                [p.name, p.brand, p.color, p.id]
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
        ) : (
          <div className="menu">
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
            <a className="promo" href="/new-releases">
              <img src="/chicago.webp" alt="" />
              Explore the latest drop <ArrowRight />
            </a>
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
function Footer() {
  const { act, notify, user } = useShop();
  return (
    <footer>
      <div>
        <Logo />
        <p>Every Step. Every Story.</p>
        <small>India · INR · Demo store</small>
      </div>
      <div>
        <b>Explore</b>
        {["Shop", "Brands", "Collections", "Customize", "About"].map((t) => (
          <a href={"/" + t.toLowerCase()} key={t}>
            {t}
          </a>
        ))}
        {user?.admin === 1 && <a href="/admin">Admin</a>}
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
  const { path, products } = useShop();
  const [, route, id] = path.split("/");
  if (path === "/") return <Home />;
  if (route === "admin") return <Admin />;
  if (route === "products" || route === "customize") {
    const p = products.find(
      (p) => p.id === (route === "products" ? id : "studio"),
    );
    return p ? (
      <Detail p={p} custom={route === "customize"} />
    ) : (
      <main className="wrap">Studio is currently unavailable.</main>
    );
  }
  if (route === "checkout") return <Checkout />;
  if (route === "cart")
    return (
      <main className="wrap narrow">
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
    </Context.Provider>
  );
}
