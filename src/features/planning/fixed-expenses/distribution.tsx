"use client";

import { useState } from "react";
import { PatrimonyChart } from "@/features/accounts/patrimony-chart";
import { Surface } from "@/components/surface";

type Entry = { id: string; name: string; category: string; categoryId: string; balance: bigint };

export function Distribution({ entries, total, currency }: { entries: Entry[]; total: bigint; currency: "ARS" | "USD" }) {
  const [byCategory, setByCategory] = useState(false);
  const groups = new Map<string, { id: string; name: string; balance: bigint }>();
  for (const entry of entries) {
    const id = byCategory ? entry.categoryId : entry.id;
    const balance = (groups.get(id)?.balance ?? 0n) + entry.balance;
    groups.set(id, { id, name: byCategory ? entry.category : entry.name, balance });
  }
  const sorted = [...groups.values()].sort((a, b) => a.balance > b.balance ? -1 : a.balance < b.balance ? 1 : a.name.localeCompare(b.name));
  const slices = [];
  let accumulated = 0n;
  for (const entry of sorted) {
    const startBp = total ? Number(accumulated * 10000n / total) : 0;
    accumulated += entry.balance;
    slices.push({ ...entry, startBp, endBp: total ? Number(accumulated * 10000n / total) : 0 });
  }
  return <Surface className="summary-activity min-w-0 p-5 sm:p-6">
    <h2 className="mb-4 text-lg">Distribución mensual</h2>
    <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Agrupar gastos">
      {[false, true].map(grouped => <button key={String(grouped)} type="button" aria-pressed={byCategory === grouped}
        onClick={() => setByCategory(grouped)}
        className="min-h-11 rounded-full border border-[var(--line)] px-4 text-sm aria-pressed:border-[var(--accent-line)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--action)]">
        {grouped ? "Por categoría" : "Por gasto"}
      </button>)}
    </div>
    <PatrimonyChart key={String(byCategory)} summary={{ currency, total, slices, negativeCount: 0 }}
      caption="Total mensual previsto" centerAmount={total} showCenterSign={false}
      legendLabel="Distribución de los gastos fijos" emptyMessage="Sin gastos previstos para este mes." />
  </Surface>;
}
