import Link from "next/link";
import { decimalToCents, formatMoney } from "@/lib/money";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { listFixedExpenses, listGoals, localDay, nextFixedExpense } from "@/features/planning/planning";
import { GoalProgress, progress } from "@/features/planning/goals/goal-progress";

const card = "surface min-w-0 rounded-xl bg-[var(--panel)] p-5 transition-colors hover:border-[var(--accent-line)] hover:bg-[var(--raised)] sm:p-6";
const dateFormat = new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeZone: "UTC" });

export async function PlanningPreview({ userId, now }: { userId: string; now: Date }) {
  const client = createServerSupabaseClient();
  const today = localDay(now);
  const [expenses, goals] = await Promise.all([
    listFixedExpenses(client, userId, today).catch(() => null),
    listGoals(client, userId).catch(() => null),
  ]);
  const upcoming = expenses && nextFixedExpense(expenses, today);
  const pending = goals?.filter(goal => decimalToCents(goal.saved) < decimalToCents(goal.amount));
  const days = upcoming ? (Date.parse(upcoming.due) - Date.parse(today)) / 86400000 : 0;

  return <div className="overview-planning-cards grid min-w-0 gap-4 md:grid-cols-2">
    <Link href="/dashboard/fixed-expenses" className={card}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-medium">Próximo gasto fijo</h2>
        <span aria-hidden="true" className="text-xl text-[var(--action)]">→</span>
      </div>
      {upcoming ? <>
        <p className="mt-3 text-sm font-medium text-[var(--action)]">
          {days === 0 ? "Vence hoy" : days === 1 ? "Vence mañana" : `Vence en ${days} días`}
        </p>
        <time dateTime={upcoming.due} className="mt-1 block text-xl font-medium">{dateFormat.format(new Date(upcoming.due))}</time>
        <p className="mt-3 text-sm text-[var(--muted)] [overflow-wrap:anywhere]">{upcoming.name}</p>
        <p className="text-lg metric-display tabular-nums [overflow-wrap:anywhere]">{formatMoney(decimalToCents(upcoming.amount), upcoming.currency)}</p>
      </> : <p className="mt-3 text-sm text-[var(--muted)]">
        {expenses ? "No hay vencimientos próximos." : "No pudimos cargar el próximo vencimiento."}
      </p>}
    </Link>
    <Link href="/dashboard/goals?estado=activos" className={card}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-medium">Objetivos pendientes{pending?.length ? ` (${pending.length})` : ""}</h2>
        <span aria-hidden="true" className="text-xl text-[var(--action)]">→</span>
      </div>
      {pending?.length ? <ul className="mt-3 space-y-3">
        {pending.slice(0, 3).map(goal => <li key={goal.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-3 text-sm [&>div]:mt-0">
          <span className="truncate" title={goal.name}>{goal.name}</span>
          <GoalProgress label={`Avance de ${goal.name}`} value={progress(decimalToCents(goal.saved), decimalToCents(goal.amount))} color={goal.icon_color} />
        </li>)}
      </ul> : <p className="mt-3 text-sm text-[var(--muted)]">
        {pending ? "No tenés objetivos pendientes." : "No pudimos cargar tus objetivos."}
      </p>}
    </Link>
  </div>;
}
