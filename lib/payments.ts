import { createHmac, timingSafeEqual } from "node:crypto";
import { postgres, run, all, atomic, one } from "./db";
import type { Line } from "./model";
const key = process.env.RAZORPAY_KEY_ID,
  secret = process.env.RAZORPAY_KEY_SECRET;
export const online = !!(
  key?.startsWith("rzp_test_") &&
  secret &&
  process.env.RAZORPAY_WEBHOOK_SECRET
);
export async function provider(id: string, total: number) {
  if (!online) throw Error("Unavailable");
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization:
        "Basic " + Buffer.from(key + ":" + secret).toString("base64"),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ amount: total * 100, currency: "INR", receipt: id }),
    signal: AbortSignal.timeout(12000),
  });
  const data = await res.json();
  if (!res.ok || !data.id || data.amount !== total * 100)
    throw Error("Provider refused order");
  return {
    key,
    order_id: data.id as string,
    amount: data.amount,
    currency: "INR",
  };
}
export function signature(body: string, sig: string) {
  if (!online || !/^[a-f0-9]{64}$/.test(sig)) return false;
  return timingSafeEqual(
    Buffer.from(sig, "hex"),
    createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(body)
      .digest(),
  );
}
export async function release(id: string) {
  const order = await one<{ items: string }>(
    "SELECT items FROM orders WHERE id=? AND status IN ('Pending','Confirmed') AND payment IN ('Pending','Unpaid')",
    id,
  );
  if (!order) return false;
  for (const l of JSON.parse(order.items) as Line[])
    await run(
      "UPDATE inventory SET qty=qty+? WHERE product=? AND size=?",
      l.qty,
      l.id,
      l.size,
    );
  await run("UPDATE orders SET status='Cancelled' WHERE id=?", id);
  return true;
}
export async function expire() {
  const stale = postgres
    ? "now()-interval '20 minutes'"
    : "datetime('now','-20 minutes')";
  const rows = await all<{ id: string }>(
    "SELECT id FROM orders WHERE status='Pending' AND created<" + stale,
  );
  if (rows.length)
    await atomic(async () => {
      for (const o of rows) await release(o.id);
    });
}
export function checkoutSignature(order: string, id: string, sig: string) {
  return (
    online &&
    /^[a-f0-9]{64}$/.test(sig) &&
    timingSafeEqual(
      Buffer.from(sig, "hex"),
      createHmac("sha256", secret!)
        .update(order + "|" + id)
        .digest(),
    )
  );
}
export function retryOptions(order_id: string, total: number) {
  return { key, order_id, amount: total * 100, currency: "INR" };
}
