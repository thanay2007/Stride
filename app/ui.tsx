import type { ReactNode } from "react";

/* ---------- Shared building blocks ---------- */
const good = ["Approved", "Paid", "Delivered", "Live", "Active", "Closed"];
const bad = ["Failed", "Rejected", "Cancelled", "Refunded", "Unpaid"];
const waiting = ["Review", "Queued", "Pending", "Draft", "Open", "Confirmed"];
export function Badge({ status, label }: { status: string; label?: string }) {
  const tone =
    status === "None"
      ? "none"
      : good.includes(status)
        ? "good"
        : bad.includes(status)
          ? "bad"
          : waiting.includes(status)
            ? "wait"
            : "busy";
  return (
    <span className={"badge " + tone}>
      {tone === "busy" && <i className="dot" />}
      {label || status}
    </span>
  );
}
export function Card({
  title,
  note,
  actions,
  children,
  className = "",
}: {
  title?: ReactNode;
  note?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section className={"card " + className}>
      {(title || actions) && (
        <div className="cardHead">
          <div>
            {title && <h3>{title}</h3>}
            {note && <p>{note}</p>}
          </div>
          {actions && <div className="cardActions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
