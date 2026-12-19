"use client";

import { useRouter } from "next/navigation";

const monthLabel = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });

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
  const year = Number(value.slice(0, 4));
  const labels = new Set([
    ...months.map(month => month.label),
    ...Array.from({ length: 12 }, (_, month) => monthLabel.format(new Date(Date.UTC(year, month, 15)))),
  ]);

  return (
    <div className="dashboard-month-field">
      <span className="dashboard-month-sizer" aria-hidden="true">
        {[...labels].map(label => <span key={label}>{label}</span>)}
      </span>
      <select
        key={value}
        aria-label="Elegir mes"
        name="mes"
        defaultValue={value}
        onChange={(event) => router.push("/dashboard?mes=" + encodeURIComponent(event.currentTarget.value) + "&moneda=" + currency, { scroll: false })}
        className="rounded-full border border-[var(--line)] bg-[var(--panel)]"
      >
        {months.map(month => <option key={month.value} value={month.value}>{month.label}</option>)}
      </select>
    </div>
  );
}
