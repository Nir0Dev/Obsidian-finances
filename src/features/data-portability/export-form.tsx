import type { ReactNode } from "react";

const endpoint = "/dashboard/settings/data/export";

export function ExportForm({ children }: { children: ReactNode }) {
  return (
    <form action={endpoint} method="get" className="flex flex-wrap items-center gap-3">
      {children}
      <label className="sr-only" htmlFor="export-format">Formato de exportación</label>
      <select
        name="format"
        id="export-format"
        defaultValue="xlsx"
        className="rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-3 text-sm"
      >
        <option value="xlsx">Excel por hojas (.xlsx)</option>
        <option value="csv">CSV separado por ; (.csv)</option>
      </select>
      <button type="submit" className="button-secondary">Exportar datos</button>
    </form>
  );
}
