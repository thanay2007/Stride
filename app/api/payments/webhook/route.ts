import { signature, expire } from "@/lib/payments";
import { atomic, run, one } from "@/lib/db";
export async function POST(req: Request) {
  const body = await req.text();
  if (!signature(body, req.headers.get("x-razorpay-signature") || ""))
    return new Response(null, { status: 401 });
  const event = JSON.parse(body);
  const p = event.payload?.payment?.entity;
  const refund = event.payload?.refund?.entity;
  await expire();
  await atomic(async () => {
    if (
      event.event === "payment.captured" &&
      p?.captured === true &&
      p.currency === "INR" &&
      p.order_id &&
      p.id &&
      Number.isSafeInteger(p.amount)
    ) {
      const matched = await run(
        "UPDATE orders SET payment='Paid',payment_id=?,status=CASE WHEN status='Pending' THEN 'Confirmed' ELSE 'Needs refund' END WHERE provider=? AND payment='Pending' AND total*100=?",
        p.id,
        p.order_id,
        p.amount,
      );
      if (matched.changes)
        await run(
          "INSERT INTO events(id,kind,reference) VALUES(?,'capture',?) ON CONFLICT(id) DO NOTHING",
          p.id,
          p.order_id,
        );
    } else if (
      event.event === "refund.processed" &&
      refund?.id &&
      refund.currency === "INR" &&
      refund.payment_id &&
      Number.isSafeInteger(refund.amount)
    ) {
      const order = await one<{ id: string; total: number }>(
        "SELECT id,total FROM orders WHERE payment_id=? AND payment='Paid'",
        refund.payment_id,
      );
      if (order) {
        await run(
          "INSERT INTO events(id,kind,reference) VALUES(?,'refund',?) ON CONFLICT(id) DO NOTHING",
          refund.id,
          order.id,
        );
        if (order.total * 100 === refund.amount)
          await run(
            "UPDATE orders SET payment='Refunded',status='Refunded' WHERE id=?",
            order.id,
          );
      }
    }
  });
  return Response.json({ received: true });
}
