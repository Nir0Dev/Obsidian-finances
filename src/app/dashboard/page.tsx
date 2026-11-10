import { auth } from "@clerk/nextjs/server";
import { Surface } from "@/components/surface";

const movements = [
  { label: "Alquiler", category: "Hogar", date: "08 NOV", amount: "−$ 150.000", income: false },
  { label: "Supermercado", category: "Alimentos", date: "06 NOV", amount: "−$ 38.200", income: false },
  { label: "Ingreso mensual", category: "Ingresos", date: "05 NOV", amount: "+$ 840.000", income: true },
];

const categories = [
  { label: "Hogar", amount: "$ 150.000", percent: 46 },
  { label: "Alimentos", amount: "$ 86.000", percent: 26 },
  { label: "Transporte", amount: "$ 45.400", percent: 14 },
  { label: "Otros", amount: "$ 45.000", percent: 14 },
];

export default async function DashboardPage() {
  await auth.protect();

  return (
    <div className="mx-auto max-w-6xl">
      <header className="flex flex-wrap items-start justify-between gap-5 border-b border-[var(--line)] pb-8">
        <div>
          <p className="eyebrow">TU PANORAMA / NOVIEMBRE 2026</p>
          <h1 className="mt-3 text-3xl font-medium tracking-[-0.045em] text-white sm:text-4xl">Resumen financiero</h1>
          <p className="mt-3 text-sm text-[var(--muted)]">Una lectura simple de tu mes.</p>
        </div>
        <span className="rounded-full border border-[var(--line)] px-3 py-1.5 text-xs text-[var(--muted)]">● Datos de ejemplo</span>
      </header>

      <section aria-labelledby="balance-title" className="grid gap-4 pt-8 lg:grid-cols-[1.3fr_1fr]">
        <Surface className="relative overflow-hidden p-7 sm:p-9">
          <span className="absolute bottom-0 left-0 top-0 w-[2px] bg-white/35" />
          <p id="balance-title" className="text-sm text-[var(--muted)]">Balance disponible</p>
          <p className="mt-4 text-4xl font-medium tracking-[-0.055em] tabular-nums text-white sm:text-5xl">$ 1.284.500</p>
          <p className="mt-4 text-xs text-[var(--subtle)]">ARS · monto ficticio</p>
          <div className="mt-9 border-t border-[var(--line)] pt-5 text-xs text-[var(--muted)]">Tu punto de partida para decidir con calma.</div>
        </Surface>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <Surface className="flex items-center justify-between gap-4 px-6 py-5">
            <div><p className="text-xs text-[var(--muted)]">Ingresos del mes</p><p className="mt-2 text-xl font-medium tabular-nums text-[var(--positive)]">+$ 840.000</p></div>
            <span aria-hidden="true" className="text-xl text-[var(--positive)]">↗</span>
          </Surface>
          <Surface className="flex items-center justify-between gap-4 px-6 py-5">
            <div><p className="text-xs text-[var(--muted)]">Gastos del mes</p><p className="mt-2 text-xl font-medium tabular-nums text-[var(--negative)]">−$ 326.400</p></div>
            <span aria-hidden="true" className="text-xl text-[var(--negative)]">↘</span>
          </Surface>
        </div>
      </section>

      <div className="mt-9 grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
        <section id="movimientos" aria-labelledby="movements-title" className="scroll-mt-8">
          <Surface className="h-full p-6 sm:p-7">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="movements-title" className="text-lg font-medium text-white">Movimientos recientes</h2>
              <span className="text-xs text-[var(--subtle)]">Muestra ilustrativa</span>
            </div>
            <div className="mt-6">
              {movements.map((movement) => (
                <div key={movement.label} className="flex items-center justify-between gap-4 border-t border-[var(--line)] py-4 first:border-t-0">
                  <div className="min-w-0"><p className="truncate text-sm text-white">{movement.label}</p><p className="mt-1 text-xs text-[var(--subtle)]">{movement.category} · {movement.date}</p></div>
                  <span className={`shrink-0 text-sm font-medium tabular-nums ${movement.income ? "text-[var(--positive)]" : "text-[var(--ink)]"}`}>{movement.amount}</span>
                </div>
              ))}
            </div>
          </Surface>
        </section>

        <section id="presupuesto" aria-labelledby="budget-title" className="scroll-mt-8">
          <Surface className="h-full p-6 sm:p-7">
            <h2 id="budget-title" className="text-lg font-medium text-white">Presupuesto del mes</h2>
            <div className="mt-6 flex items-baseline justify-between gap-3"><span className="text-sm text-[var(--muted)]">Utilizado</span><span className="text-sm font-medium tabular-nums text-white">$ 326.400 <span className="text-[var(--subtle)]">/ $ 500.000</span></span></div>
            <div aria-label="65 % del presupuesto utilizado" role="img" className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full w-[65%] rounded-full bg-[var(--ink)]" /></div>
            <p className="mt-3 text-xs text-[var(--subtle)]">Quedan $ 173.600 · valores ficticios</p>
            <div className="mt-7 space-y-4 border-t border-[var(--line)] pt-6">
              {categories.map((category) => (
                <div key={category.label} className="grid grid-cols-[88px_1fr_auto] items-center gap-3 text-xs">
                  <span className="text-[var(--muted)]">{category.label}</span>
                  <div className="h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-white/55" style={{ width: `${category.percent}%` }} /></div>
                  <span className="tabular-nums text-[var(--ink)]">{category.amount}</span>
                </div>
              ))}
            </div>
          </Surface>
        </section>
      </div>
      <p className="mt-8 text-xs text-[var(--subtle)]">Prototipo visual. Sin cuentas, almacenamiento ni conexión bancaria.</p>
    </div>
  );
}
