import { signature } from "@/lib/payments";
import { run } from "@/lib/db";
export async function POST(req: Request) {
  const body = await req.text();
  if (!signature(body, req.headers.get("x-razorpay-signature") || ""))
    return new Response(null, { status: 401 });
  const event = JSON.parse(body);
  const p = event.payload?.payment?.entity;
  if (
    event.event === "payment.captured" &&
    p?.captured === true &&
    p.currency === "INR" &&
    p.order_id
  ) {
    run(
      "UPDATE orders SET payment='Paid',status=CASE WHEN status='Pending' THEN 'Confirmed' ELSE 'Needs refund' END WHERE provider=? AND payment='Pending' AND total*100=?",
      p.order_id,
      p.amount,
    );
  }
  return Response.json({ received: true });
}
