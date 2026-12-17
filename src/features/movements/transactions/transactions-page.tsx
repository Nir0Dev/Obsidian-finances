import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { Surface } from "@/components/surface";
import {
  AccountDataError,
  accountErrorMessage,
  listOwnAccounts,
  type Account,
} from "@/features/accounts/accounts";
import {
  CategoryDataError,
  categoryErrorMessage,
  listOwnCategories,
  type Category,
} from "@/features/categories/categories";
import {
  listOwnTransactions,
  mergeMovementFeed,
  transactionErrorMessage,
  type Transaction,
  groupMovementFeedByDay,
} from "@/features/movements/transactions/transactions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getDollarType, getQuote, type Quote } from "@/features/exchange/exchange-server";
import { NewMovementActions } from "./new-movement-actions";
import { MovementCard } from "./movement-card";
import { RetryLoad } from "@/components/retry-load";


type SearchParams = Promise<
  Record<string, string | string[] | undefined>
>;

export default function TransactionsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <Suspense
      fallback={
        <p role="status" className="text-sm text-[var(--muted)]">
          Cargando movimientos…
        </p>
      }
    >
      <TransactionsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function TransactionsContent({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const { userId } = await auth.protect();
  const params = await searchParams;
  const unassigned = params.metodo === "sin-asignar";
  let accounts: Account[] = [];
  let categories: Category[] = [];
  let transactions: Transaction[] = [];
  let quote: Quote | null = null;
  let loadError: string | null = null;

  try {
    const client = createServerSupabaseClient();
    [accounts, categories, transactions, quote] = await Promise.all([
      listOwnAccounts(client, userId),
      listOwnCategories(client, userId),
      listOwnTransactions(client, userId, undefined, unassigned),
      getDollarType(client, userId).then(getQuote).catch(() => null),
    ]);
  } catch (error) {
    loadError =
      error instanceof AccountDataError
        ? accountErrorMessage(error)
        : error instanceof CategoryDataError
          ? categoryErrorMessage(error)
          : transactionErrorMessage(error);
  }

  const movements = mergeMovementFeed(transactions);
  const days = groupMovementFeedByDay(movements);

  return (
    <div className="mx-auto max-w-6xl">
      <header className="border-b border-[var(--line)] pb-5 sm:pb-6">
        <h1 className="text-2xl text-[var(--ink)] sm:text-3xl">
          Movimientos
        </h1>
        <p className="mt-3 text-sm text-[var(--muted)]">
          Ingresos y gastos registrados en tus cuentas.
        </p>
        {!loadError && <div className="mt-4 flex flex-wrap gap-3">
          <NewMovementActions accounts={accounts} categories={categories} quote={quote} />
        </div>}
      </header>

      <div className="pt-6">
        <section aria-labelledby="movements-title" className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 id="movements-title" className="text-lg font-medium text-[var(--ink)]">
              {unassigned ? "Movimientos sin método de pago" : "Movimientos recientes"}
            </h2>
          </div>

          {loadError ? (
            <Surface className="p-6">
              <p role="alert" className="text-sm text-[var(--negative)]">
                {loadError}
              </p>
              <RetryLoad />
            </Surface>
          ) : movements.length === 0 ? (
            <Surface className="p-5 sm:p-6">
              <p className="text-sm font-medium text-[var(--ink)]">
                Todavía no tenés movimientos.
              </p>
              <p className="mt-1 text-sm text-[var(--muted)]">
                Registrá un ingreso o un gasto para empezar tu historial.
              </p>
            </Surface>
          ) : (
            <div className="space-y-5">
              {days.map((day) => (
                <section key={day.key} aria-label={day.label}>
                  <h3 className="mb-2 text-xs font-semibold text-[var(--muted)]">
                    {day.label}
                  </h3>
                  <Surface>
                    <ul role="list" className="divide-y divide-[var(--line)]">
                      {day.items.map((item) => (
                        <MovementCard key={`${item.type}-${item.data.id}`} item={item} accounts={accounts} categories={categories} />
                      ))}
                    </ul>
                  </Surface>
                </section>
              ))}
            </div>
          )}

          {!loadError && movements.length === 100 && (
            <p className="mt-4 text-xs text-[var(--muted)]">
              Se muestran los 100 movimientos más recientes. Los saldos
              consideran todos.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
