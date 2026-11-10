import type { ReactNode } from "react";

export function Surface({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-[var(--line)] bg-[var(--panel)] ${className}`}>{children}</div>;
}
