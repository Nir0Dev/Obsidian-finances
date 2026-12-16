import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { Surface } from "@/components/surface";
import { accountErrorMessage, listOwnAccounts, formatAccountBalance, type Account, type AccountKind } from "@/features/accounts/accounts";
import { calculateBalances, decimalToCents, formatMoney } from "@/lib/money";
import { listGoals } from "@/features/planning/planning";
import { listBalanceMovements, transactionErrorMessage, TransactionDataError } from "@/features/movements/transactions/transactions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NewAccountAction } from "./new-account-action";
import { PatrimonyChart } from "@/features/accounts/patrimony-chart";
import { summarizePatrimony } from "@/features/accounts/patrimony";
import { AccountCard } from "./account-card";
import Link from "next/link";
import { RetryLoad } from "@/components/retry-load";
import { NewMovementActions } from "../movements/transactions/new-movement-actions";
import { categoryErrorMessage, CategoryDataError, listOwnCategories, type Category } from "@/features/categories/categories";
import { listAccountTemplates, type AccountTemplate } from "@/features/settings/account-templates";
import "./patrimony.css";

const kindLabels: Record<AccountKind, string> = {
  cash: "Efectivo",
  bank: "Banco",
  wallet: "Billetera virtual",
  other: "Otra",
  credit: "Crédito",
  investment: "Inversión",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function AccountsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-[var(--muted)]">Cargando patrimonio…</p>}>
      <AccountsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function AccountsContent({ searchParams }: { searchParams: SearchParams }) {
  const { userId } = await auth.protect();
  const requestedCurrency = (await searchParams).moneda;
  let accounts: Account[] = [];
  let categories: Category[] = [];
  let templates: AccountTemplate[] = [];
  let balances = new Map<string, bigint>();
  const reservations = new Map<string, bigint>();
  let movementCounts = new Map<string, number>();
  let loadError: string | null = null;

  try {
    const client = createServerSupabaseClient();
    const [ownAccounts, movements, ownCategories, ownTemplates, goals] = await Promise.all([
      listOwnAccounts(client, userId), listBalanceMovements(client, userId), listOwnCategories(client, userId),
      listAccountTemplates(client, userId), listGoals(client, userId),
    ]);
    accounts = ownAccounts;
    categories = ownCategories;
    templates = ownTemplates;
    balances = calculateBalances(accounts, movements);
    for (const goal of goals) {
      if (goal.account_id) reservations.set(goal.account_id, (reservations.get(goal.account_id) ?? 0n) + decimalToCents(goal.saved));
    }
    movementCounts = new Map(accounts.map((account) => [account.id, 0]));

    for (const movement of movements) {
      movementCounts.set(
        movement.account_id ?? "",
        (movementCounts.get(movement.account_id ?? "") ?? 0) + 1,
      );

      if (movement.kind === "transfer" && movement.transfer_account_id) {
        movementCounts.set(
          movement.transfer_account_id,
          (movementCounts.get(movement.transfer_account_id ?? "") ?? 0) + 1,
        );
      }
    }
  } catch (error) {
    loadError = error instanceof TransactionDataError ? transactionErrorMessage(error) : error instanceof CategoryDataError ? categoryErrorMessage(error) : accountErrorMessage(error);
  }
  const summaries = loadError ? [] : summarizePatrimony(accounts, balances);
  const currency = requestedCurrency === "USD" || requestedCurrency === "ARS"
    ? requestedCurrency
    : summaries[0]?.currency ?? "ARS";
  const summary = summaries.find(item => item.currency === currency) ?? {
    currency,
    total: 0n,
    negativeCount: 0,
    slices: [],
  };

  return (
    <div className="mx-auto max-w-6xl">
      <header className="border-b border-[var(--line)] pb-5 sm:pb-6">
        <h1 className="text-2xl text-[var(--ink)] sm:text-3xl">
          Patrimonio
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted)]">
          Saldos, distribución y transferencias entre tus cuentas. ARS y USD se muestran por separado.
        </p>
        {!loadError && accounts.length > 0 && <div className="mt-4 flex flex-wrap items-center gap-3">
          <NewMovementActions accounts={accounts} categories={categories} />
        </div>}
      </header>

      {summaries.length > 0 && (
        <section aria-labelledby="patrimony-title" className="pt-6">
          <h2 id="patrimony-title" className="sr-only">Saldos netos por moneda</h2>
          <Surface className="p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <dl className="min-w-0">
                <div>
                  <dt className="text-sm text-[var(--muted)]">Saldo neto en {summary.currency}</dt>
                  <dd className={`mt-2 [overflow-wrap:anywhere] text-2xl font-medium tracking-[-0.02em] tabular-nums sm:text-3xl ${summary.total < 0n ? "text-[var(--negative)]" : "text-[var(--action)]"}`}>{formatMoney(summary.total, summary.currency)}</dd>
                </div>
              </dl>
              <nav aria-label="Moneda del patrimonio" className="patrimony-currency">
                {(["ARS", "USD"] as const).map(option => (
                  <Link key={option} href={`/dashboard/accounts?moneda=${option}`} scroll={false} aria-current={currency === option ? "true" : undefined}>
                    {option}
                  </Link>
                ))}
              </nav>
            </div>
          </Surface>
        </section>
      )}

      {summaries.length > 0 && <section aria-label={`Distribución del patrimonio en ${currency}`} className="pt-6">

        <Surface className="patrimony-distribution">
          <div className="distribution-charts">
            <PatrimonyChart summary={summary} />
          </div>
        </Surface>

      </section>}

      <div className="pt-6">
        <section aria-labelledby="accounts-list-title" className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h2 id="accounts-list-title" className="text-lg font-medium text-[var(--ink)]">Tus cuentas</h2>
              {!loadError && accounts.length > 0 && (
                <span className="text-xs tabular-nums text-[var(--subtle)]">
                  {accounts.length} {accounts.length === 1 ? "cuenta" : "cuentas"}
                </span>
              )}
            </div>
            {!loadError && accounts.length > 0 && (
              <div className="flex flex-wrap items-center gap-3">
                <NewAccountAction templates={templates} />
                <Link href="/dashboard/transactions?tipo=traspaso" className="inline-flex min-h-11 items-center text-sm text-[var(--action)] underline hover:text-[var(--action-hover)]">Ver transferencias</Link>
              </div>
            )}
          </div>
          {loadError ? (
            <Surface className="p-6"><p role="alert" className="text-sm text-[var(--negative)]">{loadError}</p><RetryLoad /></Surface>
          ) : accounts.length === 0 ? (
            <Surface className="p-5 sm:p-6">
              <p className="text-sm font-medium text-[var(--ink)]">Todavía no tenés cuentas.</p>
              <p className="mt-1 text-sm text-[var(--muted)]">Agregá una cuenta para ver su saldo y registrar movimientos.</p>
              <div className="mt-4"><NewAccountAction templates={templates} /></div>
            </Surface>
          ) : (
            <Surface>
            <div role="list" aria-label="Cuentas y saldos actuales">
              {accounts.map((account) => (
                <AccountCard
                  key={account.id}
                  account={account}
                  accounts={accounts}
                  kindLabel={kindLabels[account.kind] ?? account.kind}
                  currentBalance={formatMoney(
                    balances.get(account.id) ?? 0n,
                    account.currency_code,
                  )}
                  isNegative={(balances.get(account.id) ?? 0n) < 0n}
                  reservation={reservations.get(account.id) ? {
                    reserved: formatMoney(reservations.get(account.id) ?? 0n, account.currency_code),
                    available: formatMoney((balances.get(account.id) ?? 0n) - (reservations.get(account.id) ?? 0n), account.currency_code),
                  } : undefined}
                  openingBalance={formatAccountBalance(
                    account.opening_balance,
                    account.currency_code,
                  )}
                  movementCount={movementCounts.get(account.id) ?? 0}
                  initialRequestId={crypto.randomUUID()}
                />
              ))}
            </div>
            </Surface>
          )}
        </section>
      </div>
    </div>
  );
}
