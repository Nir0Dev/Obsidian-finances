"use client";

import { DialogSuccess } from "@/components/dialog-success";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import type { Account, AccountActionState } from "@/features/accounts/accounts";
import { accountTemplates, type AccountTemplate } from "@/features/settings/account-templates";
import { createAccountAction, updateAccountAction } from "./actions";
import { SettingsIcon } from "../settings/settings-icon";
import { iconChipBackground } from "@/features/settings/appearance";
import { PaymentLogo } from "./payment-logo";
import { paymentProviders } from "./payment-providers";

const initialState: AccountActionState = { status: "idle", message: "" };
const control = "mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white outline-none transition focus:border-white/40";

export function AccountForm({ account, templates }: { account?: Account; templates?: AccountTemplate[] }) {
  const [state, action] = useActionState(account ? updateAccountAction : createAccountAction, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const kindRef = useRef<HTMLSelectElement>(null);

  function applyTemplate(name: string, kind: Account["kind"]) {
    if (nameRef.current) nameRef.current.value = name;
    if (kindRef.current) kindRef.current.value = kind;
    nameRef.current?.focus();
  }

  useEffect(() => {
    if (!account && state.status === "success") formRef.current?.reset();
  }, [account, state]);

  return (
    <form action={action} ref={formRef} className="grid gap-4 sm:grid-cols-2"><DialogSuccess state={state} />
      {account && <input type="hidden" name="id" value={account.id} />}
      {!account && (
        <div className="sm:col-span-2">
          <p className="text-xs text-[var(--muted)]">Empezá con una plantilla o escribí tu propia cuenta.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {(templates ?? accountTemplates).map((template) => (
              <button
                key={template.kind}
                type="button"
                onClick={() => applyTemplate(template.label, template.kind)}
                className="flex min-h-11 max-w-full items-center gap-2 rounded-md border border-[var(--line)] px-3 py-2 text-left text-xs text-[var(--ink)] hover:bg-[var(--raised)] [overflow-wrap:anywhere]"
              >
                <span className="inline-flex size-6 items-center justify-center rounded" style={{ color: "iconColor" in template ? template.iconColor : "#898781", backgroundColor: iconChipBackground("iconColor" in template ? template.iconColor : "#898781") }}><SettingsIcon name={"icon" in template ? template.icon : template.kind} className="size-4" /></span>
                <span className="min-w-0">{template.label}</span>
              </button>
            ))}
          </div>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer py-2">Bancos y billeteras de Argentina</summary>
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
              {paymentProviders.map(provider => (
                <button
                  key={provider.logo}
                  type="button"
                  className="min-h-11 rounded-md px-1 text-left text-xs hover:bg-[var(--raised)]"
                  onClick={event => {
                    event.currentTarget.closest("details")?.removeAttribute("open");
                    applyTemplate(provider.name, provider.kind);
                  }}
                >
                  <PaymentLogo name={provider.name} size={24} />{provider.name}
                </button>
              ))}
            </div>
          </details>
        </div>
      )}
      <label className="block sm:col-span-2">
        <span className="text-xs text-[var(--muted)]">Nombre</span>
        <input ref={nameRef} className={control} name="name" required maxLength={120} defaultValue={account?.name ?? ""} placeholder="Ej. Mercado Pago" autoComplete="off" />
      </label>
      <label className="block">
        <span className="text-xs text-[var(--muted)]">Tipo</span>
        <select ref={kindRef} className={control} name="kind" defaultValue={account?.kind ?? "cash"}>
          <option value="cash">Efectivo</option>
          <option value="bank">Banco</option>
          <option value="wallet">Billetera virtual</option>
          <option value="other">Otra</option>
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
        <SubmitButton label={account ? "Guardar cambios" : "Crear cuenta"} creating={!account} />
        <p role="status" aria-live="polite" className={`text-xs ${state.status === "error" ? "text-[var(--negative)]" : "text-[var(--positive)]"}`}>{state.message}</p>
      </div>
    </form>
  );
}

function SubmitButton({ label, creating }: { label: string; creating: boolean }) {
  const { pending } = useFormStatus();
  return <button className={`button-primary ${creating ? "button-create" : ""} disabled:cursor-wait disabled:opacity-60`} type="submit" disabled={pending}>{pending ? "Guardando…" : label}</button>;
}
