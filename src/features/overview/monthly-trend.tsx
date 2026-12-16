import { decimalToCents, formatMoney } from "@/lib/money";
import type { listBalanceMovements } from "@/features/movements/transactions/transactions";

export function MonthlyTrend({ movements, currency, month, now }: {
  movements: Awaited<ReturnType<typeof listBalanceMovements>>;
  currency: string;
  now: Date;
  month: { from: string; to: string; label: string };
}) {
  const start = Date.parse(month.from);
  const end = Date.parse(month.to);
  const day = 86_400_000;
  const daily = Array<bigint>((end - start) / day).fill(0n);
  let days = Math.min(daily.length, Math.floor((now.getTime() - start) / day) + 1);
  let hasActivity = false;
  for (const movement of movements) {
    if (movement.currency_code !== currency || movement.kind === "transfer") continue;
    const time = Date.parse(movement.occurred_at);
    if (!(time >= start && time < end)) continue;
    const index = Math.floor((time - start) / day);
    const amount = decimalToCents(movement.amount);
    daily[index] += movement.kind === "income" ? amount : -amount;
    days = Math.max(days, index + 1);
    hasActivity = true;
  }
  if (!hasActivity) return null;

  const values = [0n];
  for (const delta of daily.slice(0, days)) values.push(values[values.length - 1] + delta);
  const min = values.reduce((a, b) => a < b ? a : b);
  const max = values.reduce((a, b) => a > b ? a : b);
  const points = values.map((value, i) => {
    const y = max === min ? 36 : 66 - 60 * Number(value - min) / Number(max - min);
    return `${i * 300 / days},${y}`;
  }).join(" ");

  return (
    <figure>
      <svg viewBox="0 0 300 72" preserveAspectRatio="none" role="img"
        aria-label={`Resultado acumulado de ${month.label}, mínimo ${formatMoney(min, currency)}, máximo ${formatMoney(max, currency)}`}>
        <defs>
          <linearGradient id="net-fill" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#38bdf8" stopOpacity=".38" />
            <stop offset="1" stopColor="#38bdf8" stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points={`0,72 ${points} 300,72`} fill="url(#net-fill)" />
        <polyline points={points} stroke="#70dcff" strokeWidth="2.5" strokeLinejoin="round" fill="none" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption>Resultado acumulado · {month.label}</figcaption>
    </figure>
  );
}
