import { enabledStickers, homeDefault, type Campaign } from "@/lib/model";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import {
  all,
  basket,
  catalog,
  identity,
  listOrders,
  slides,
  setting,
} from "@/lib/db";
import { expire, online } from "@/lib/payments";
import { Storefront } from "../storefront";
export const dynamic = "force-dynamic";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ route?: string[] }>;
  searchParams: Promise<Record<string, string | string[]>>;
}) {
  const [{ route = [] }, q, c] = await Promise.all([
    params,
    searchParams,
    cookies(),
  ]);
  const query = Object.fromEntries(
    Object.entries(q).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]),
  );
  const path = "/" + route.join("/");
  const orderPage =
    route[0] === "account" && route[1] === "orders" && route.length === 3;
  if (
    (route.length > 2 && !orderPage) ||
    (route.length > 1 &&
      ![
        "admin",
        "account",
        "checkout",
        "products",
        "collections",
        "brands",
        "customize",
      ].includes(route[0]))
  )
    notFound();
  const { owner, user } = await identity(c.get("stride")?.value || "");
  // Customisation now lives on every product page.
  if (route[0] === "customize") {
    const saved = query.design
      ? (await basket(owner)).saved[Number(query.design)]
      : undefined;
    const id = route[1] || saved?.product;
    redirect(
      id
        ? "/products/" +
            encodeURIComponent(id) +
            "?customize=1" +
            (query.design ? "&design=" + encodeURIComponent(query.design) : "")
        : "/shop",
    );
  }
  const admin = route[0] === "admin";
  if (admin && !user?.admin) redirect("/login?admin=1");
  const preview = path === "/" && query.preview === "1" && !!user?.admin;
  await expire();
  const [products, orders, state, campaigns, home, stickers, draft, draftHome] =
    await Promise.all([
      catalog(admin),
      admin || ["account", "checkout"].includes(route[0])
        ? listOrders(owner, admin)
        : [],
      basket(owner),
      slides(),
      setting("homepage", homeDefault),
      setting<string[]>("stickersOff", []).then(enabledStickers),
      admin || preview ? setting<Campaign[] | null>("draft", null) : null,
      admin || preview ? setting("draftHome", null) : null,
    ]);
  if (orderPage && !orders.some((o) => o.id === route[2])) notFound();
  if (
    route[0] === "account" &&
    route[1] &&
    !["orders", "addresses", "settings", "profile", "customizations"].includes(
      route[1],
    )
  )
    notFound();
  if (route[0] === "products" && !products.some((p) => p.id === route[1]))
    notFound();
  if (
    ![
      "",
      "shop",
      "products",
      "sale",
      "new-releases",
      "search",
      "collections",
      "brands",
      "customize",
      "account",
      "cart",
      "checkout",
      "wishlist",
      "about",
      "contact",
      "shipping",
      "returns",
      "privacy",
      "terms",
      "faq",
      "login",
      "register",
      "forgot-password",
      "reset-password",
      "admin",
    ].includes(route[0] || "")
  )
    notFound();
  return (
    <Storefront
      data={{
        products,
        user,
        state,
        path,
        query,
        online,
        campaigns: preview && draft ? draft : campaigns,
        home: preview && draftHome ? draftHome : home,
        stickers,
        draft,
        draftHome,
        packet: admin && !!process.env.PCKT_API_KEY,
        offers: admin ? await all("SELECT * FROM offers ORDER BY code") : [],
        audit: admin
          ? await all(
              "SELECT actor,action,target,created FROM audit ORDER BY id DESC LIMIT 80",
            )
          : [],
        orders: orderPage ? orders.filter((o) => o.id === route[2]) : orders,
        addresses:
          user && owner && ["account", "checkout"].includes(route[0])
            ? await all(
                "SELECT id,name,phone,address,city,pin FROM addresses WHERE owner=? ORDER BY rowid DESC",
                owner,
              )
            : [],
        messages: admin
          ? await all("SELECT * FROM messages ORDER BY id DESC")
          : [],
        assets: admin
          ? await all("SELECT * FROM assets ORDER BY rowid DESC")
          : [],
      }}
    />
  );
}
