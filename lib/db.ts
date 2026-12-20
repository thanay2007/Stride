import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { migration1, migration2 } from "./schema";
import { seed, campaigns } from "./seed";
import {
  sizes,
  type Product,
  type User,
  type State,
  type Order,
  type Campaign,
} from "./model";
export const root = process.env.STRIDE_DATA || ".data";
mkdirSync(root, { recursive: true });
const db = new DatabaseSync(root + "/stride.db");
db.exec(
  "PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;",
);
export function run(q: string, ...args: SQLInputValue[]) {
  return db.prepare(q).run(...args);
}
export function all<T>(q: string, ...args: SQLInputValue[]) {
  return db
    .prepare(q)
    .all(...args)
    .map((x) => ({ ...x }) as T);
}
export function one<T>(q: string, ...args: SQLInputValue[]) {
  return all<T>(q, ...args)[0];
}
export function atomic<T>(work: () => T) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = work();
    db.exec("COMMIT");
    return value;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
atomic(() => {
  if (one<{ user_version: number }>("PRAGMA user_version").user_version) return;
  db.exec(migration1);
  seed.forEach(
    ([id, brand, name, price, original, category, color, desc], i) => {
      run(
        "INSERT INTO products VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        id,
        name,
        brand,
        price,
        original,
        category,
        color,
        desc,
        "/" + id + ".webp",
        Number(i < 5),
        1,
        id === "studio" ? "/studio.glb" : null,
      );
      for (const size of sizes)
        run("INSERT INTO inventory VALUES(?,?,?)", id, size, (i + size) % 9);
    },
  );
  run("INSERT INTO settings VALUES('campaigns',?)", JSON.stringify(campaigns));
});
atomic(() => {
  if (one<{ user_version: number }>("PRAGMA user_version").user_version === 1)
    db.exec(migration2);
});
export function catalog(admin = false) {
  return all<Product & { levels: string; photos: string }>(
    `SELECT p.*,
(SELECT json_group_object(size,qty) FROM inventory WHERE product=p.id) AS levels,
(SELECT json_group_array(src ORDER BY position) FROM product_photos WHERE product=p.id) AS photos,
(SELECT round(avg(stars),1) FROM reviews WHERE product=p.id) AS rating,
(SELECT count(*) FROM reviews WHERE product=p.id) AS reviews
FROM products p WHERE published=1 OR ? ORDER BY rowid`,
    Number(admin),
  ).map(({ levels, photos, ...p }) => ({
    ...p,
    gallery: JSON.parse(photos),
    model:
      p.model ??
      (p.id === "chicago" && p.image === "/chicago.webp"
        ? "/chicago.glb"
        : null),
    stock: JSON.parse(levels),
  }));
}
export function identity(token: string) {
  const owner = one<{ owner: string }>(
    "SELECT owner FROM sessions WHERE token=? AND expires>?",
    token,
    Date.now(),
  )?.owner;
  const user = owner
    ? one<User>("SELECT name,email,admin FROM users WHERE id=?", owner) || null
    : null;
  return { owner, user };
}
export function basket(owner?: string): State {
  return (
    JSON.parse(
      one<{ data: string }>(
        "SELECT data FROM baskets WHERE owner=?",
        owner || "",
      )?.data || "null",
    ) || { cart: [], wish: [], saved: [] }
  );
}
export function save(owner: string, state: State) {
  run(
    "INSERT OR REPLACE INTO baskets VALUES(?,?)",
    owner,
    JSON.stringify(state),
  );
}
export function listOrders(owner?: string, admin = false) {
  return all<Order & { items: string }>(
    "SELECT id,total,items,address,email,status,payment,created FROM orders WHERE owner=? OR ? ORDER BY rowid DESC",
    owner || "",
    Number(admin),
  ).map((o) => ({ ...o, items: JSON.parse(o.items) }));
}
export function slides(): Campaign[] {
  return JSON.parse(
    one<{ data: string }>("SELECT data FROM settings WHERE key='campaigns'")
      .data,
  );
}
