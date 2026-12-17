"use client";

import { useRouter } from "next/navigation";

export function DashboardMonthSelect({
  value,
  months,
  currency = "ARS",
}: {
  value: string;
  currency?: "ARS" | "USD";
  months: readonly { value: string; label: string }[];
}) {
  const router = useRouter();

  return (
    <select
      key={value}
      aria-label="Elegir mes"
      name="mes"
      defaultValue={value}
      onChange={(event) => router.push(`/dashboard?mes=${encodeURIComponent(event.currentTarget.value)}&moneda=${currency}`, { scroll: false })}
      className="min-h-12 min-w-0 flex-1 rounded-md border border-[var(--line)] bg-[var(--panel)] px-3 text-sm text-[var(--ink)] sm:w-52 sm:flex-none"
    >
      {months.map((month) => <option key={month.value} value={month.value}>{month.label}</option>)}
    </select>
  );
}
