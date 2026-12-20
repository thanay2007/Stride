import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import {
  all,
  basket,
  catalog,
  identity,
  listOrders,
  slides,
  one,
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
  const { owner, user } = identity(c.get("stride")?.value || "");
  const admin = route[0] === "admin";
  if (admin && !user?.admin) redirect("/login?admin=1");
  expire();
  const products = catalog(admin);
  const orders =
    admin || ["account", "checkout"].includes(route[0])
      ? listOrders(owner, admin)
      : [];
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
        state: basket(owner),
        path,
        query,
        online,
        campaigns: slides(),
        orders: orderPage ? orders.filter((o) => o.id === route[2]) : orders,
        addresses:
          user && owner && ["account", "checkout"].includes(route[0])
            ? all(
                "SELECT id,name,phone,address,city,pin FROM addresses WHERE owner=? ORDER BY rowid DESC",
                owner,
              )
            : [],
        draft: admin
          ? JSON.parse(
              one<{ data: string }>(
                "SELECT data FROM settings WHERE key='draft'",
              )?.data || "null",
            )
          : null,
        reviews:
          route[0] === "products"
            ? all(
                "SELECT name,stars,body FROM reviews JOIN users ON owner=users.id WHERE product=?",
                route[1],
              )
            : [],
        messages: admin ? all("SELECT * FROM messages ORDER BY id DESC") : [],
        assets: admin ? all("SELECT * FROM assets ORDER BY rowid DESC") : [],
      }}
    />
  );
}
