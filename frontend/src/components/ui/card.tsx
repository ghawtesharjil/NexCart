import type { HTMLAttributes } from "react";

export function Card({
  children,
  className = "",
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-3xl border border-border/80 bg-surface-raised shadow-[0_8px_28px_-20px_rgba(25,38,30,0.32)] ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
