import { NextRequest, NextResponse, after } from "next/server";
import { createHash } from "node:crypto";
import { deliver, storeOrigin } from "@/lib/mail";
import { existsSync } from "node:fs";
import { root } from "@/lib/db";
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { atomic, basket, catalog, identity, one, run, save } from "@/lib/db";
import {
  sizes,
  unit,
  statuses,
  type State,
  type Line,
  type User,
} from "@/lib/model";
import { provider, expire, release, online } from "@/lib/payments";
const hash = promisify(scrypt);
const text = z.string().trim().min(1).max(100);
const delivery = z.object({
  name: text,
  phone: z.string().regex(/^\d{10}$/),
  address: z.string().trim().min(1).max(300),
  city: text,
  pin: z.string().regex(/^\d{6}$/),
});
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const photo = z
  .string()
  .regex(/^\/(?:[a-z0-9-]+\.webp|api\/photos\/[a-f0-9]{64})$/)
  .refine((src) =>
    src.startsWith("/api/")
      ? existsSync(root + "/photos/" + src.slice(12) + ".webp")
      : existsSync("public" + src),
  );
const email = z.string().trim().email().max(200).toLowerCase();
const color = z.string().regex(/^#[a-f0-9]{6}$/i);
const design = z.object({
  text: z.string().regex(/^[a-zA-Z0-9 ]{0,10}$/),
  symbol: z.enum(["", "★", "⚡", "♥"]),
  tint: color,
  ink: color,
  version: z.literal("studio-v1"),
});
const line = z.object({
  id: text,
  size: z.number().int().min(4).max(12),
  qty: z.number().int().min(1).max(10),
  design: design.optional(),
});
const price = z.number().int().min(1).max(1000000);
class Problem extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
function check(ok: unknown, msg: string, status = 400): asserts ok {
  if (!ok) throw new Problem(msg, status);
}
function rate(bucket: string, limit: number) {
  run("DELETE FROM limits WHERE expires<?", Date.now());
  run(
    "INSERT INTO limits VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1",
    bucket,
    Date.now() + 60000,
  );
  check(
    one<{ attempts: number }>(
      "SELECT attempts FROM limits WHERE bucket=?",
      bucket,
    ).attempts <= limit,
    "Try again in a minute.",
    429,
  );
}
function validate(state: State) {
  const products = catalog(),
    counts = new Map<string, number>();
  return state.cart.map((l) => {
    const p = products.find((p) => p.id === l.id);
    check(p, "Remove unavailable items from your bag.");
    check(!l.design || p.id === "studio", "This shoe cannot be customised.");
    const key = l.id + ":" + l.size,
      qty = (counts.get(key) || 0) + l.qty;
    counts.set(key, qty);
    check(
      p.stock[l.size] >= qty,
      "Only " +
        (p.stock[l.size] || 0) +
        " available in UK " +
        l.size +
        " for " +
        p.name +
        ".",
    );
    return { ...l, name: p.name, price: unit(p.price, l), image: p.image };
  });
}
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ action: string }> },
) {
  try {
    const { action } = await params;
    check(
      req.headers.get("content-type")?.startsWith("application/json") &&
        (!req.headers.get("origin") ||
          new URL(req.headers.get("origin")!).host === req.headers.get("host")),
      "Request refused.",
      403,
    );
    check(
      Number(req.headers.get("content-length")) <= 65536,
      "Request too large.",
      413,
    );
    const b = await req.json();
    check(b && typeof b === "object" && !Array.isArray(b), "Invalid body.");
    const token = req.cookies.get("stride")?.value || "";
    let { owner, user } = identity(token);
    let newToken = "";
    const respond = (data: object = {}) => {
      const r = NextResponse.json(data);
      if (newToken)
        r.cookies.set("stride", newToken, {
          httpOnly: true,
          sameSite: "lax",
          secure: req.nextUrl.protocol === "https:",
          maxAge: 2592000,
          path: "/",
        });
      return r;
    };
    function session(uid: string) {
      newToken = randomBytes(32).toString("hex");
      run("DELETE FROM sessions WHERE token=? OR expires<?", token, Date.now());
      run(
        "INSERT INTO sessions VALUES(?,?,?)",
        newToken,
        uid,
        Date.now() + 2592000000,
      );
    }
    if (action === "logout") {
      run("DELETE FROM sessions WHERE token=?", token);
      const r = respond();
      r.cookies.delete("stride");
      return r;
    }
    if (action === "forgot-password") {
      const mail = email.parse(b.email);
      rate("forgot:" + mail, 3);
      const origin = storeOrigin(req);
      after(async () => {
        const u = one<{ id: string }>(
          "SELECT id FROM users WHERE email=?",
          mail,
        );
        if (!u) return;
        const code = randomBytes(32).toString("hex");
        run("DELETE FROM resets WHERE expires<=?", Date.now());
        run(
          "INSERT OR REPLACE INTO resets VALUES(?,?,?)",
          digest(code),
          u.id,
          Date.now() + 900000,
        );
        try {
          await deliver(
            mail,
            "Reset your STRIDE password",
            "Use this link within 15 minutes to choose a new password.\n" +
              origin +
              "/reset-password#" +
              code +
              "\nIf you did not request this, ignore this message.",
          );
        } catch {
          run("DELETE FROM resets WHERE digest=?", digest(code));
          console.error("Could not deliver recovery mail");
        }
      });
      return respond();
    }
    if (action === "reset-password") {
      const tokenHash = digest(
        z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .parse(b.code),
      );
      const valid = () =>
        one<{ owner: string }>(
          "SELECT owner FROM resets WHERE digest=? AND expires>?",
          tokenHash,
          Date.now(),
        );
      const msg = "This reset link is invalid or expired. Request another one.";
      check(valid(), msg);
      const salt = randomBytes(16).toString("hex");
      const key = (await hash(
        z.string().min(8).max(128).parse(b.password),
        salt,
        64,
      )) as Buffer;
      atomic(() => {
        const reset = valid();
        check(reset, msg);
        run(
          "UPDATE users SET password=? WHERE id=?",
          salt + ":" + key.toString("hex"),
          reset.owner,
        );
        run("DELETE FROM resets WHERE owner=?", reset.owner);
        run("DELETE FROM sessions WHERE owner=?", reset.owner);
      });
      const response = respond();
      response.cookies.delete("stride");
      return response;
    }
    if (
      ["profile", "address", "delete-address", "signout-others"].includes(
        action,
      )
    ) {
      check(owner && user, "Please sign in first.", 401);
      if (action === "profile")
        run("UPDATE users SET name=? WHERE id=?", text.parse(b.name), owner);
      if (action === "signout-others")
        run("DELETE FROM sessions WHERE owner=? AND token<>?", owner, token);
      if (action === "delete-address")
        check(
          run(
            "DELETE FROM addresses WHERE id=? AND owner=?",
            text.parse(b.id),
            owner,
          ).changes,
          "Address unavailable.",
          404,
        );
      if (action === "address") {
        const a = delivery.parse(b);
        if (b.id)
          check(
            run(
              "UPDATE addresses SET name=?,phone=?,address=?,city=?,pin=? WHERE owner=? AND id=?",
              a.name,
              a.phone,
              a.address,
              a.city,
              a.pin,
              owner,
              text.parse(b.id),
            ).changes,
            "Address unavailable.",
            404,
          );
        else {
          check(
            one<{ n: number }>(
              "SELECT count(*) AS n FROM addresses WHERE owner=?",
              owner,
            ).n < 10,
            "Limit of ten addresses reached.",
          );
          run(
            "INSERT INTO addresses VALUES(?,?,?,?,?,?,?)",
            randomUUID(),
            owner,
            a.name,
            a.phone,
            a.address,
            a.city,
            a.pin,
          );
        }
      }
      return respond();
    }
    if (action === "cancel-order") {
      const id = text.parse(b.id);
      atomic(() => {
        check(
          owner &&
            one(
              "SELECT id FROM orders WHERE id=? AND owner=? AND payment='Unpaid' AND status='Confirmed'",
              id,
              owner,
            ) &&
            release(id),
          "Order unavailable for cancellation.",
          409,
        );
      });
      return respond();
    }
    if (action === "register" || action === "login") {
      const mail = email.parse(b.email),
        pass = z.string().min(8).max(128).parse(b.password);
      rate("auth:" + mail, 10);
      let u = one<User & { password: string; id: string }>(
        "SELECT * FROM users WHERE email=?",
        mail,
      );
      const salt = u?.password.split(":")[0] || randomBytes(16).toString("hex");
      const derived = (await hash(pass, salt, 64)) as Buffer;
      atomic(() => {
        let uid = u?.id;
        if (action === "register") {
          check(!u, "An account already exists. Sign in instead.");
          uid = randomUUID();
          run(
            "INSERT INTO users(id,email,name,password) VALUES(?,?,?,?)",
            uid,
            mail,
            text.parse(b.name),
            salt + ":" + derived.toString("hex"),
          );
        } else
          check(
            u &&
              timingSafeEqual(
                derived,
                Buffer.from(u.password.split(":")[1], "hex"),
              ),
            "Check your email and password.",
            401,
          );
        if (owner && !user) {
          const a = basket(owner),
            s = basket(uid);
          s.wish = [...new Set([...a.wish, ...s.wish])];
          s.cart.push(...a.cart);
          s.saved.push(...a.saved);
          save(uid, s);
          run("UPDATE orders SET owner=? WHERE owner=?", uid, owner);
          run("DELETE FROM baskets WHERE owner=?", owner);
        }
        session(uid);
      });
      return respond();
    }
    if (action === "newsletter" || action === "contact") {
      const mail = email.parse(b.email);
      rate(mail, 8);
      if (action === "newsletter")
        run("INSERT OR IGNORE INTO subscribers VALUES(?)", mail);
      else
        run(
          "INSERT INTO messages(email,body) VALUES(?,?)",
          mail,
          z.string().trim().min(3).max(2000).parse(b.body),
        );
      return respond();
    }
    if (action.startsWith("admin-")) {
      check(user?.admin, "Administrator access required.", 403);
      if (action === "admin-campaigns") {
        const slides = z
          .array(
            z.object({
              id: text,
              title: text.max(14),
              hue: z.number().int().min(0).max(360),
            }),
          )
          .min(1)
          .max(8)
          .parse(b.slides);
        check(
          slides.every((s) => catalog().some((p) => p.id === s.id)),
          "Select published products.",
        );
        atomic(() => {
          run(
            "INSERT OR REPLACE INTO settings VALUES(?,?)",
            b.draft === true ? "draft" : "campaigns",
            JSON.stringify(slides),
          );
          if (b.draft !== true) run("DELETE FROM settings WHERE key='draft'");
        });
      } else if (action === "admin-product") {
        const p = z
          .object({
            id: text.regex(/^[a-z0-9-]+$/),
            name: text,
            brand: text,
            category: text,
            color: text,
            description: z.string().trim().min(1).max(1000),
            price,
            original: price.or(z.literal(0)),
            image: photo,
            gallery: z.array(photo).max(7).optional(),
            fresh: z.boolean(),
            published: z.boolean(),
            stock: z
              .array(z.number().int().min(0).max(9999))
              .length(sizes.length),
          })
          .parse(b);
        check(
          !p.original || p.original >= p.price,
          "Original price must cover the sale price.",
        );
        atomic(() => {
          if (b.create === true)
            check(
              !one("SELECT id FROM products WHERE id=?", p.id),
              "A product already uses this style code.",
              409,
            );
          if (b.previousStock) {
            const current = catalog(true).find((row) => row.id === p.id);
            check(
              current &&
                sizes.every(
                  (size, i) => current.stock[size] === b.previousStock[i],
                ),
              "Stock changed while editing. Reload before saving.",
              409,
            );
          }
          run(
            "INSERT INTO products VALUES(?,?,?,?,?,?,?,?,?,?,?,NULL) ON CONFLICT(id) DO UPDATE SET name=excluded.name,brand=excluded.brand,price=excluded.price,original=excluded.original,category=excluded.category,color=excluded.color,description=excluded.description,image=excluded.image,fresh=excluded.fresh,published=excluded.published",
            p.id,
            p.name,
            p.brand,
            p.price,
            p.original,
            p.category,
            p.color,
            p.description,
            p.image,
            +p.fresh,
            +p.published,
          );
          if (p.gallery) {
            run("DELETE FROM product_photos WHERE product=?", p.id);
            p.gallery.forEach((src, i) =>
              run("INSERT INTO product_photos VALUES(?,?,?)", p.id, i, src),
            );
          }
          sizes.forEach((s, i) =>
            run(
              "INSERT INTO inventory VALUES(?,?,?) ON CONFLICT(product,size) DO UPDATE SET qty=excluded.qty",
              p.id,
              s,
              p.stock[i],
            ),
          );
        });
      } else if (action === "admin-order") {
        atomic(() => {
          const id = text.parse(b.id);
          if (b.status === "Cancelled")
            check(release(id), "Cannot cancel this order.");
          else {
            const i = statuses.indexOf(b.status);
            check(
              i > 0 &&
                run(
                  "UPDATE orders SET status=? WHERE id=? AND status=?",
                  b.status,
                  id,
                  statuses[i - 1],
                ).changes,
              "Invalid status change.",
            );
          }
        });
      } else if (action === "admin-message")
        run(
          "UPDATE messages SET status='Closed' WHERE id=?",
          z.number().parse(b.id),
        );
      else if (action === "admin-asset") {
        atomic(() => {
          const id = text.parse(b.id),
            a = one<{ product: string }>(
              "SELECT product FROM assets WHERE id=? AND status='Review'",
              id,
            );
          check(a, "Asset is not awaiting review.");
          if (b.approve === true)
            run(
              "UPDATE products SET model=? WHERE id=?",
              "/api/assets/" + id,
              a.product,
            );
          run(
            "UPDATE assets SET status=? WHERE id=?",
            b.approve === true ? "Approved" : "Rejected",
            id,
          );
        });
      } else throw new Problem("Unknown action.", 404);
      return respond();
    }
    if (action === "review") {
      check(user && owner, "Sign in to review this pair.", 401);
      check(
        one(
          "SELECT 1 FROM orders,json_each(items) item WHERE owner=? AND status='Delivered' AND json_extract(item.value,'$.id')=?",
          owner,
          text.parse(b.id),
        ),
        "Only delivered purchases can be reviewed.",
      );
      run(
        "INSERT OR REPLACE INTO reviews VALUES(?,?,?,?)",
        b.id,
        owner,
        z.number().int().min(1).max(5).parse(b.stars),
        text.max(500).parse(b.body),
      );
      return respond();
    }
    if (!owner) {
      owner = "guest-" + randomUUID();
      session(owner);
    }
    const uid = owner;
    if (action === "checkout") {
      expire();
      const detail = delivery
        .extend({
          email,
          method: z.enum(["cod", "razorpay"]),
          total: z.number().int().min(1).max(100000000),
        })
        .parse(b);
      const id = randomUUID(),
        pay = detail.method === "razorpay";
      check(!pay || online, "Test payments are not configured.", 503);
      const total = atomic(() => {
        const state = basket(uid),
          items = validate(state);
        check(items.length, "Your bag is empty.");
        const total = items.reduce((n, l) => n + l.price * l.qty, 0);
        check(
          total === detail.total,
          "Prices changed. Refresh and review your bag.",
        );
        for (const l of items)
          check(
            run(
              "UPDATE inventory SET qty=qty-? WHERE product=? AND size=? AND qty>=?",
              l.qty,
              l.id,
              l.size,
              l.qty,
            ).changes,
            "Insufficient stock.",
          );
        run(
          "INSERT INTO orders(id,owner,total,items,address,email,status,payment) VALUES(?,?,?,?,?,?,?,?)",
          id,
          uid,
          total,
          JSON.stringify(items),
          [
            detail.name,
            detail.address,
            detail.city,
            detail.pin,
            detail.phone,
          ].join(", "),
          detail.email,
          pay ? "Pending" : "Confirmed",
          pay ? "Pending" : "Unpaid",
        );
        save(uid, { ...state, cart: [] });
        return total;
      });
      if (pay) {
        try {
          const options = await provider(id, total);
          run("UPDATE orders SET provider=? WHERE id=?", options.order_id, id);
          return respond({ id, options });
        } catch {
          atomic(() => {
            if (release(id)) {
              const s = basket(uid);
              const items: Line[] = JSON.parse(
                one<{ items: string }>(
                  "SELECT items FROM orders WHERE id=?",
                  id,
                ).items,
              );
              s.cart.push(...items.map((l) => line.parse(l)));
              save(uid, s);
            }
          });
          throw new Problem(
            "Payment unavailable. Try the demo delivery option.",
            503,
          );
        }
      }
      after(async () => {
        try {
          await deliver(
            detail.email,
            "STRIDE demo order " + id.slice(0, 8),
            "Your demo order is confirmed. Total ₹" +
              total +
              ". Payment is unpaid. No physical shipment will be sent.",
          );
        } catch {
          console.error("Could not deliver order notification");
        }
      });
      return respond({ id });
    }
    const state = atomic(() => {
      const s = basket(uid);
      if (action === "wish") {
        const id = text.parse(b.id);
        check(
          catalog().some((p) => p.id === id),
          "Unavailable product.",
        );
        s.wish = s.wish.includes(id)
          ? s.wish.filter((x) => x !== id)
          : [...s.wish, id];
      } else if (action === "save") {
        s.saved = [design.parse(b), ...s.saved].slice(0, 20);
      } else if (action === "add") {
        const item = line.parse(b);
        const prev = s.cart.find(
          (l) =>
            !item.design &&
            !l.design &&
            item.id === l.id &&
            item.size === l.size,
        );
        if (prev) prev.qty += item.qty;
        else s.cart.push(item);
        check(s.cart.length <= 40, "Bag limit reached.");
        validate(s);
      } else if (action === "quantity") {
        const index = z.number().int().nonnegative().parse(b.index),
          qty = z.number().int().min(0).max(100).parse(b.qty);
        check(s.cart[index]?.id === b.id, "Refresh your bag.");
        if (qty) {
          s.cart[index].qty = qty;
          validate(s);
        } else s.cart.splice(index, 1);
      } else throw new Problem("Unknown action.", 404);
      save(uid, s);
      return s;
    });
    return respond({ state });
  } catch (e) {
    if (e instanceof Problem)
      return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return NextResponse.json(
        { error: "Check the information provided." },
        { status: 400 },
      );
    console.error(e);
    return NextResponse.json(
      { error: "Unable to save changes." },
      { status: 500 },
    );
  }
}
