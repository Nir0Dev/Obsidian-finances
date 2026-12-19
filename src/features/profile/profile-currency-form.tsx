"use client";

import { useActionState } from "react";
import type { ProfileCurrency } from "./profile";

export function ProfileCurrencyForm({ action, selection }: {
  action: (previous: string, form: FormData) => Promise<string>;
  selection: ProfileCurrency;
}) {
  const [message, submit, pending] = useActionState(action, "");
  return (
    <form action={submit} className="mt-4 border-t border-[var(--line)] pt-4">
      <label htmlFor="profile-currency" className="block text-sm font-medium">Moneda principal</label>
      <p id="profile-currency-note" className="mt-1 text-xs leading-5 text-[var(--muted)]">
        Se usa para mostrar el saldo total en Inicio, sin cambiar tus cuentas ni tus movimientos.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select key={selection} id="profile-currency" name="default_currency" defaultValue={selection}
          aria-describedby="profile-currency-note" className="min-h-12 rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3">
          <option value="ARS">ARS · Pesos</option>
          <option value="USD">USD · Dólares</option>
        </select>
        <button className="button-secondary" disabled={pending}>{pending ? "Guardando…" : "Guardar moneda"}</button>
      </div>
      {message && <p className="mt-2 text-sm" role="status">{message}</p>}
    </form>
  );
}
