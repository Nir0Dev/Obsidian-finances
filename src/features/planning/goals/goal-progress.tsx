const percentage = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });
export const progress = (saved: bigint, target: bigint) => Number(saved * 10000n / target) / 100;

export function GoalProgress({ value, label, color = "var(--action)" }: { value: number; label: string; color?: string }) {
  return <div className="mt-3 flex items-center gap-3">
    <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--line)]" role="progressbar"
      aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
        style={{ width: value + "%", backgroundColor: color }} />
    </div>
    <span aria-hidden="true" className="text-sm font-medium tabular-nums">{percentage.format(value)} %</span>
  </div>;
}
