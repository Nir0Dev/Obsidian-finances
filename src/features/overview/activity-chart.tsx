"use client";

import { useState } from "react";
import { PatrimonyChart } from "../accounts/patrimony-chart";
import type { CategoryExpense, CurrencySummary } from "@/features/overview/dashboard";

const colors = ["#818cf8", "#c084fc", "#38bdf8", "#2dd4bf", "#fbbf24", "#fb923c", "#f472b6", "#a3e635"];

export function ActivityChart({ summary, expenses, incomes }: {
  summary: CurrencySummary;
  expenses: CategoryExpense[];
  incomes: CategoryExpense[];
}) {
  const [mode, setMode] = useState("activity");
  return <div className="mt-4">
    <div className="activity-view-switch" role="group" aria-label="Distribución de la actividad">
      {([{ value: "activity", label: "Totales" }, { value: "expenses", label: "En qué gastaste" }, { value: "incomes", label: "De dónde vino" }]).map(view =>
        <button type="button" key={view.value} aria-pressed={mode === view.value}
          onClick={() => setMode(view.value)}>{view.label}</button>)}
    </div>
    {mode === "activity" ? <ActivityDistribution currency={summary.currency}
      entries={[
        { id: "income", name: "Ingresos", amount: summary.income, color: "var(--positive)" },
        { id: "expense", name: "Egresos", amount: summary.expense, color: "var(--negative)" },
      ]} caption="Resultado del mes" centerAmount={summary.income - summary.expense} label="Ingresos y egresos" />
      : <ActivityDistribution key={mode} currency={summary.currency}
          caption={mode === "expenses" ? "Egresos del mes" : "Ingresos del mes"}
          label={mode === "expenses" ? "En qué gastaste" : "De dónde vino"}
          entries={(mode === "expenses" ? expenses : incomes).map((item, index) => ({ ...item, color: colors[index % colors.length] }))} />}
  </div>;
}

function ActivityDistribution({ currency, entries, caption, centerAmount, label }: {
  currency: string;
  entries: { id: string; name: string; amount: bigint; color: string }[];
  caption: string;
  centerAmount?: bigint;
  label: string;
}) {
  const total = entries.reduce((sum, item) => sum + item.amount, 0n);
  let accumulated = 0n;
  const slices = [];
  for (const item of entries) {
    if (item.amount <= 0n) continue;
    const startBp = total ? Number(accumulated * 10000n / total) : 0;
    accumulated += item.amount;
    const endBp = total ? Number(accumulated * 10000n / total) : 0;
    slices.push({ ...item, balance: item.amount, startBp, endBp });
  }
  return <PatrimonyChart summary={{ currency, total, negativeCount: 0, slices }}
    caption={caption} centerAmount={centerAmount ?? total} legendLabel={label}
    sliceColors={slices.map(slice => slice.color)} emptyMessage="Sin movimientos para esta vista." />;
}
