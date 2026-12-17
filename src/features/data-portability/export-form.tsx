import type { ReactNode } from "react";

const endpoint = "/dashboard/settings/data/export";

export function ExportForm({ children }: { children: ReactNode }) {
  return <form action={endpoint} method="get" className="flex flex-wrap items-center gap-3">
    {children}
    <button type="submit" className="button-secondary">Exportar extracto CSV</button>
  </form>;
}
