import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { Surface } from "@/components/surface";
import { accountErrorMessage, listOwnAccounts, formatAccountBalance, type Account, type AccountKind } from "@/features/accounts/accounts";
import { calculateBalances, centsToDecimal, decimalToCents, formatMoney } from "@/lib/money";
import { listGoals } from "@/features/planning/planning";
import { listBalanceMovements, transactionErrorMessage, TransactionDataError } from "@/features/movements/transactions/transactions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NewAccountAction } from "./new-account-action";
import { PatrimonyChart } from "@/features/accounts/patrimony-chart";
import { summarizeConvertedPatrimony, summarizePatrimony, unassignedMovementsNet, type UnassignedNet } from "@/features/accounts/patrimony";
import { dollarTypes } from "@/features/exchange/exchange";
import { getDollarType, getQuote, type Quote } from "@/features/exchange/exchange-server";
import { AccountCard } from "./account-card";
import Link from "next/link";
import { RetryLoad } from "@/components/retry-load";
import { NewMovementActions } from "../movements/transactions/new-movement-actions";
import { TransferAction } from "../movements/transfers/transfer-action";
import { categoryErrorMessage, CategoryDataError, listOwnCategories, type Category } from "@/features/categories/categories";
import { listAccountMethods, type AccountMethod } from "@/features/settings/account-methods";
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
  let methods: AccountMethod[] = [];
  let balances = new Map<string, bigint>();
  let unassignedNet: UnassignedNet = new Map();
  const reservations = new Map<string, bigint>();
  let movementCounts = new Map<string, number>();
  let quote: Quote | null = null;
  let loadError: string | null = null;

  try {
    const client = createServerSupabaseClient();
    const [ownAccounts, movements, ownCategories, ownTemplates, ownMethods, goals, currentQuote] = await Promise.all([
      listOwnAccounts(client, userId), listBalanceMovements(client, userId), listOwnCategories(client, userId),
      listAccountTemplates(client, userId), listAccountMethods(client, userId), listGoals(client, userId),
      getDollarType(client, userId).then(getQuote).catch(() => null),
    ]);
    accounts = ownAccounts;
    categories = ownCategories;
    templates = ownTemplates;
    methods = ownMethods;
    quote = currentQuote;
    balances = calculateBalances(accounts, movements);
    unassignedNet = unassignedMovementsNet(movements);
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
  const transferBalances = new Map([...balances].map(([id, total]) => [id, { total, reserved: reservations.get(id) ?? 0n }]));
  const hasUnassigned = [...unassignedNet.values()].some(net => net !== 0n);
  const hasPatrimony = !loadError && (accounts.length > 0 || hasUnassigned);
  const currencyCodes = [
    ...accounts.map(account => account.currency_code),
    ...[...unassignedNet].filter(([, net]) => net !== 0n).map(([code]) => code),
  ];
  const defaultCurrency: "ARS" | "USD" = currencyCodes.length > 0 && currencyCodes.every(code => code === "USD")
    ? "USD"
    : "ARS";
  const currency: "ARS" | "USD" = requestedCurrency === "USD" || requestedCurrency === "ARS"
    ? requestedCurrency
    : defaultCurrency;
  const needsConversion = accounts.some(account => account.currency_code !== currency)
    || [...unassignedNet].some(([code, net]) => code !== currency && net !== 0n);
  const canConvert = !needsConversion || quote !== null;
  const rawSummaries = hasPatrimony ? summarizePatrimony(accounts, balances, unassignedNet) : [];
  const summary = hasPatrimony && canConvert
    ? summarizeConvertedPatrimony(accounts, balances, currency, quote?.rate ?? "1", unassignedNet)
    : {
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
          Saldo total de tus cuentas y de los movimientos sin método de pago, distribución y transferencias, con conversión entre ARS y USD.
        </p>
        {!loadError && accounts.length > 0 && <div className="mt-4 flex flex-wrap items-center gap-3">
          <NewMovementActions accounts={accounts} categories={categories} quote={quote} />
        </div>}
      </header>

      {hasPatrimony && (
        <section aria-labelledby="patrimony-title" className="pt-6">
          <h2 id="patrimony-title" className="sr-only">Saldo total del patrimonio</h2>
          <Surface className="p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <dl className="min-w-0">
                <div>
                  <dt className="text-sm text-[var(--muted)]">Saldo total{needsConversion && canConvert ? ` convertido a ${currency}` : ` en ${currency}`}</dt>
                  {canConvert ? (
                    <>
                      <dd className={`mt-2 [overflow-wrap:anywhere] text-2xl tracking-[-0.02em] metric-display tabular-nums sm:text-3xl ${summary.total < 0n ? "text-[var(--negative)]" : "text-[var(--action)]"}`}>
                        {formatMoney(summary.total, summary.currency)}
                      </dd>
                      {needsConversion && quote && (
                        <p className="mt-2 text-xs text-[var(--muted)]">
                          Dólar {dollarTypes[quote.type].toLowerCase()} · ARS {Number(quote.rate).toLocaleString("es-AR")} por USD{quote.stale ? " · Cotización desactualizada" : ""}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <dd className="mt-2 [overflow-wrap:anywhere] text-2xl tracking-[-0.02em] metric-display tabular-nums text-[var(--action)] sm:text-3xl">
                        {rawSummaries.map(item => formatMoney(item.total, item.currency)).join(" + ")}
                      </dd>
                      <p className="mt-2 text-xs text-[var(--muted)]">
                        Cotización no disponible temporalmente para convertir entre ARS y USD.
                      </p>
                    </>
                  )}
                </div>
              </dl>
              <nav aria-label="Convertir moneda del patrimonio" className="patrimony-currency">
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

      {hasPatrimony && canConvert && <section aria-label={`Distribución del patrimonio en ${currency}`} className="pt-6">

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
                <NewAccountAction templates={templates} methods={methods} />
                {accounts.length >= 2 && (
                  <TransferAction accounts={accounts} balances={transferBalances} initialRequestId={crypto.randomUUID()} quote={quote} />
                )}
              </div>
            )}
          </div>
          {loadError ? (
            <Surface className="p-6"><p role="alert" className="text-sm text-[var(--negative)]">{loadError}</p><RetryLoad /></Surface>
          ) : accounts.length === 0 ? (
            <Surface className="p-5 sm:p-6">
              <p className="text-sm font-medium text-[var(--ink)]">Todavía no tenés cuentas.</p>
              <p className="mt-1 text-sm text-[var(--muted)]">Agregá una cuenta para ver su saldo y registrar movimientos.</p>
              <div className="mt-4"><NewAccountAction templates={templates} methods={methods} /></div>
            </Surface>
          ) : (
            <Surface>
            <div role="list" aria-label="Cuentas y saldos actuales">
              {accounts.map((account) => (
                <AccountCard
                  key={account.id}
                  account={account}
                  accounts={accounts}
                  transferBalances={transferBalances}
                  kindLabel={kindLabels[account.kind] ?? account.kind}
                  currentBalance={formatMoney(
                    balances.get(account.id) ?? 0n,
                    account.currency_code,
                  )}
                  currentBalanceValue={centsToDecimal(balances.get(account.id) ?? 0n)}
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
                  templates={templates}
                  methods={methods}
                  quote={quote}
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
