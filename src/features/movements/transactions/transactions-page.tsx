import Link from "next/link";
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
  transactionErrorMessage,
  groupMovementFeedByDay,
} from "@/features/movements/transactions/transactions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { MovementCard } from "./movement-card";
import { RetryLoad } from "@/components/retry-load";
import { dashboardMonth, dashboardMonths } from "@/features/overview/dashboard-month";
import { MovementFiltersForm } from "./movement-filters-form";
import { TransferHistoryCard } from "./transfer-history-card";
import {
  buildMovementHistory, filterMovementHistory, listCardMovementLabels, listMovementHistory, movementHistoryHref, readMovementFilters,
  type CardMovementLabel, type HistoryRow, type TransferReceipt,
} from "./movement-history";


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
  const filters = readMovementFilters(params);
  const unassigned = filters.method === "sin-asignar";
  const filtered = Object.values(filters).some(Boolean);
  let accounts: Account[] = [];
  let categories: Category[] = [];
  let history: [HistoryRow[], TransferReceipt[]] = [[], []];
  let cardLabels = new Map<string, CardMovementLabel>();
  let loadError: string | null = null;

  try {
    const client = createServerSupabaseClient();
    [accounts, categories, history, cardLabels] = await Promise.all([
      listOwnAccounts(client, userId),
      listOwnCategories(client, userId),
      listMovementHistory(client, userId),
      listCardMovementLabels(client, userId),
    ]);
  } catch (error) {
    loadError =
      error instanceof AccountDataError
        ? accountErrorMessage(error)
        : error instanceof CategoryDataError
          ? categoryErrorMessage(error)
          : transactionErrorMessage(error);
  }

  const months = dashboardMonths(history[0], [dashboardMonth(undefined).value, ...(filters.month ? [filters.month] : [])]);
  const movements = filterMovementHistory(buildMovementHistory(...history, categories, cardLabels), filters, accounts, categories);
  const pageSize = 50;
  const pageCount = Math.max(1, Math.ceil(movements.length / pageSize));
  const page = typeof params.pagina === "string" && /^\d+$/.test(params.pagina)
    ? Math.max(1, Math.min(pageCount, Number(params.pagina))) : 1;
  const days = groupMovementFeedByDay(movements.slice((page - 1) * pageSize, page * pageSize));

  return (
    <div className="mx-auto max-w-6xl">
      <header className="border-b border-[var(--line)] pb-5 sm:pb-6">
        <h1 className="text-2xl text-[var(--ink)] sm:text-3xl">
          Movimientos
        </h1>
      </header>

      <div className="pt-6">
        {!loadError && <MovementFiltersForm key={movementHistoryHref(filters)} filters={filters} months={months} accounts={accounts} categories={categories} />}
        <section aria-labelledby="movements-title" className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 id="movements-title" className="text-lg font-medium text-[var(--ink)]">
              {unassigned ? "Movimientos sin método de pago" : filtered ? "Resultados" : "Movimientos recientes"}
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
                {filtered ? "No hay movimientos que coincidan con los filtros." : "Todavía no tenés movimientos."}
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
                        item.type === "transfer"
                          ? <TransferHistoryCard key={`transfer-${item.data.id}`} item={item} accounts={accounts} categories={categories} />
                          : <MovementCard key={`transaction-${item.data.id}`} item={item} cardLabel={item.cardLabel} accounts={accounts} categories={categories} />
                      ))}
                    </ul>
                  </Surface>
                </section>
              ))}
            </div>
          )}

          {!loadError && pageCount > 1 && (
            <nav aria-label="Paginación de movimientos" className="mt-4 flex flex-wrap items-center gap-3">
              {page > 1 && <Link className="button-secondary" href={movementHistoryHref(filters, page - 1)}>Anterior</Link>}
              <span className="text-sm text-[var(--muted)]">Página {page} de {pageCount}</span>
              {page < pageCount && <Link className="button-secondary" href={movementHistoryHref(filters, page + 1)}>Siguiente</Link>}
            </nav>
          )}
        </section>
      </div>
    </div>
  );
}
