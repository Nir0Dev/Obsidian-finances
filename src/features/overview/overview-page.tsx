import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Surface } from "@/components/surface";
import { PaymentLogo } from "@/features/accounts/payment-logo";
import { unassignedMovementsNet } from "@/features/accounts/patrimony";
import { RetryLoad } from "@/components/retry-load";
import {
  AccountDataError,
  accountErrorMessage,
  listOwnAccounts,
} from "@/features/accounts/accounts";
import {
  CategoryDataError,
  categoryErrorMessage,
  listOwnCategories,
} from "@/features/categories/categories";
import {
  consolidateCurrentBalance,
  consolidateDailyTrend,
  getDailyTrendMovements,
  summarizeDashboard,
  summarizeExpensesByCategory,
  type CurrencySummary,
  type CategoryExpense,
} from "@/features/overview/dashboard";
import {
  calculateBalances,
  decimalToCents,
  formatMoney,
} from "@/lib/money";
import {
  listBalanceMovements,
  listOwnMonthlyMovements,
  listOwnTransactions,
  transactionErrorMessage,
} from "@/features/movements/transactions/transactions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { DEFAULT_PROFILE_CONFIG, getOwnProfile } from "@/features/profile/profile";
import { getQuote, type Quote } from "@/features/exchange/exchange-server";
import { dashboardMonth, dashboardMonths } from "@/features/overview/dashboard-month";
import { DashboardMonthSelect } from "./dashboard-month-select";
import "../accounts/patrimony.css";
import "./activity.css";
import { ActivityChart } from "@/features/overview/activity-chart";
import { PlanningPreview } from "./planning-preview";
import { MonthlyTrend } from "./monthly-trend";

type RecentEntry = {
  id: string;
  occurredAt: string;
  createdAt: string;
  title: string;
  detail: string;
  amount: string;
  kind: "income" | "expense";
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const movementDate = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  dateStyle: "medium",
});

export default function DashboardPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={<p role="status" className="text-sm text-[var(--muted)]">Cargando resumen…</p>}
    >
      <DashboardContent searchParams={searchParams} />
    </Suspense>
  );
}

async function DashboardContent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const { userId } = await auth.protect();
  const params = await searchParams;
  const requestedMonth = params.mes;
  const requestedCurrency = params.moneda === "USD" || params.moneda === "ARS" ? params.moneda : null;
  const now = new Date();
  const planning = (
    <Suspense fallback={<p role="status" className="text-sm text-[var(--muted)]">Cargando gastos fijos y objetivos…</p>}>
      <PlanningPreview userId={userId} now={now} />
    </Suspense>
  );
  const currentMonth = dashboardMonth(undefined, now);
  const month = dashboardMonth(requestedMonth, now);
  let months: ReturnType<typeof dashboardMonths> = [];

  let summaries: CurrencySummary[] = [];
  let balanceCurrency = DEFAULT_PROFILE_CONFIG.default_currency;
  let quote: Quote | null = null;
  let trendCurrency = DEFAULT_PROFILE_CONFIG.default_currency;
  let dailyMovements: ReturnType<typeof getDailyTrendMovements> = [];
  let categoryExpenses: CategoryExpense[] = [];
  let categoryIncomes: CategoryExpense[] = [];
  let accountRows: {
    id: string;
    name: string;
    currency: string;
    balance: bigint;
    icon: string | null;
    iconColor: string | null;
  }[] = [];
  let recent: RecentEntry[] = [];
  let hasAccounts = false;
  let loadError: string | null = null;

  try {
    const client = createServerSupabaseClient();

    const [accounts, balanceMovements, categories, profile] = await Promise.all([
      listOwnAccounts(client, userId),
      listBalanceMovements(client, userId),
      listOwnCategories(client, userId),
      getOwnProfile(client, userId),
    ]);
    months = dashboardMonths(balanceMovements, [currentMonth.value, month.value]);

    const [monthlyMovements, transactions] = await Promise.all([
      listOwnMonthlyMovements(client, userId, month.from, month.to),
      listOwnTransactions(client, userId, month),
    ]);

    hasAccounts = accounts.length > 0 || balanceMovements.length > 0;
    const balances = calculateBalances(accounts, balanceMovements);
    dailyMovements = getDailyTrendMovements(balanceMovements, month);

    summaries = summarizeDashboard(
      accounts,
      balances,
      monthlyMovements,
      unassignedMovementsNet(balanceMovements),
    );
    trendCurrency = profile.default_currency;
    balanceCurrency = requestedCurrency ?? trendCurrency;
    const needsBalanceQuote = summaries.some(summary => summary.currency !== balanceCurrency && summary.balance !== 0n);
    const needsTrendQuote = dailyMovements.some(movement => movement.currency_code !== trendCurrency);
    if (needsBalanceQuote || needsTrendQuote) {
      quote = await getQuote(profile.dollar_type);
    }
    categoryExpenses = summarizeExpensesByCategory(
      categories,
      monthlyMovements,
    );
    categoryIncomes = summarizeExpensesByCategory(categories, monthlyMovements, "income");

    accountRows = accounts.map((account) => {
      const balance = balances.get(account.id);
      if (balance === undefined) {
        throw new Error("Falta el saldo de una cuenta");
      }

      return {
        id: account.id,
        name: account.name,
        currency: account.currency_code,
        balance,
        icon: account.icon ?? null,
        iconColor: account.icon_color ?? null,
      };
    });

    const accountNames = new Map(
      accounts.map((account) => [account.id, account.name]),
    );
    const categoryNames = new Map(
      categories.map((category) => [category.id, category.name]),
    );

    recent = transactions.map((transaction) => ({
      id: transaction.id,
      occurredAt: transaction.occurred_at,
      createdAt: transaction.created_at,
      title:
        categoryNames.get(transaction.category_id) ??
        (transaction.kind === "income" ? "Ingreso" : "Gasto"),
      detail: `${accountNames.get(transaction.account_id ?? "") ?? "Sin método"}${transaction.note ? ` · ${transaction.note}` : ""
        }`,
      amount: `${transaction.kind === "income" ? "+" : "−"
        }${formatMoney(
          decimalToCents(transaction.amount),
          transaction.currency_code,
        )}`,
      kind: transaction.kind,
    }))
      .sort(
        (a, b) =>
          Date.parse(b.occurredAt) - Date.parse(a.occurredAt) ||
          Date.parse(b.createdAt) - Date.parse(a.createdAt),
      )
      .slice(0, 5);
  } catch (error) {
    loadError =
      error instanceof AccountDataError
        ? accountErrorMessage(error)
        : error instanceof CategoryDataError
          ? categoryErrorMessage(error)
          : transactionErrorMessage(error);
  }

  const currentBalance = consolidateCurrentBalance(summaries, balanceCurrency, quote?.rate ?? null);
  const dailyTrend = consolidateDailyTrend(dailyMovements, trendCurrency, quote?.rate ?? null);
  const activity = summaries.find(summary => summary.currency === balanceCurrency)
    ?? { currency: balanceCurrency, balance: 0n, income: 0n, expense: 0n };

  return (
    <div className="mx-auto max-w-6xl">
      <header>
        <h1 className="border-b border-[var(--line)] pb-5 text-2xl text-[var(--ink)] sm:text-3xl">Resumen financiero</h1>
        {!loadError && months.length > 0 && (
          <div className="summary-controls">
            <DashboardMonthSelect value={month.value} months={months} currency={balanceCurrency} />
          </div>
        )}
      </header>

      {loadError ? (
        <Surface className="mt-8 p-6">
          <p role="alert" className="text-sm text-[var(--negative)]">
            {loadError}
          </p>
          <RetryLoad />
        </Surface>
      ) : !hasAccounts ? (
        <div className="mt-6 grid gap-5">
          <Surface className="p-5 sm:p-7">
            <h2 className="text-lg font-medium text-[var(--ink)]">Todavía no tenés cuentas</h2>
            <p className="mt-2 text-sm text-[var(--muted)]">Creá una cuenta para registrar movimientos y ver tu resumen mensual.</p>
            <Link
              href="/dashboard/accounts"
              className="button-primary button-create mt-4"
            >
              Crear mi primera cuenta
            </Link>
          </Surface>
          {planning}
        </div>
      ) : (
        <>
          <section aria-label="Saldo actual y actividad por día" className="balance-highlight">
            <div className="min-w-0">
              <span>Saldo actual · {balanceCurrency}{quote?.stale && summaries.some(summary => summary.currency !== balanceCurrency && summary.balance !== 0n) && " (estimado)"}</span>
              {currentBalance === null ? (
                <>
                  <p className="mt-2 text-sm">No hay cotización para convertir el saldo total.</p>
                  <ul className="mt-2 flex flex-wrap gap-x-4 text-sm tabular-nums" aria-label="Saldos por moneda">
                    {summaries.map(summary => <li key={summary.currency}>{formatMoney(summary.balance, summary.currency)}</li>)}
                  </ul>
                </>
              ) : (
                <strong className="metric-display tabular-nums">{formatMoney(currentBalance, balanceCurrency)}</strong>
              )}
            </div>
            <div className="balance-daily-activity min-w-0">
              <h2 className="text-sm font-medium text-white">Actividad por día · {trendCurrency}</h2>
              {dailyTrend === null ? (
                <p className="mt-2 text-sm text-white/85">No hay cotización para mostrar la actividad total.</p>
              ) : dailyTrend.length > 0 ? (
                <>
                  {dailyMovements.some(movement => movement.currency_code !== trendCurrency) && (
                    <p className="mt-1 text-xs text-white/85">Todas las cuentas · Conversión {quote?.stale ? "estimada" : "a la cotización actual"}</p>
                  )}
                  <MonthlyTrend key={trendCurrency} movements={dailyTrend} currency={trendCurrency} month={month} now={now} />
                </>
              ) : (
                <p className="mt-2 text-sm text-white/85">Sin actividad este mes.</p>
              )}
            </div>
          </section>

          <div className="flex flex-wrap items-center gap-3 pt-5">
            <span className="text-sm text-[var(--muted)]">Moneda del saldo y del resumen mensual</span>
            <nav aria-label="Moneda del saldo y del resumen mensual" className="summary-currency-switch">
              {(["ARS", "USD"] as const).map(unit => <Link key={unit}
                href={`/dashboard?mes=${month.value}&moneda=${unit}`} scroll={false}
                aria-current={unit === balanceCurrency ? "true" : undefined}
                className="summary-currency-option">{unit}</Link>)}
            </nav>
          </div>

          <section aria-label="Actividad general del mes" className="grid gap-4 pt-5">
            <h2 className="text-lg font-medium tracking-tight text-[var(--ink)]">Actividad general</h2>
            <Surface key={activity.currency} className="summary-activity min-w-0 p-5 sm:p-6">
              <h3 className="text-base font-medium text-[var(--ink)]">Actividad en {activity.currency}</h3>
              <ActivityChart summary={activity}
                expenses={categoryExpenses.filter(item => item.currency === activity.currency)}
                incomes={categoryIncomes.filter(item => item.currency === activity.currency)} />
            </Surface>
          </section>

          <p className="mt-3 text-xs text-[var(--muted)]">El resultado es ingresos menos gastos del mes, sin transferencias. Los saldos actuales incluyen todos los movimientos, independientemente del mes elegido.</p>

          <div className="pt-6">{planning}</div>

          <div className="grid items-start gap-6 pt-6 xl:grid-cols-2">
            <section aria-labelledby="recent-title" className="min-w-0">
              <Surface className="p-5 sm:p-6">
                <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
                  <h2 id="recent-title" className="text-lg font-medium text-[var(--ink)]">
                    Movimientos del mes
                  </h2>
                  <Link href="/dashboard/transactions" className="inline-flex min-h-11 items-center text-sm text-[var(--action)] underline hover:text-[var(--action-hover)]">
                    Ver historial
                  </Link>
                </div>

                {recent.length === 0 ? (
                  <p className="mt-3 text-sm text-[var(--muted)]">
                    No hay movimientos durante {month.label}.
                  </p>
                ) : (
                  <ul role="list" className="mt-2 divide-y divide-[var(--line)]">
                    {recent.map((entry) => (
                      <li
                        key={entry.id}
                        className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-3"
                      >
                        <div className="min-w-0 flex-[1_1_9rem]">
                          <p className="[overflow-wrap:anywhere] text-sm font-medium text-[var(--ink)]">{entry.title}</p>
                          <p className="mt-1 [overflow-wrap:anywhere] text-xs text-[var(--subtle)]">
                            {entry.detail} ·{" "}
                            <time dateTime={entry.occurredAt}>{movementDate.format(new Date(entry.occurredAt))}</time>
                          </p>
                        </div>
                        <span
                          className={`ml-auto max-w-full text-right [overflow-wrap:anywhere] text-sm font-medium tabular-nums ${entry.kind === "income"
                            ? "text-[var(--positive)]"
                            : entry.kind === "expense" ? "text-[var(--negative)]" : "text-[var(--info)]"
                            }`}
                        >
                          {entry.amount}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Surface>
            </section>

            <section aria-labelledby="accounts-title" className="min-w-0">
              <Surface className="p-5 sm:p-6">
                <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
                  <h2 id="accounts-title" className="text-lg font-medium text-[var(--ink)]">
                    Cuentas · saldos actuales
                  </h2>
                  <Link
                    href="/dashboard/accounts"
                    className="inline-flex min-h-11 items-center text-sm text-[var(--action)] underline hover:text-[var(--action-hover)]"
                  >
                    Ver todas ({accountRows.length})
                  </Link>
                </div>

                {accountRows.length === 0 && <p className="mt-3 text-sm text-[var(--muted)]">Todavía no tenés cuentas.</p>}
                <ul role="list" className="mt-2 divide-y divide-[var(--line)]">
                  {accountRows.map((account) => (
                    <li
                      key={account.id}
                      className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3"
                    >
                      <p className="min-w-0 flex-[1_1_9rem] [overflow-wrap:anywhere] text-sm text-[var(--ink)]">
                        <PaymentLogo name={account.name} size={24} icon={account.icon} iconColor={account.iconColor} />{account.name}
                      </p>
                      <p className={`ml-auto max-w-full text-right [overflow-wrap:anywhere] text-sm font-medium tabular-nums ${account.balance < 0n ? "text-[var(--negative)]" : "text-[var(--action)]"}`}>
                        {formatMoney(account.balance, account.currency)}
                      </p>
                    </li>
                  ))}
                </ul>
              </Surface>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
