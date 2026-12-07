import type { ReactNode } from "react";

export function Surface({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`surface rounded-xl bg-[var(--panel)] ${className}`}>{children}</div>;
}
