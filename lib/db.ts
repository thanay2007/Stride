import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import pg, { type PoolClient } from "pg";
import { Pool as NeonPool } from "@neondatabase/serverless";
import {
  migration1,
  migration2,
  migration3,
  migration4,
  migration5,
} from "./schema";
import type { Product, User, State, Order, Campaign } from "./model";

export const root = process.env.STRIDE_DATA || ".data";
mkdirSync(root, { recursive: true });
const connectionString =
  process.env.STRIDE_FIXTURES === "1" ? "" : process.env.DATABASE_URL;
export const postgres = !!connectionString;
const globalDb = globalThis as typeof globalThis & { stridePool?: pg.Pool };
// Run-STRIDE sets STRIDE_DB_WEBSOCKET=1 to use Postgres over port 443.
const overWebSocket = process.env.STRIDE_DB_WEBSOCKET === "1";
const pool = connectionString
  ? (globalDb.stridePool ??
    (overWebSocket
      ? (new NeonPool({
          connectionString,
          max: 8,
          connectionTimeoutMillis: 15000,
          idleTimeoutMillis: 30000,
        }) as unknown as pg.Pool)
      : new pg.Pool({
          connectionString: connectionString.replace(
            "sslmode=require",
            "sslmode=verify-full",
          ),
          max: 8,
          connectionTimeoutMillis: 10000,
          idleTimeoutMillis: 30000,
          allowExitOnIdle: true,
        })))
  : null;
if (pool && !globalDb.stridePool) {
  pool.on("error", (error) => {
    console.error("Idle Postgres connection failed:", databaseError(error));
  });
  globalDb.stridePool = pool;
}

function databaseError(error: unknown) {
  // Node's WebSocket can reject with an ErrorEvent instead of an Error.
  if (
    error instanceof Event &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return new Error(`Postgres WebSocket connection failed: ${error.message}`, {
      cause: error,
    });
  }
  return error;
}
const local = pool ? null : new DatabaseSync(root + "/stride.db");
if (local) {
  local.exec(
    "PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE",
  );
  try {
    const version = Number(
      local.prepare("PRAGMA user_version").get()?.user_version,
    );
    if (version < 1) local.exec(migration1);
    if (version < 2) local.exec(migration2);
    if (version < 3) {
      local.exec(migration3);
      // Retire only the old built-in illustrations, preserving order history and edited records.
      if (version > 0 && !process.env.STRIDE_FIXTURES)
        local.exec(
          "UPDATE products SET published=0 WHERE image='/'||id||'.webp' AND id IN ('chicago','air-max','volt','force','rose','samba','gazelle','speedcat','530','kayano','studio')",
        );
    }
    if (version < 4) local.exec(migration4);
    if (version < 5) local.exec(migration5);
    local.exec("COMMIT");
  } catch (e) {
    local.exec("ROLLBACK");
    throw e;
  }
}
const tx = new AsyncLocalStorage<PoolClient | "sqlite">();
let waiting = Promise.resolve();
export async function atomic<T>(
  work: () => Promise<T>,
  scope = "catalog",
): Promise<T> {
  if (tx.getStore()) return work();
  if (pool) {
    const client = await pool.connect().catch((error: unknown) => {
      throw databaseError(error);
    });
    let discard = false;
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [scope]);
      const result = await tx.run(client, work);
      await client.query("COMMIT");
      return result;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {
        discard = true;
      });
      throw databaseError(e);
    } finally {
      client.release(discard);
    }
  }
  const prev = waiting;
  let unlock!: () => void;
  waiting = new Promise<void>((ok) => {
    unlock = ok;
  });
  await prev;
  try {
    local!.exec("BEGIN IMMEDIATE");
    const result = await tx.run("sqlite", work);
    local!.exec("COMMIT");
    return result;
  } catch (e) {
    local!.exec("ROLLBACK");
    throw e;
  } finally {
    unlock();
  }
}
async function query(q: string, args: SQLInputValue[], read: boolean) {
  const client = tx.getStore();
  if (pool) {
    let i = 0;
    try {
      const result = await (
        client && client !== "sqlite" ? client : pool
      ).query(
        q.replace(/\?/g, () => "$" + ++i),
        args,
      );
      return { rows: result.rows, changes: result.rowCount || 0 };
    } catch (error) {
      throw databaseError(error);
    }
  }
  if (!client) await waiting;
  const stmt = local!.prepare(q);
  return read
    ? { rows: stmt.all(...args), changes: 0 }
    : { rows: [], changes: stmt.run(...args).changes };
}
export async function run(q: string, ...args: SQLInputValue[]) {
  return query(q, args, false);
}
export async function all<T>(
  q: string,
  ...args: SQLInputValue[]
): Promise<T[]> {
  return (await query(q, args, true)).rows.map(
    (row) =>
      Object.fromEntries(
        Object.entries(row).map(([k, v]) => [
          k,
          v instanceof Date ? v.toISOString() : v,
        ]),
      ) as T,
  );
}
export async function one<T>(q: string, ...args: SQLInputValue[]) {
  return (await all<T>(q, ...args))[0];
}
export async function setting<T>(key: string, fallback: T): Promise<T> {
  const row = await one<{ data: string }>(
    "SELECT data FROM settings WHERE key=?",
    key,
  );
  return row ? JSON.parse(row.data) : fallback;
}
export async function putSetting(key: string, value: unknown) {
  await run(
    "INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data",
    key,
    JSON.stringify(value),
  );
}
export async function catalog(admin = false) {
  const inventory = postgres
    ? "json_object_agg(size,qty)::text"
    : "json_group_object(size,qty)";
  const photos = postgres
    ? "json_agg(src ORDER BY position)::text"
    : "json_group_array(src ORDER BY position)";
  const rows = await all<
    Product & { levels: string; photos: string; region: string | null }
  >(
    `
 SELECT p.*, (SELECT ${inventory} FROM inventory WHERE product=p.id) AS levels,
 (SELECT ${photos} FROM product_photos WHERE product=p.id) AS photos,
 (SELECT kind FROM assets WHERE '/api/assets/'||id=p.model) AS kind
 FROM products p WHERE published=1 OR ?=1 ORDER BY p.rowid`,
    +admin,
  );
  return rows.map(({ levels, photos, region, ...p }) => ({
    ...p,
    region: region ? JSON.parse(region) : null,
    gallery: JSON.parse(photos || "[]") as string[],
    stock: JSON.parse(levels || "{}") as Product["stock"],
  })) as Product[];
}
export async function identity(token: string) {
  if (!token) return { owner: undefined, user: null };
  const data = await one<User & { owner: string }>(
    "SELECT s.owner,u.name,u.email,u.admin FROM sessions s LEFT JOIN users u ON u.id=s.owner WHERE s.token=? AND s.expires>?",
    token,
    Date.now(),
  );
  return {
    owner: data?.owner,
    user: data?.email
      ? { email: data.email, name: data.name, admin: data.admin }
      : null,
  };
}
export async function basket(owner?: string): Promise<State> {
  const row =
    owner &&
    (await one<{ data: string }>(
      "SELECT data FROM baskets WHERE owner=?",
      owner,
    ));
  return row ? JSON.parse(row.data) : { cart: [], wish: [], saved: [] };
}
export async function save(owner: string, state: State) {
  await run(
    "INSERT INTO baskets VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET data=excluded.data",
    owner,
    JSON.stringify(state),
  );
}
export async function listOrders(owner?: string, admin = false) {
  if (!owner && !admin) return [];
  return (
    await all<Omit<Order, "items"> & { items: string }>(
      "SELECT id,total,items,address,email,status,payment,created,shipping,billing,discount,coupon,tracking FROM orders WHERE owner=? OR ?=1 ORDER BY rowid DESC",
      owner || "",
      +admin,
    )
  ).map((o) => ({ ...o, items: JSON.parse(o.items) })) as Order[];
}
export function slides() {
  return setting<Campaign[]>("campaigns", []);
}
export const orderLines = postgres
  ? "jsonb_array_elements(items::jsonb)"
  : "json_each(items)";
export const itemField = (field: "id" | "image") =>
  postgres
    ? `item.value->>'${field}'`
    : `json_extract(item.value,'$.${field}')`;
