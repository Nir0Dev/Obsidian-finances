import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { Suspense } from "react";
import { Surface } from "@/components/surface";
import { RetryLoad } from "@/components/retry-load";
import { decimalToCents, formatMoney } from "@/lib/money";
import { listOwnAccounts } from "@/features/accounts/accounts";
import { listGoals, localDay, type Goal } from "@/features/planning/planning";
import { iconChipBackground, isIconChoice } from "@/features/settings/appearance";
import { SettingsIcon } from "@/features/settings/settings-icon";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { GoalProgress, progress } from "./goal-progress";
import { PlanForm } from "../plan-form";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
type AccountChoice = { id: string; name: string; currency: string; kind?: string; icon?: string | null; icon_color?: string | null };

const sorts = { fecha: "Fecha objetivo", avance: "Mayor avance", nombre: "Nombre" } as const;
const dateFormat = new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeZone: "UTC" });
export default function GoalsPage({ searchParams }: { searchParams: SearchParams }) {
  return <div className="mx-auto max-w-6xl">
    <Suspense fallback={<><h1 className="text-2xl sm:text-3xl">Objetivos</h1><p role="status">Cargando objetivos…</p></>}>
      <Goals searchParams={searchParams} />
    </Suspense>
  </div>;
}

async function Goals({ searchParams }: { searchParams: SearchParams }) {
  const { userId } = await auth.protect();
  const client = createServerSupabaseClient();
  const [params, data] = await Promise.all([
    searchParams,
    Promise.all([listGoals(client, userId), listOwnAccounts(client, userId)]).catch(() => null),
  ]);
  if (!data) return <>
    <h1 className="text-2xl sm:text-3xl">Objetivos</h1>
    <div className="mt-6" role="alert">No pudimos cargar tus objetivos.<br /><RetryLoad /></div>
  </>;

  const [goals, accounts] = data;
  const choices = accounts.filter(account => account.kind !== "credit").map(account => ({
    id: account.id, name: account.name, currency: account.currency_code, kind: account.kind, icon: account.icon, icon_color: account.icon_color,
  }));
  const today = localDay();
  const sort = params.orden === "avance" || params.orden === "nombre" ? params.orden : "fecha";
  const items = goals.map(goal => {
    const saved = decimalToCents(goal.saved);
    const target = decimalToCents(goal.amount);
    return { goal, saved, target, done: saved === target };
  });
  const completed = items.filter(item => item.done).length;
  const showCompleted = params.estado === "completados" || (params.estado !== "activos" && completed === items.length && completed > 0);
  const visible = items.filter(item => item.done === showCompleted);
  if (sort === "nombre") visible.sort((a, b) => a.goal.name.localeCompare(b.goal.name, "es-AR"));
  if (sort === "avance") visible.sort((a, b) => {
    const difference = b.saved * a.target - a.saved * b.target;
    return difference > 0n ? 1 : difference < 0n ? -1 : 0;
  });
  const href = (done: boolean, order: string) => "/dashboard/goals?estado=" + (done ? "completados" : "activos") + "&orden=" + order;

  return <>
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--line)] pb-5">
      <h1 className="text-2xl sm:text-3xl">Objetivos</h1>
      <PlanForm plan="goal" action="create" accounts={choices} />
    </header>
    {items.length === 0 ? <Surface className="mt-6 p-6">
      <h2 className="text-lg">Todavía no tenés objetivos</h2>
      <p className="mt-2 text-sm text-[var(--muted)]">Creá tu primera meta de ahorro para empezar a registrar aportes.</p>
    </Surface> : <>
      <Surface className="mt-6 p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-medium">Resumen de ahorro</h2>
          <p className="text-sm text-[var(--muted)]"><strong className="text-[var(--ink)]">{completed} de {items.length}</strong> completados</p>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
          {(["ARS", "USD"] as const).map(currency => {
            const totals = items.filter(item => item.goal.currency_code === currency)
              .reduce((total, item) => ({ saved: total.saved + item.saved, target: total.target + item.target }), { saved: 0n, target: 0n });
            if (!totals.target) return null;
            return <div key={currency} className="min-w-0 rounded-xl border border-[var(--line)] p-4">
              <h3 className="text-xs font-medium text-[var(--muted)]">{currency}</h3>
              <dl className="mt-2 grid grid-cols-2 gap-3 [overflow-wrap:anywhere]">
                <div><dt className="text-xs text-[var(--muted)]">Total ahorrado</dt><dd className="text-lg metric-display tabular-nums">{formatMoney(totals.saved, currency)}</dd></div>
                <div><dt className="text-xs text-[var(--muted)]">Por alcanzar</dt><dd className="text-lg metric-display tabular-nums">{formatMoney(totals.target - totals.saved, currency)}</dd></div>
              </dl>
              <GoalProgress value={progress(totals.saved, totals.target)} label={`Avance total en ${currency}`} />
            </div>;
          })}
        </div>
      </Surface>
      <div className="my-5 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Estado de objetivos" className="flex flex-wrap gap-2">
          {[false, true].map(done => <Link key={String(done)} href={href(done, sort)} scroll={false}
            aria-current={done === showCompleted ? "page" : undefined}
            className={`rounded-lg border px-3 py-2 text-sm ${done === showCompleted ? "border-[var(--action)] text-[var(--action)]" : "border-[var(--line)] text-[var(--muted)]"}`}>
            {done ? `Completados (${completed})` : `Activos (${items.length - completed})`}
          </Link>)}
        </nav>
        <details key={sort} className="relative">
          <summary className="button-secondary cursor-pointer list-none">Ordenar <span aria-hidden="true">▾</span></summary>
          <div className="absolute right-0 top-full z-40 mt-2 w-44 rounded-lg border border-[var(--line)] bg-[var(--panel)] p-1 shadow-lg">
            {Object.entries(sorts).map(([value, label]) => <Link key={value} href={href(showCompleted, value)} scroll={false}
              aria-current={sort === value ? "true" : undefined}
              className={`block rounded px-3 py-2 text-sm hover:bg-[var(--raised)] ${sort === value ? "text-[var(--action)]" : ""}`}>{label}</Link>)}
          </div>
        </details>
      </div>
      {visible.length ? <div className="grid gap-4 md:grid-cols-2">
        {visible.map(({ goal, saved, target }) => <GoalCard key={goal.id} goal={goal} saved={saved} target={target} today={today} accounts={choices} />)}
      </div> : <Surface className="p-5 text-sm text-[var(--muted)]">No hay objetivos {showCompleted ? "completados" : "activos"}.</Surface>}
    </>}
  </>;
}

function GoalCard({ goal, saved, target, today, accounts }: {
  goal: Goal; saved: bigint; target: bigint; today: string; accounts: AccountChoice[];
}) {
  const remaining = target - saved;
  const account = accounts.find(item => item.id === goal.account_id);
  const date = goal.target_date;
  const days = date ? (Date.parse(date) - Date.parse(today)) / 86400000 : null;
  const months = date && days !== null && days > 0
    ? BigInt((Number(date.slice(0, 4)) - Number(today.slice(0, 4))) * 12 + Number(date.slice(5, 7)) - Number(today.slice(5, 7)) + 1)
    : 0n;
  const money = (amount: bigint) => formatMoney(amount, goal.currency_code);

  return <Surface className="flex min-w-0 flex-col p-5 sm:p-6">
    <div className="flex items-start gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg" style={{ color: goal.icon_color, backgroundColor: iconChipBackground(goal.icon_color) }}>
        <SettingsIcon name={isIconChoice(goal.icon) ? goal.icon : "piggy-bank"} className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-lg leading-snug [overflow-wrap:anywhere]">{goal.name}</h2>
        <p className="text-xs text-[var(--muted)]">{account ? `Reserva en ${account.name}` : "Independiente"} · {goal.currency_code}</p>
      </div>
      <details className="relative">
        <summary aria-label={`Acciones de ${goal.name}`} className="grid size-11 cursor-pointer list-none place-items-center rounded-lg text-xl hover:bg-[var(--raised)]">⋯</summary>
        <div className="absolute right-0 top-full z-40 mt-2 w-40 rounded-lg border border-[var(--line)] bg-[var(--panel)] p-1 shadow-lg">
          <PlanForm plan="goal" item={goal} action="edit" accounts={accounts} menuItem />
          <PlanForm plan="goal" item={goal} action="delete" menuItem />
        </div>
      </details>
    </div>
    <p className="mt-4 text-2xl metric-display tabular-nums [overflow-wrap:anywhere]">{money(saved)}</p>
    <p className="text-sm tabular-nums text-[var(--muted)]">de {money(target)}</p>
    <GoalProgress value={progress(saved, target)} label={`Avance de ${goal.name}`} color={remaining ? goal.icon_color : "var(--positive)"} />
    <div className="mt-4 flex-1 space-y-1 text-sm">
      {remaining ? <p className="tabular-nums">Faltan {money(remaining)}</p> : <p className="font-medium text-[var(--positive)]">Objetivo alcanzado</p>}
      {date && <p className={remaining && days !== null && days < 0 ? "text-[var(--negative)]" : "text-[var(--muted)]"}>
        <time dateTime={date}>{dateFormat.format(new Date(date))}</time>
        {remaining > 0n && days !== null && (days < 0 ? " · Fecha vencida" : days === 0 ? " · Vence hoy" : days <= 30 ? <span style={{ color: "light-dark(#915900, #eda100)" }}> · Fecha próxima</span> : null)}
      </p>}
      {remaining > 0n && months > 0n && <p className="tabular-nums text-[var(--muted)]">
        {money((remaining + months - 1n) / months)} por mes para llegar a tiempo
      </p>}
    </div>
    {remaining > 0n && <div className="mt-4"><PlanForm plan="goal" item={goal} action="contribute" /></div>}
  </Surface>;
}
