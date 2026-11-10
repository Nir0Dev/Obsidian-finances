import Link from "next/link";

export function Brand() {
  return (
    <Link aria-label="Obsidian Finances, inicio" className="inline-flex items-center gap-3 text-sm font-semibold tracking-[-0.02em] text-white" href="/">
      <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-md border border-white/25 bg-white/5 text-lg leading-none">✦</span>
      <span>Obsidian <span className="font-normal text-[var(--muted)]">Finances</span></span>
    </Link>
  );
}
