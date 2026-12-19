"use client";

import Link from "next/link";
import type { Account } from "@/features/accounts/accounts";
import type { Category } from "@/features/categories/categories";
import { FinanceSelect, accountOption, categoryOption } from "@/components/finance-select";
import type { MovementFilters } from "./movement-history";

export function MovementFiltersForm({ filters, months, accounts, categories }: {
  filters: MovementFilters;
  months: { value: string; label: string }[];
  accounts: Account[];
  categories: Category[];
}) {
  return (
    <form action="/dashboard/transactions" method="get" role="search" aria-label="Filtrar movimientos"
      className="surface mb-6 grid min-w-0 gap-3 rounded-xl p-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="block min-w-0 text-xs text-[var(--muted)] sm:col-span-2 lg:col-span-4">
        Buscar
        <input name="q" type="search" defaultValue={filters.query} maxLength={120}
          placeholder="Nota, categoría, cuenta o importe"
          className="mt-1 block min-h-11 w-full min-w-0 rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]" />
      </label>
      <FinanceSelect label="Mes" name="mes" defaultValue={filters.month}
        options={[{ value: "", label: "Todos los meses" }, ...months.map(month => ({ value: month.value, label: month.label }))]} />
      <FinanceSelect label="Tipo" name="tipo" defaultValue={filters.kind} options={[
        { value: "", label: "Todos los tipos" }, { value: "income", label: "Ingreso" },
        { value: "expense", label: "Egreso" }, { value: "transfer", label: "Traspaso" },
      ]} />
      <FinanceSelect label="Categoría" name="categoria" defaultValue={filters.category}
        options={[{ value: "", label: "Todas las categorías" }, ...categories.map(categoryOption)]} />
      <FinanceSelect label="Medio de pago" name="metodo" defaultValue={filters.method}
        options={[{ value: "", label: "Todos los medios" }, { value: "sin-asignar", label: "Sin método de pago" }, ...accounts.map(account => accountOption(account))]} />
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
        <button type="submit" className="button-primary">Aplicar filtros</button>
        <Link href="/dashboard/transactions" className="button-secondary">Limpiar</Link>
      </div>
    </form>
  );
}
