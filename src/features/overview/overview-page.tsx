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
import {
  listOwnTransfers,
  TransferDataError,
  transferErrorMessage,
} from "@/features/movements/transfers/transfers";
import { createServerSupabaseClient } from "@/lib/supabase/server";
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
  currency: string;
  title: string;
  detail: string;
  amount: string;
  kind: "income" | "expense" | "transfer";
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
  const currency = params.moneda === "USD" ? "USD" : "ARS";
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
  let history: Awaited<ReturnType<typeof listBalanceMovements>> = [];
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

    const [accounts, balanceMovements, categories] = await Promise.all([
      listOwnAccounts(client, userId),
      listBalanceMovements(client, userId),
      listOwnCategories(client, userId),
    ]);
    months = dashboardMonths(balanceMovements, [currentMonth.value, month.value]);

    const [monthlyMovements, transactions, transfers] = await Promise.all([
      listOwnMonthlyMovements(client, userId, month.from, month.to),
      listOwnTransactions(client, userId, month),
      listOwnTransfers(client, userId, month),
    ]);

    hasAccounts = accounts.length > 0 || balanceMovements.length > 0;
    const balances = calculateBalances(accounts, balanceMovements);
    history = balanceMovements;

    summaries = summarizeDashboard(
      accounts,
      balances,
      monthlyMovements,
      unassignedMovementsNet(balanceMovements),
    );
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

    recent = [
      ...transactions.map((transaction) => ({
        id: transaction.id,
        occurredAt: transaction.occurred_at,
        createdAt: transaction.created_at,
        currency: transaction.currency_code,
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
      })),
      ...transfers.map((transfer) => ({
        id: transfer.id,
        occurredAt: transfer.occurred_at,
        createdAt: transfer.created_at,
        currency: transfer.currency_code,
        title: "Transferencia",
        detail: `${accountNames.get(transfer.account_id ?? "") ?? "Sin método"
          } → ${accountNames.get(transfer.transfer_account_id ?? "") ?? "Sin método"
          }${transfer.note ? ` · ${transfer.note}` : ""}`,
        amount: formatMoney(
          decimalToCents(transfer.amount),
          transfer.currency_code,
        ),
        kind: "transfer" as const,
      })),
    ]
      .filter(entry => entry.currency === currency)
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
          : error instanceof TransferDataError
            ? transferErrorMessage(error)
            : transactionErrorMessage(error);
  }

  summaries = [summaries.find(summary => summary.currency === currency) ?? { currency, balance: 0n, income: 0n, expense: 0n }];
  categoryExpenses = categoryExpenses.filter(item => item.currency === currency);
  accountRows = accountRows.filter(account => account.currency === currency);

  return (
    <div className="mx-auto max-w-6xl">
      <header>
        <h1 className="border-b border-[var(--line)] pb-5 text-2xl text-[var(--ink)] sm:text-3xl">Resumen financiero</h1>
        {!loadError && months.length > 0 && (
          <div className="summary-controls">
            <DashboardMonthSelect value={month.value} months={months} currency={currency} />
            <nav aria-label="Moneda del resumen" className="summary-currency-switch">
              {(["ARS", "USD"] as const).map(unit => <Link key={unit}
                href={`/dashboard?mes=${month.value}&moneda=${unit}`} scroll={false}
                aria-current={unit === currency ? "true" : undefined}
                className="summary-currency-option">{unit}</Link>)}
            </nav>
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
          <section aria-label={`Actividad de ${month.label} por moneda`} className="grid gap-4 pt-5">
            {summaries.map((summary) => {
              return (
                <div key={summary.currency} className="grid min-w-0 gap-5">
                  <div className="balance-highlight">
                    <div>
                      <span>Saldo actual · {summary.currency}</span>
                      <strong className="metric-display tabular-nums">{formatMoney(summary.balance, summary.currency)}</strong>
                    </div>
                    <MonthlyTrend movements={history} currency={currency} month={month} now={now} />
                  </div>
                  <Surface className="summary-activity min-w-0 p-5 sm:p-6">
                    <h2 className="text-lg font-medium tracking-tight text-[var(--ink)]">Actividad en {summary.currency}</h2>
                    <ActivityChart summary={summary}
                      expenses={categoryExpenses.filter(item => item.currency === summary.currency)}
                      incomes={categoryIncomes.filter(item => item.currency === summary.currency)} />
                  </Surface>
                </div>
              );
            })}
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
                    No hay movimientos en {currency} durante {month.label}.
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

                {accountRows.length === 0 && <p className="mt-3 text-sm text-[var(--muted)]">No tenés cuentas en {currency}.</p>}
                <ul role="list" className="mt-2 divide-y divide-[var(--line)]">
                  {accountRows.slice(0, 4).map((account) => (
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
