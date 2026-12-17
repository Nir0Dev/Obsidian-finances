"use client";

import { useActionState } from "react";

export function ExchangeForm({ action, selection, options }: {
  action: (previous: string, form: FormData) => Promise<string>;
  selection: string;
  options: [string, string][];
}) {
  const [message, submit, pending] = useActionState(action, "");
  return <form action={submit} className="mt-4 flex flex-wrap items-end gap-3">
    <label className="text-sm">Cotización de referencia
      <select key={selection} name="dollar_type" defaultValue={selection}
        className="mt-1 block min-h-12 rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3">
        {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    <button className="button-secondary" disabled={pending}>{pending ? "Guardando…" : "Guardar cotización"}</button>
    {message && <p className="basis-full text-sm" role="status">{message}</p>}
  </form>;
}
