import { NextRequest, NextResponse, after } from "next/server";
import { createHash } from "node:crypto";
import { deliver, storeOrigin } from "@/lib/mail";
import { existsSync } from "node:fs";
import { stockx, importProduct, PacketError } from "@/lib/packet";
import {
  defaultStickers,
  enabledStickers,
  photoVersion,
  homeDefault,
  type Product,
  type Offer,
  type Design,
} from "@/lib/model";
import { checkoutSignature, retryOptions } from "@/lib/payments";
import { root, setting, putSetting, orderLines, itemField } from "@/lib/db";
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import {
  all,
  atomic,
  basket,
  catalog,
  identity,
  one,
  run,
  save,
} from "@/lib/db";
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
// Local demo admin. Override with STRIDE_ADMIN_USER / STRIDE_ADMIN_PASSWORD in
// .env.local, and set STRIDE_ADMIN_PASSWORD=off before putting the store online.
const builtInAdminEmail = "admin@stride.local";
const adminUser = () =>
  (process.env.STRIDE_ADMIN_USER || "admin").trim().toLowerCase();
const adminPassword = () => process.env.STRIDE_ADMIN_PASSWORD ?? "Admin@1234";
const isBuiltInAdmin = (login: unknown) =>
  adminPassword() !== "off" &&
  adminPassword() !== "" &&
  typeof login === "string" &&
  [adminUser(), builtInAdminEmail].includes(login.trim().toLowerCase());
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
  .max(1500)
  .refine(
    (src) =>
      /^\/api\/photos\/[a-f0-9]{64}$/.test(src) ||
      /^https:\/\/images\.stockx\.com\/(?:images|360)\//.test(src) ||
      (/^\/[a-z0-9-]+\.webp$/.test(src) && existsSync("public" + src)),
  );
const point = z.tuple([z.number(), z.number(), z.number()]);
const region = z.object({
  mesh: text,
  point,
  normal: point,
  width: z.number().positive().max(1000),
});
const sticker = z.enum(defaultStickers);
const email = z.string().trim().email().max(200).toLowerCase();
const color = z.string().regex(/^#[a-f0-9]{6}$/i);
const design = z.object({
  text: z.string().regex(/^[a-zA-Z0-9 ]{0,10}$/),
  symbol: z.enum(["", "★", "⚡", "♥"]),
  tint: color,
  ink: color,
  version: text,
  product: text.optional(),
  sticker: sticker.optional(),
  scale: z.number().min(0.5).max(1).optional(),
  angle: z.number().min(-15).max(15).optional(),
  font: z.enum(["Italic", "Block", "Serif"]).optional(),
  region: region.optional(),
  x: z.number().min(0).max(1).optional(),
  y: z.number().min(0).max(1).optional(),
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
async function rate(bucket: string, limit: number) {
  await run("DELETE FROM limits WHERE expires<?", Date.now());
  await run(
    "INSERT INTO limits VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=limits.attempts+1",
    bucket,
    Date.now() + 60000,
  );
  check(
    (
      await one<{ attempts: number }>(
        "SELECT attempts FROM limits WHERE bucket=?",
        bucket,
      )
    ).attempts <= limit,
    "Try again in a minute.",
    429,
  );
}
function checkDesign(d: Design, p: Product | undefined, active: string[]) {
  if (d.version === photoVersion) {
    // Photo studio prints work on every catalogue product.
    check(p && d.product === p.id, "Design unavailable. Reopen this shoe.");
    check(
      !d.sticker || active.includes(d.sticker),
      "That sticker is no longer available.",
    );
    delete d.region;
    return;
  }
  delete d.x;
  delete d.y;
  check(
    p?.model &&
      (d.product || "studio") === p.id &&
      (p.id === "studio"
        ? d.version === "studio-v1"
        : p.model === d.version && !!p.region),
    "Design unavailable. Reopen this shoe in Studio.",
  );
  check(
    !d.sticker || active.includes(d.sticker),
    "That sticker is no longer available.",
  );
  if (p.region) {
    check(
      !d.region || JSON.stringify(d.region) === JSON.stringify(p.region),
      "The print area changed. Reopen Studio.",
    );
    d.region = p.region;
  } else delete d.region;
}
async function validate(state: State) {
  const active = enabledStickers(await setting<string[]>("stickersOff", []));
  const products = await catalog(),
    counts = new Map<string, number>();
  return state.cart.map((l) => {
    const p = products.find((p) => p.id === l.id);
    check(p, "Remove unavailable items from your bag.");
    if (l.design) checkDesign(l.design, p, active);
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
    let { owner, user } = await identity(token);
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
    async function session(uid: string) {
      newToken = randomBytes(32).toString("hex");
      await run(
        "DELETE FROM sessions WHERE token=? OR expires<?",
        token,
        Date.now(),
      );
      await run(
        "INSERT INTO sessions VALUES(?,?,?)",
        newToken,
        uid,
        Date.now() + 2592000000,
      );
    }
    if (action === "logout") {
      await run("DELETE FROM sessions WHERE token=?", token);
      const r = respond();
      r.cookies.delete("stride");
      return r;
    }
    if (action === "forgot-password") {
      const mail = email.parse(b.email);
      await rate("forgot:" + mail, 3);
      const origin = storeOrigin(req);
      after(async () => {
        const u = await one<{ id: string }>(
          "SELECT id FROM users WHERE email=?",
          mail,
        );
        if (!u) return;
        const code = randomBytes(32).toString("hex");
        await run("DELETE FROM resets WHERE expires<=?", Date.now());
        await run(
          "INSERT INTO resets VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET digest=excluded.digest,expires=excluded.expires",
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
          await run("DELETE FROM resets WHERE digest=?", digest(code));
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
      const valid = async () =>
        await one<{ owner: string }>(
          "SELECT owner FROM resets WHERE digest=? AND expires>?",
          tokenHash,
          Date.now(),
        );
      const msg = "This reset link is invalid or expired. Request another one.";
      check(await valid(), msg);
      const salt = randomBytes(16).toString("hex");
      const key = (await hash(
        z.string().min(8).max(128).parse(b.password),
        salt,
        64,
      )) as Buffer;
      await atomic(async () => {
        const reset = await valid();
        check(reset, msg);
        await run(
          "UPDATE users SET password=? WHERE id=?",
          salt + ":" + key.toString("hex"),
          reset.owner,
        );
        await run("DELETE FROM resets WHERE owner=?", reset.owner);
        await run("DELETE FROM sessions WHERE owner=?", reset.owner);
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
        await run(
          "UPDATE users SET name=? WHERE id=?",
          text.parse(b.name),
          owner,
        );
      if (action === "signout-others")
        await run(
          "DELETE FROM sessions WHERE owner=? AND token<>?",
          owner,
          token,
        );
      if (action === "delete-address")
        check(
          (
            await run(
              "DELETE FROM addresses WHERE id=? AND owner=?",
              text.parse(b.id),
              owner,
            )
          ).changes,
          "Address unavailable.",
          404,
        );
      if (action === "address") {
        const a = delivery.parse(b);
        if (b.id)
          check(
            (
              await run(
                "UPDATE addresses SET name=?,phone=?,address=?,city=?,pin=? WHERE owner=? AND id=?",
                a.name,
                a.phone,
                a.address,
                a.city,
                a.pin,
                owner,
                text.parse(b.id),
              )
            ).changes,
            "Address unavailable.",
            404,
          );
        else {
          check(
            (
              await one<{ n: number }>(
                "SELECT count(*) AS n FROM addresses WHERE owner=?",
                owner,
              )
            ).n < 10,
            "Limit of ten addresses reached.",
          );
          await run(
            "INSERT INTO addresses(id,owner,name,phone,address,city,pin) VALUES(?,?,?,?,?,?,?)",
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
      await atomic(async () => {
        check(
          owner &&
            (await one(
              "SELECT id FROM orders WHERE id=? AND owner=? AND payment='Unpaid' AND status='Confirmed'",
              id,
              owner,
            )) &&
            (await release(id)),
          "Order unavailable for cancellation.",
          409,
        );
      });
      return respond();
    }
    if (action === "login" && isBuiltInAdmin(b.email)) {
      // Built-in local admin (see README). The password is compared against the
      // configured value; the stored account only carries a hash of it.
      const pass = z.string().min(1).max(128).parse(b.password);
      await rate("auth:" + builtInAdminEmail, 10);
      const expected = createHash("sha256").update(adminPassword()).digest();
      check(
        timingSafeEqual(createHash("sha256").update(pass).digest(), expected),
        "Check your username and password.",
        401,
      );
      await atomic(async () => {
        const salt = randomBytes(16).toString("hex");
        const stored =
          salt + ":" + ((await hash(pass, salt, 64)) as Buffer).toString("hex");
        let uid = (
          await one<{ id: string }>(
            "SELECT id FROM users WHERE email=?",
            builtInAdminEmail,
          )
        )?.id;
        if (uid)
          await run(
            "UPDATE users SET admin=1,password=? WHERE id=?",
            stored,
            uid,
          );
        else {
          uid = randomUUID();
          await run(
            "INSERT INTO users(id,email,name,password,admin) VALUES(?,?,?,?,1)",
            uid,
            builtInAdminEmail,
            "Admin",
            stored,
          );
        }
        await session(uid);
      });
      return respond();
    }
    if (action === "register" || action === "login") {
      const mail = email.parse(b.email),
        pass = z.string().min(8).max(128).parse(b.password);
      await rate("auth:" + mail, 10);
      let u = await one<User & { password: string; id: string }>(
        "SELECT * FROM users WHERE email=?",
        mail,
      );
      const salt = u?.password.split(":")[0] || randomBytes(16).toString("hex");
      const derived = (await hash(pass, salt, 64)) as Buffer;
      await atomic(async () => {
        let uid = u?.id;
        if (action === "register") {
          check(!u, "An account already exists. Sign in instead.");
          uid = randomUUID();
          await run(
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
          const a = await basket(owner),
            s = await basket(uid);
          s.wish = [...new Set([...a.wish, ...s.wish])];
          s.cart.push(...a.cart);
          s.saved.push(...a.saved);
          await save(uid, s);
          await run("UPDATE orders SET owner=? WHERE owner=?", uid, owner);
          await run("DELETE FROM baskets WHERE owner=?", owner);
        }
        await session(uid);
      });
      return respond();
    }
    if (action === "newsletter" || action === "contact") {
      const mail = email.parse(b.email);
      await rate(mail, 8);
      if (action === "newsletter")
        await run(
          "INSERT INTO subscribers VALUES(?) ON CONFLICT(email) DO NOTHING",
          mail,
        );
      else
        await run(
          "INSERT INTO messages(email,body) VALUES(?,?)",
          mail,
          z.string().trim().min(3).max(2000).parse(b.body),
        );
      return respond();
    }
    if (action.startsWith("admin-")) {
      check(user?.admin, "Administrator access required.", 403);
      if (action === "admin-search" || action === "admin-detail") {
        await rate("packet:" + owner, 10);
        if (action === "admin-search")
          return respond({
            matches: await stockx.searchProducts(text.parse(b.query)),
          });
        const product = await stockx.getProduct(z.string().uuid().parse(b.id));
        await putSetting("packet:" + owner, product);
        return respond({ product });
      }
      if (action === "admin-import") {
        const p = await setting<Awaited<
          ReturnType<typeof stockx.getProduct>
        > | null>("packet:" + owner, null);
        check(
          p && p.external === b.id,
          "Preview the product before importing.",
        );
        await importProduct(
          p,
          price.parse(b.price),
          false,
          z.number().int().min(0).max(p.gallery.length).parse(b.photo),
        );
      } else if (action === "admin-region") {
        const id = text.parse(b.id);
        check(
          (
            await run(
              "UPDATE products SET region=? WHERE id=? AND model=?",
              b.region ? JSON.stringify(region.parse(b.region)) : null,
              id,
              text.parse(b.version),
            )
          ).changes,
          "Model has changed. Refresh first.",
        );
      } else if (action === "admin-stickers") {
        const on = z
          .array(sticker)
          .max(defaultStickers.length)
          .parse(b.stickers);
        await putSetting(
          "stickersOff",
          defaultStickers.filter((k) => !on.includes(k)),
        );
      } else if (action === "admin-sale") {
        const ids = z.array(text).min(1).max(200).parse(b.ids);
        const pct = z.number().int().min(0).max(90).parse(b.percent);
        await atomic(async () => {
          const products = await catalog(true);
          for (const id of new Set(ids)) {
            const p = products.find((p) => p.id === id);
            check(p, "Unknown product.");
            const regular = p.original || p.price;
            await run(
              "UPDATE products SET price=?,original=? WHERE id=?",
              Math.max(1, Math.round((regular * (100 - pct)) / 100)),
              pct ? regular : 0,
              id,
            );
          }
        });
      } else if (action === "admin-coupon") {
        const code = z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z0-9-]{3,20}$/)
          .parse(b.code);
        await run(
          "INSERT INTO offers VALUES(?,?,?,?) ON CONFLICT(code) DO UPDATE SET percent=excluded.percent,minimum=excluded.minimum,active=excluded.active",
          code,
          z.number().int().min(1).max(90).parse(b.percent),
          z.number().int().min(0).max(1000000).parse(b.minimum),
          +z.boolean().parse(b.active),
        );
      } else if (action === "admin-job") {
        const retry = b.retry === true;
        check(
          (
            await run(
              retry
                ? "UPDATE assets SET status='Queued',detail='Retry requested' WHERE id=? AND status IN ('Failed','Cancelled')"
                : "UPDATE assets SET status='Cancelled',detail='Cancelled by operator' WHERE id=? AND status='Queued'",
              text.parse(b.id),
            )
          ).changes,
          "Job status changed.",
        );
      } else if (action === "admin-campaigns") {
        const slides = z
          .array(
            z.object({
              id: text,
              title: text.max(14),
              hue: z.number().int().min(0).max(360),
              custom: z.boolean().optional(),
            }),
          )
          .min(1)
          .max(8)
          .parse(b.slides);
        const live = (await catalog()).map((p) => p.id);
        const home = b.home
          ? z
              .object({
                featured: z.array(text).max(12),
                heading: text.max(38),
                story: z.string().max(100),
                banner: z.string().trim().max(100),
                sections: z.array(z.enum(homeDefault.sections)).max(6),
              })
              .parse(b.home)
          : null;
        if (home)
          check(
            home.featured.every((id) => live.includes(id)) &&
              (!home.story || live.includes(home.story)),
            "Choose live products.",
          );
        check(
          slides.every((s) => live.includes(s.id)),
          "Select published products.",
        );
        await atomic(async () => {
          await run(
            "INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data",
            b.draft === true ? "draft" : "campaigns",
            JSON.stringify(slides),
          );
          if (home)
            await putSetting(b.draft === true ? "draftHome" : "homepage", home);
          if (b.draft !== true)
            await run(
              "DELETE FROM settings WHERE key IN ('draft','draftHome')",
            );
        });
      } else if (action === "admin-product") {
        const p = z
          .object({
            id: text.regex(/^[a-z0-9-]+$/),
            name: text,
            brand: text,
            category: text,
            color: text,
            description: z.string().trim().min(1).max(8000),
            sku: text.optional(),
            fit: z.enum(["men", "women", "unisex"]).optional(),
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
        await atomic(async () => {
          if (b.create === true)
            check(
              !(await one("SELECT id FROM products WHERE id=?", p.id)),
              "A product already uses this style code.",
              409,
            );
          if (b.previousStock) {
            const current = (await catalog(true)).find(
              (row) => row.id === p.id,
            );
            check(
              current &&
                sizes.every(
                  (size, i) => current.stock[size] === b.previousStock[i],
                ),
              "Stock changed while editing. Reload before saving.",
              409,
            );
          }
          await run(
            "INSERT INTO products(id,name,brand,price,original,category,color,description,image,fresh,published,sku,fit) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,brand=excluded.brand,price=excluded.price,original=excluded.original,category=excluded.category,color=excluded.color,description=excluded.description,image=excluded.image,fresh=excluded.fresh,published=excluded.published,sku=excluded.sku,fit=excluded.fit",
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
            p.sku || p.id,
            p.fit || "unisex",
          );
          if (b.generate === true && p.image.startsWith("/api/photos/")) {
            const id = randomUUID();
            const generated = await run(
              "INSERT INTO media(id,bytes) SELECT ?,bytes FROM media WHERE id=?",
              id,
              "draft-" + p.image.slice(12),
            );
            if (generated.changes)
              await run(
                "INSERT INTO assets(id,product,status,detail,kind) VALUES(?,?,'Review','Single photo · depth and reverse side estimated.','Estimate')",
                id,
                p.id,
              );
          }
          if (p.gallery) {
            await run("DELETE FROM product_photos WHERE product=?", p.id);
            if (p.gallery.length)
              await run(
                "INSERT INTO product_photos VALUES " +
                  p.gallery.map(() => "(?,?,?)").join(","),
                ...p.gallery.flatMap((src, i) => [p.id, i, src]),
              );
          }
          await run(
            "INSERT INTO inventory VALUES " +
              sizes.map(() => "(?,?,?)").join(",") +
              " ON CONFLICT(product,size) DO UPDATE SET qty=excluded.qty",
            ...sizes.flatMap((size, i) => [p.id, size, p.stock[i]]),
          );
        });
      } else if (action === "admin-tracking") {
        check(
          (
            await run(
              "UPDATE orders SET tracking=? WHERE id=? AND status IN ('Packed','Shipped','Delivered')",
              text.parse(b.tracking),
              text.parse(b.id),
            )
          ).changes,
          "Pack the order before adding tracking.",
        );
      } else if (action === "admin-order") {
        await atomic(async () => {
          const id = text.parse(b.id);
          if (b.status === "Cancelled")
            check(await release(id), "Cannot cancel this order.");
          else {
            const i = statuses.indexOf(b.status);
            check(
              i > 0 &&
                (
                  await run(
                    "UPDATE orders SET status=? WHERE id=? AND status=?",
                    b.status,
                    id,
                    statuses[i - 1],
                  )
                ).changes,
              "Invalid status change.",
            );
          }
        });
      } else if (action === "admin-message")
        await run(
          "UPDATE messages SET status='Closed' WHERE id=?",
          z.number().parse(b.id),
        );
      else if (action === "admin-asset") {
        await atomic(async () => {
          const id = text.parse(b.id),
            a = await one<{ product: string; kind: string }>(
              "SELECT product,kind FROM assets WHERE id=? AND status='Review'",
              id,
            );
          check(a, "Asset is not awaiting review.");
          if (b.approve === true) {
            await run(
              "UPDATE products SET model=?,region=NULL WHERE id=?",
              "/api/assets/" + id,
              a.product,
            );
            // A full 3D build supersedes the pair's rough single-photo estimate.
            if (a.kind === "Spin")
              await run(
                "UPDATE assets SET status='Rejected' WHERE product=? AND kind='Estimate' AND status='Review'",
                a.product,
              );
          }
          await run(
            "UPDATE assets SET status=? WHERE id=?",
            b.approve === true ? "Approved" : "Rejected",
            id,
          );
        });
      } else if (action === "admin-asset-approve-all") {
        // Approve every finished 360° reconstruction awaiting review. When a
        // product has several, the newest one becomes its model.
        b.id = await atomic(async () => {
          const ready = await all<{ id: string; product: string }>(
            "SELECT id,product FROM assets WHERE status='Review' AND kind='Spin' ORDER BY rowid",
          );
          for (const a of ready) {
            await run(
              "UPDATE products SET model=?,region=NULL WHERE id=?",
              "/api/assets/" + a.id,
              a.product,
            );
            await run("UPDATE assets SET status='Approved' WHERE id=?", a.id);
            await run(
              "UPDATE assets SET status='Rejected' WHERE product=? AND kind='Estimate' AND status='Review'",
              a.product,
            );
          }
          return ready.length + " 3D models";
        });
      } else if (action === "admin-asset-dismiss-estimates") {
        const old = await all<{ id: string }>(
          "SELECT id FROM assets WHERE kind='Estimate' AND status='Review'",
        );
        await run(
          "UPDATE assets SET status='Rejected' WHERE kind='Estimate' AND status='Review'",
        );
        b.id = old.length + " photo estimates";
      } else throw new Problem("Unknown action.", 404);
      await run(
        "INSERT INTO audit(actor,action,target) VALUES(?,?,?)",
        user.email,
        action,
        String(b.id ?? b.code ?? b.ids ?? "").slice(0, 500),
      );
      return respond();
    }
    if (action === "coupon") {
      const offer = await one<Offer>(
        "SELECT * FROM offers WHERE active=1 AND code=?",
        text.parse(b.code).toUpperCase(),
      );
      check(offer, "Code is unavailable.");
      return respond({ offer });
    }
    if (action === "payment-retry" || action === "payment-verify") {
      check(owner && online, "Payment unavailable.");
      await expire();
      const o = await one<{
        provider: string;
        total: number;
        status: string;
        payment: string;
      }>(
        "SELECT provider,total,status,payment FROM orders WHERE id=? AND owner=?",
        text.parse(b.id),
        owner,
      );
      check(o?.provider, "Order unavailable.", 404);
      if (action === "payment-retry") {
        check(
          o.status === "Pending" && o.payment === "Pending",
          "Reservation is no longer active.",
        );
        return respond({
          id: b.id,
          options: retryOptions(o.provider, o.total),
        });
      }
      check(
        checkoutSignature(
          o.provider,
          text.parse(b.razorpay_payment_id),
          text.parse(b.razorpay_signature),
        ),
        "Could not verify payment.",
        401,
      );
      return respond({ verified: true });
    }
    if (!owner) {
      owner = "guest-" + randomUUID();
      await session(owner);
    }
    const uid = owner;
    if (action === "checkout") {
      await expire();
      const detail = delivery
        .extend({
          email,
          coupon: z.string().trim().max(20).optional(),
          express: z.boolean().default(false),
          billing: z.string().trim().max(300).optional(),
          method: z.enum(["cod", "razorpay"]),
          total: z.number().int().min(1).max(100000000),
        })
        .parse(b);
      const id = randomUUID(),
        pay = detail.method === "razorpay";
      check(!pay || online, "Test payments are not configured.", 503);
      const total = await atomic(async () => {
        const state = await basket(uid),
          items = await validate(state);
        check(items.length, "Your bag is empty.");
        const subtotal = items.reduce((n, l) => n + l.price * l.qty, 0);
        const offer = detail.coupon
          ? await one<Offer>(
              "SELECT * FROM offers WHERE active=1 AND code=?",
              detail.coupon,
            )
          : null;
        check(
          !detail.coupon || (offer && subtotal >= offer.minimum),
          "Coupon not valid for this order.",
        );
        const discount = offer
          ? Math.floor((subtotal * offer.percent) / 100)
          : 0;
        const shipping = detail.express ? 199 : 0;
        const total = subtotal - discount + shipping;
        check(
          total === detail.total,
          "Prices changed. Refresh and review your bag.",
        );
        for (const l of items)
          check(
            (
              await run(
                "UPDATE inventory SET qty=qty-? WHERE product=? AND size=? AND qty>=?",
                l.qty,
                l.id,
                l.size,
                l.qty,
              )
            ).changes,
            "Insufficient stock.",
          );
        await run(
          "INSERT INTO orders(id,owner,total,items,address,email,status,payment,shipping,billing,discount,coupon) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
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
          shipping,
          detail.billing || null,
          discount,
          offer?.code || null,
        );
        await save(uid, { ...state, cart: [] });
        return total;
      });
      if (pay) {
        try {
          const options = await provider(id, total);
          await run(
            "UPDATE orders SET provider=? WHERE id=?",
            options.order_id,
            id,
          );
          return respond({ id, options });
        } catch {
          await atomic(async () => {
            if (await release(id)) {
              const s = await basket(uid);
              const items: Line[] = JSON.parse(
                (
                  await one<{ items: string }>(
                    "SELECT items FROM orders WHERE id=?",
                    id,
                  )
                ).items,
              );
              s.cart.push(...items.map((l) => line.parse(l)));
              await save(uid, s);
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
    const state = await atomic(async () => {
      const s = await basket(uid);
      if (action === "wish") {
        const id = text.parse(b.id);
        check(
          (await catalog()).some((p) => p.id === id),
          "Unavailable product.",
        );
        s.wish = s.wish.includes(id)
          ? s.wish.filter((x) => x !== id)
          : [...s.wish, id];
      } else if (action === "save") {
        const d = design.parse(b);
        checkDesign(
          d,
          (await catalog()).find((p) => p.id === (d.product || "studio")),
          enabledStickers(await setting<string[]>("stickersOff", [])),
        );
        s.saved = [d, ...s.saved].slice(0, 20);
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
        await validate(s);
      } else if (action === "quantity") {
        const index = z.number().int().nonnegative().parse(b.index),
          qty = z.number().int().min(0).max(100).parse(b.qty);
        check(s.cart[index]?.id === b.id, "Refresh your bag.");
        if (qty) {
          s.cart[index].qty = qty;
          await validate(s);
        } else s.cart.splice(index, 1);
      } else throw new Problem("Unknown action.", 404);
      await save(uid, s);
      return s;
    });
    return respond({ state });
  } catch (e) {
    if (e instanceof PacketError)
      return NextResponse.json({ error: e.message }, { status: 422 });
    if (e && typeof e === "object" && "code" in e && String(e.code) === "23505")
      return NextResponse.json(
        { error: "This entry already exists. Check the SKU or email." },
        { status: 409 },
      );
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
