"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import type { Account } from "@/features/accounts/accounts";
import type { Category } from "@/features/categories/categories";
import { FinanceSelect, accountOption, categoryOption } from "@/components/finance-select";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import type { MovementFilters } from "./movement-history";

const path = "/dashboard/transactions";
const empty = { month: "", kind: "", category: "", method: "" } satisfies Omit<MovementFilters, "query">;

export function MovementFiltersForm({ filters, months, accounts, categories }: {
  filters: MovementFilters;
  months: { value: string; label: string }[];
  accounts: Account[];
  categories: Category[];
}) {
  const { month, kind, category, method } = filters;
  const active = [month, kind, category, method].filter(Boolean).length;
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const title = useId();
  const [query, setQuery] = useState(filters.query);
  const [draft, setDraft] = useState<Omit<MovementFilters, "query">>({ month, kind, category, method });

  function openFilters() {
    setDraft({ month, kind, category, method });
    trigger.current?.focus();
    dialog.current?.showModal();
  }

  function closeFilters() {
    dialog.current?.close();
    trigger.current?.focus();
  }

  return (
    <div className="mb-6 flex min-w-0 flex-wrap items-end gap-2">
      <form action={path} method="get" role="search" aria-label="Buscar movimientos"
        className="flex min-w-0 flex-[1_1_16rem] flex-wrap items-end gap-2">
        <label className="block min-w-0 flex-[1_1_11rem] text-xs text-[var(--muted)]">
          Buscar
          <input name="q" type="search" value={query} onChange={event => setQuery(event.target.value)} maxLength={120}
            placeholder="Nota, categoría, cuenta o importe"
            className="mt-1 block min-h-11 w-full min-w-0 rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]" />
        </label>
        {month && <input type="hidden" name="mes" value={month} />}
        {kind && <input type="hidden" name="tipo" value={kind} />}
        {category && <input type="hidden" name="categoria" value={category} />}
        {method && <input type="hidden" name="metodo" value={method} />}
        <button type="submit" className="button-secondary">Buscar</button>
      </form>
      <button ref={trigger} type="button" aria-haspopup="dialog" onClick={openFilters} className="button-secondary shrink-0">
        Filtros{active ? ` (${active})` : ""}
      </button>
      {(active > 0 || filters.query) && <Link href={path} className="button-secondary">Limpiar</Link>}

      <dialog ref={dialog} aria-labelledby={title}
        onClose={() => trigger.current?.focus()} onClick={closeDialogOnBackdropClick}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[min(92vw,38rem)] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-5 text-[var(--ink)] shadow-2xl backdrop:bg-black/70 sm:p-7">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 id={title} className="text-lg font-medium">Filtrar movimientos</h2>
          <button type="button" onClick={closeFilters} aria-label="Cerrar filtros"
            className="grid size-11 shrink-0 place-items-center rounded-md text-xl text-[var(--muted)] hover:bg-[var(--raised)]">×</button>
        </div>
        <form action={path} method="get" className="grid min-w-0 gap-3 sm:grid-cols-2">
          <input type="hidden" name="q" value={query} />
          <FinanceSelect label="Mes" name="mes" value={draft.month}
            onChange={month => setDraft(current => ({ ...current, month }))}
            options={[{ value: "", label: "Todos los meses" }, ...months.map(month => ({ value: month.value, label: month.label }))]} />
          <FinanceSelect label="Tipo" value={draft.kind}
            onChange={value => setDraft(current => ({ ...current, kind: value === "income" || value === "expense" || value === "transfer" ? value : "" }))}
            options={[
              { value: "", label: "Todos los tipos" }, { value: "income", label: "Ingreso" },
              { value: "expense", label: "Egreso" }, { value: "transfer", label: "Traspaso" },
            ]} />
          <input type="hidden" name="tipo" value={draft.kind} />
          <FinanceSelect label="Categoría" name="categoria" value={draft.category}
            onChange={category => setDraft(current => ({ ...current, category }))}
            options={[{ value: "", label: "Todas las categorías" }, ...categories.map(categoryOption)]} />
          <FinanceSelect label="Medio de pago" name="metodo" value={draft.method}
            onChange={method => setDraft(current => ({ ...current, method }))}
            options={[{ value: "", label: "Todos los medios" }, { value: "sin-asignar", label: "Sin método de pago" }, ...accounts.map(account => accountOption(account))]} />
          <div className="mt-2 flex flex-wrap items-center gap-2 sm:col-span-2">
            <button type="submit" className="button-primary">Aplicar filtros</button>
            <button type="button" className="button-secondary" onClick={() => setDraft(empty)}>Borrar filtros</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
