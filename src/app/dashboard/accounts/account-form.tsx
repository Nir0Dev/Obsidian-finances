"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import type { Account, AccountActionState } from "@/lib/accounts";
import { createAccountAction, updateAccountAction } from "./actions";

const initialState: AccountActionState = { status: "idle", message: "" };
const control = "mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white outline-none transition focus:border-white/40";

export function AccountForm({ account }: { account?: Account }) {
  const [state, action] = useActionState(account ? updateAccountAction : createAccountAction, initialState);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!account && state.status === "success") formRef.current?.reset();
  }, [account, state]);

  return (
    <form action={action} ref={formRef} className="grid gap-4 sm:grid-cols-2">
      {account && <input type="hidden" name="id" value={account.id} />}
      <label className="block sm:col-span-2">
        <span className="text-xs text-[var(--muted)]">Nombre</span>
        <input className={control} name="name" required maxLength={120} defaultValue={account?.name ?? ""} placeholder="Ej. Mercado Pago" autoComplete="off" />
      </label>
      <label className="block">
        <span className="text-xs text-[var(--muted)]">Tipo</span>
        <select className={control} name="kind" defaultValue={account?.kind ?? "cash"}>
          <option value="cash">Efectivo</option>
          <option value="bank">Banco</option>
          <option value="wallet">Billetera virtual</option>
          {account?.kind === "credit" && <option value="credit">Crédito</option>}
          {account?.kind === "investment" && <option value="investment">Inversión</option>}
        </select>
      </label>
      <label className="block">
        <span className="text-xs text-[var(--muted)]">Moneda</span>
        <select className={control} name="currency_code" defaultValue={account?.currency_code ?? "ARS"}>
          <option value="ARS">ARS · pesos</option>
          <option value="USD">USD · dólares</option>
        </select>
      </label>
      <label className="block sm:col-span-2">
        <span className="text-xs text-[var(--muted)]">Saldo inicial</span>
        <input className={control} name="opening_balance" required inputMode="decimal" defaultValue={account?.opening_balance ?? "0.00"} placeholder="0,00" aria-describedby={account ? `saldo-ayuda-${account.id}` : "saldo-ayuda-nueva"} />
        <span id={account ? `saldo-ayuda-${account.id}` : "saldo-ayuda-nueva"} className="mt-2 block text-xs text-[var(--subtle)]">Hasta dos decimales, sin separadores de miles. Puede ser negativo.</span>
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <SubmitButton label={account ? "Guardar cambios" : "Crear cuenta"} />
        <p role="status" aria-live="polite" className={`text-xs ${state.status === "error" ? "text-[var(--negative)]" : "text-[var(--positive)]"}`}>{state.message}</p>
      </div>
    </form>
  );
}

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <button className="button-primary disabled:cursor-wait disabled:opacity-60" type="submit" disabled={pending}>{pending ? "Guardando…" : label}</button>;
}
