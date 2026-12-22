// Adapted from Magic UI's Marquee, MIT. CSS replaces Tailwind utilities.
import type { ComponentPropsWithoutRef } from "react";
import { clsx } from "clsx";
export function Marquee({
  className,
  reverse = false,
  pauseOnHover = false,
  children,
  repeat = 4,
  ...props
}: ComponentPropsWithoutRef<"div"> & {
  reverse?: boolean;
  pauseOnHover?: boolean;
  repeat?: number;
}) {
  const repeatCount = Math.max(0, Math.floor(repeat));
  return (
    <div
      {...props}
      className={clsx("marquee", className, { pauseOnHover, reverse })}
    >
      {Array.from({ length: repeatCount }, (_, i) => (
        <div key={i} inert={i > 0} aria-hidden={i > 0 || undefined}>
          {children}
        </div>
      ))}
    </div>
  );
}
