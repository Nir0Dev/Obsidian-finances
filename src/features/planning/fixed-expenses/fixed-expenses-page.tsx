import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Surface } from "@/components/surface";
import { RetryLoad } from "@/components/retry-load";
import { listOwnAccounts } from "@/features/accounts/accounts";
import { listOwnCategories } from "@/features/categories/categories";
import { centsToDecimal, decimalToCents, formatMoney } from "@/lib/money";
import { convertCents, dollarTypes } from "@/features/exchange/exchange";
import { getDollarType, getQuote } from "@/features/exchange/exchange-server";
import { frequencyNames, listFixedExpenses, localDay, nextFixedExpense } from "@/features/planning/planning";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { PlanForm } from "../plan-form";
import { Distribution } from "./distribution";
import "../../accounts/patrimony.css";
import "../../overview/activity.css";

export default function FixedExpensesPage() {
  return <div className="mx-auto max-w-6xl">
    <h1 className="text-2xl sm:text-3xl">Gastos fijos</h1>
    <Suspense fallback={<p role="status">Cargando gastos fijos…</p>}><Expenses /></Suspense>
  </div>;
}

const dateLabel = (day: string) => day.split("-").reverse().join("/");
const monthLabel = (month: string) => new Date(month).toLocaleDateString("es-AR", {
  month: "long", year: "numeric", timeZone: "UTC",
});

async function Expenses() {
  await connection();
  const { userId } = await auth.protect();
  const now = new Date();
  const today = localDay(now);
  const month = today.slice(0, 8) + "01";
  const client = createServerSupabaseClient();
  const data = await Promise.all([
    listFixedExpenses(client, userId, today), listOwnAccounts(client, userId),
    listOwnCategories(client, userId), getDollarType(client, userId).then(getQuote).catch(() => null),
  ]).catch(() => null);
  if (!data) return <div className="mt-6" role="alert">No pudimos cargar los gastos fijos.<br /><RetryLoad /></div>;
  const [expenses, accounts, categories, quote] = data;
  const accountOptions = accounts.map(a => ({ id: a.id, name: a.name + " · " + a.currency_code, currency: a.currency_code }));
  const categoryOptions = categories.filter(c => c.kind === "expense");
  const current = expenses.flatMap(item => item.current.map(period => ({ ...period, item })));
  const expenseCount = expenses.filter(item => item.current.length > 0).length;
  const byCurrency = { ARS: 0n, USD: 0n };
  const canConvert = !!quote || !current.some(period => period.currency_code === "USD");
  const entries = current.map(period => {
    const amount = decimalToCents(period.amount);
    byCurrency[period.currency_code] += amount;
    return {
      id: period.item.id, name: period.item.name, categoryId: period.item.category_id ?? "none",
      category: categories.find(c => c.id === period.item.category_id)?.name ?? "Sin categoría",
      balance: convertCents(amount, period.currency_code, "ARS", quote?.rate ?? "1"),
    };
  });
  const total = entries.reduce((sum, item) => sum + item.balance, 0n);
  const upcoming = nextFixedExpense(expenses, today);
  const ordered = [...expenses].sort((a, b) => Number(b.overdue.length > 0) - Number(a.overdue.length > 0)
    || Number(!!a.paidAt) - Number(!!b.paidAt) || a.due.localeCompare(b.due));
  return <div className="mt-6 grid gap-5">
    <div className="flex flex-wrap justify-between gap-3">
      <p className="self-center text-sm text-[var(--muted)]">{monthLabel(month)}</p>
      {accounts.length && categoryOptions.length
        ? <PlanForm plan="fixed" action="create" accounts={accountOptions} categories={categoryOptions} today={today} quote={quote} />
        : <Link className="button-secondary" href={!accounts.length ? "/dashboard/accounts" : "/dashboard/categories"}>
          {!accounts.length ? "Crear una cuenta" : "Crear una categoría de gasto"}
        </Link>}
    </div>
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="balance-highlight !block">
        <h2>Total mensual previsto</h2>
        <strong className="metric-display tabular-nums">{canConvert ? formatMoney(total, "ARS") : formatMoney(byCurrency.ARS, "ARS") + " + " + formatMoney(byCurrency.USD, "USD")}</strong>
        <span>{expenseCount} {expenseCount === 1 ? "gasto fijo" : "gastos fijos"}</span>
        {quote && byCurrency.USD > 0n && <p className="mt-2 text-sm">
          {dollarTypes[quote.type]} · Venta ARS {Number(quote.rate).toLocaleString("es-AR")}{quote.stale && " · Desactualizada"}
        </p>}
      </div>
      <Surface className="p-5 sm:p-6">
        <h2>Próximo vencimiento</h2>
        {upcoming ? <>
          <p className="mt-2 text-2xl metric-display tabular-nums">{dateLabel(upcoming.due)}</p>
          <p className="mt-1 text-sm [overflow-wrap:anywhere]">{upcoming.name} · {formatMoney(decimalToCents(upcoming.amount), upcoming.currency)}</p>
          <p className="mt-1 text-sm text-[var(--info)]">{upcoming.due === today ? "Vence hoy" : "Vence en " +
            Math.round((Date.parse(upcoming.due) - Date.parse(today)) / 86400000) + " días"}</p>
        </> : <p className="mt-2 text-sm text-[var(--muted)]">Sin vencimientos programados.</p>}
      </Surface>
    </div>
    {canConvert ? <Distribution entries={entries} total={total} /> :
      <Surface className="p-5"><p role="status">La distribución en ARS requiere una cotización disponible.</p></Surface>}
    <Surface className="p-5 sm:p-6">
      <h2 className="mb-2 text-lg">Desglose de gastos fijos</h2>
      {!ordered.length && <p className="mt-3 text-sm text-[var(--muted)]">Todavía no agregaste gastos fijos.</p>}
      <ul className="divide-y divide-[var(--line)]">
        {ordered.map(item => {
          const account = accounts.find(a => a.id === item.account_id);
          const category = categories.find(c => c.id === item.category_id);
          const next = item.pending[0];
          const amount = decimalToCents(next?.amount ?? item.current.at(-1)?.amount ?? item.amount);
          const currency = next?.currency_code ?? item.current.at(-1)?.currency_code ?? item.currency_code;
          const needsRate = !!next && !!account && account.currency_code !== next.currency_code;
          const payment = next && account && category && (!needsRate || quote) ? {
            amount: centsToDecimal(convertCents(decimalToCents(next.amount), next.currency_code, account.currency_code, quote?.rate ?? "1")),
            original: formatMoney(decimalToCents(next.amount), next.currency_code) + " · Vence " + dateLabel(next.due_date),
            category: category.name, account: account.name, accountId: account.id,
            currency: account.currency_code, quote: needsRate ? quote : null,
          } : null;
          return <li key={item.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,auto)]">
            <div className="min-w-0">
              <h3 className="font-semibold [overflow-wrap:anywhere]">{item.name}</h3>
              <p className="text-sm text-[var(--muted)] [overflow-wrap:anywhere]">{category?.name ?? "Sin categoría"} · {account?.name ?? "Sin cuenta"} · {frequencyNames[item.frequency]} · Vence {dateLabel(item.due)}</p>
              {item.paidAt && <p className="text-sm text-[var(--positive)]">Pagado el {dateLabel(item.paidAt)}</p>}
              {item.overdue.length > 0 && <p className="text-sm text-[var(--negative)]">
                {item.overdue.length === 1 ? "Atrasado" : item.overdue.length + " atrasos"} · Desde {dateLabel(item.overdue[0].due_date)}
              </p>}
              {!item.paidAt && !item.overdue.length && <p className="text-sm text-[var(--info)]">
                {item.due === today ? "Vence hoy" : item.current.length > 0 ? "Pendiente" : "Programado"}
              </p>}
            </div>
            <div className="flex flex-wrap items-center gap-3 sm:justify-end">
              <div>
                <p className="tabular-nums [overflow-wrap:anywhere]">{formatMoney(amount, currency)}</p>
                {currency === "USD" && quote && <p className="text-xs text-[var(--muted)]">≈ {formatMoney(convertCents(amount, "USD", "ARS", quote.rate), "ARS")}</p>}
              </div>
              {payment && next ? <PlanForm key={next.month + payment.amount + (payment.quote?.rate ?? "")}
                plan="fixed" action="pay" item={item} today={today} month={next.month} payment={payment} />
                : next && <p className="text-sm text-[var(--muted)]">{!account || !category ? "Actualizá la cuenta o categoría" : "Cotización no disponible"}</p>}
              <details className="relative">
                <summary aria-label={"Acciones de " + item.name} className="grid size-11 cursor-pointer list-none place-items-center rounded-lg hover:bg-[var(--raised)]">⋯</summary>
                <div className="absolute right-0 top-full z-40 mt-2 w-40">
                  <PlanForm plan="fixed" action="edit" item={item} accounts={accountOptions} categories={categoryOptions} menuItem quote={quote} />
                  <PlanForm plan="fixed" action="delete" item={item} menuItem />
                </div>
              </details>
            </div>
          </li>;
        })}
      </ul>
    </Surface>
  </div>;
}
