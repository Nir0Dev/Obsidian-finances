"use client";

import { DialogSuccess } from "@/components/dialog-success";

import { useActionState, useMemo, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import type { Account, AccountActionState, AccountKind } from "@/features/accounts/accounts";
import type { AccountMethod } from "@/features/settings/account-methods";
import { defaultAccountTemplates, type AccountTemplate } from "@/features/settings/account-templates";
import { isIconChoice, isIconColor, type IconChoice } from "@/features/settings/appearance";
import { createAccountAction, updateAccountAction } from "./actions";
import { PaymentLogo } from "./payment-logo";
import { paymentProviders } from "./payment-providers";
import { buildMethodOptions, initialSelection, MethodPicker } from "./method-picker";
import { NewMethodPanel } from "./new-method-panel";

const initialState: AccountActionState = { status: "idle", message: "" };
const control = "mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white outline-none transition focus:border-white/40";
const FIRST_PROVIDERS = 4;

export function AccountForm({
  account,
  templates,
  methods,
  currentBalance,
  onMethodCreated,
}: {
  account?: Account;
  templates?: AccountTemplate[];
  methods?: AccountMethod[];
  currentBalance?: string;
  onMethodCreated?: (method: AccountMethod) => void;
}) {
  const [state, action] = useActionState(account ? updateAccountAction : createAccountAction, initialState);
  const templateList = templates ?? defaultAccountTemplates;
  const [localMethods, setLocalMethods] = useState<AccountMethod[]>([]);
  const methodList = useMemo(() => {
    const base = methods ?? [];
    const ids = new Set(base.map(m => m.id));
    return [...base, ...localMethods.filter(m => !ids.has(m.id))];
  }, [methods, localMethods]);
  const options = useMemo(
    () => buildMethodOptions(templateList, methodList, account?.kind),
    [templateList, methodList, account?.kind],
  );
  const [selection, setSelection] = useState(() => initialSelection(account, options));
  const selectedOption = options.find(option => option.key === selection) ?? options[0];
  const [name, setName] = useState(account?.name ?? "");
  const [kind, setKind] = useState<AccountKind>(selectedOption?.kind ?? "cash");
  const [icon, setIcon] = useState<IconChoice | null>(() =>
    (isIconChoice(account?.icon) ? account?.icon : selectedOption?.icon) ?? null,
  );
  const [iconColor, setIconColor] = useState<string | null>(() =>
    (isIconColor(account?.icon_color) ? account?.icon_color : selectedOption?.iconColor) ?? null,
  );
  const [creating, setCreating] = useState(false);
  const [providersExpanded, setProvidersExpanded] = useState(false);
  const autoName = useRef(account?.name ?? "");

  function applySelection(key: string) {
    const option = options.find(item => item.key === key);
    if (!option) return;
    setSelection(key);
    setKind(option.kind);
    setIcon(option.icon);
    setIconColor(option.iconColor);
    if (option.group === "provider" || !account || name.trim() === "" || name === autoName.current) {
      setName(option.label);
      autoName.current = option.label;
    }
  }

  function handleMethodCreated(method: AccountMethod) {
    setLocalMethods(current => [...current, method]);
    onMethodCreated?.(method);
    setSelection(`custom:${method.id}`);
    setKind(method.kind);
    setIcon(method.icon);
    setIconColor(method.icon_color);
    if (!account || name.trim() === "" || name === autoName.current) {
      setName(method.name);
      autoName.current = method.name;
    }
    setCreating(false);
  }

  const shownProviders = providersExpanded ? paymentProviders : paymentProviders.slice(0, FIRST_PROVIDERS);
  const hiddenProviderCount = paymentProviders.length - FIRST_PROVIDERS;

  return (
    <>
    <form action={action} className="grid gap-4 sm:grid-cols-2"><DialogSuccess state={state} />
      {account && <input type="hidden" name="id" value={account.id} />}
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="icon" value={icon ?? ""} />
      <input type="hidden" name="icon_color" value={iconColor ?? ""} />

      <label className="block sm:col-span-2">
        <span className="text-xs text-[var(--muted)]">Nombre</span>
        <input
          className={control}
          name="name"
          required
          maxLength={120}
          value={name}
          onChange={event => setName(event.target.value)}
          placeholder="Ej. Mercado Pago"
          autoComplete="off"
        />
      </label>

      <MethodPicker
        options={options}
        value={selection}
        onChange={applySelection}
        onCreate={() => setCreating(true)}
      />

      <label className="block">
        <span className="text-xs text-[var(--muted)]">Moneda</span>
        <select className={control} name="currency_code" defaultValue={account?.currency_code ?? "ARS"}>
          <option value="ARS">ARS · pesos</option>
          <option value="USD">USD · dólares</option>
        </select>
      </label>

      <div className="sm:col-span-2">
        <p className="text-xs text-[var(--muted)]">Bancos y billeteras de Argentina</p>
        <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-4">
          {shownProviders.map(provider => {
            const providerKey = `provider:${provider.logo}`;
            const isSelected = selection === providerKey;
            return (
              <button
                key={provider.logo}
                type="button"
                aria-pressed={isSelected}
                className={`flex min-h-11 items-center gap-1 rounded-md px-1 text-left text-xs hover:bg-[var(--raised)] ${isSelected ? "bg-[var(--accent-soft)] text-[var(--action)]" : "text-[var(--ink)]"}`}
                onClick={() => {
                  applySelection(providerKey);
                  setProvidersExpanded(false);
                }}
              >
                <PaymentLogo name={provider.name} size={24} className="mr-1" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{provider.name}</span>
              </button>
            );
          })}
        </div>
        {hiddenProviderCount > 0 && (
          <button
            type="button"
            aria-expanded={providersExpanded}
            onClick={() => setProvidersExpanded(current => !current)}
            className="mt-2 inline-flex min-h-11 items-center text-xs text-[var(--action)] underline hover:text-[var(--action-hover)]"
          >
            {providersExpanded ? "Ver menos" : `Ver todos (${hiddenProviderCount})`}
          </button>
        )}
      </div>

      {account ? (
        <label className="block sm:col-span-2">
          <span className="text-xs text-[var(--muted)]">Saldo actual</span>
          <input
            className={control}
            name="balance"
            required
            inputMode="decimal"
            defaultValue={currentBalance ?? account.opening_balance}
            placeholder="0,00"
            aria-describedby={`saldo-ayuda-${account.id}`}
          />
          <span id={`saldo-ayuda-${account.id}`} className="mt-2 block text-xs text-[var(--subtle)]">
            Hasta dos decimales, sin separadores de miles. Puede ser negativo. Si lo ponés en 0, los movimientos de esta cuenta quedarán sin método de pago.
          </span>
        </label>
      ) : (
        <label className="block sm:col-span-2">
          <span className="text-xs text-[var(--muted)]">Saldo inicial</span>
          <input
            className={control}
            name="opening_balance"
            required
            inputMode="decimal"
            defaultValue="0.00"
            placeholder="0,00"
            aria-describedby="saldo-ayuda-nueva"
          />
          <span id="saldo-ayuda-nueva" className="mt-2 block text-xs text-[var(--subtle)]">
            Hasta dos decimales, sin separadores de miles. Puede ser negativo.
          </span>
        </label>
      )}

      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <SubmitButton label={account ? "Guardar cambios" : "Crear cuenta"} creating={!account} />
        <p role="status" aria-live="polite" className={`text-xs ${state.status === "error" ? "text-[var(--negative)]" : "text-[var(--positive)]"}`}>{state.message}</p>
      </div>
    </form>
    {creating && (
      <div className="mt-4">
        <NewMethodPanel onCreated={handleMethodCreated} onCancel={() => setCreating(false)} />
      </div>
    )}
    </>
  );
}

function SubmitButton({ label, creating }: { label: string; creating: boolean }) {
  const { pending } = useFormStatus();
  return <button className={`button-primary ${creating ? "button-create" : ""} disabled:cursor-wait disabled:opacity-60`} type="submit" disabled={pending}>{pending ? "Guardando…" : label}</button>;
}
