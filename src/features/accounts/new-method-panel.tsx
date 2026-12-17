"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import type { AccountMethod, AccountMethodState } from "@/features/settings/account-methods";
import { AppearanceFields } from "@/features/settings/appearance-fields";
import { createAccountMethodAction } from "@/features/settings/actions";

const initialState: AccountMethodState = { status: "idle", message: "" };
const control = "mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white outline-none transition focus:border-white/40";

export function NewMethodPanel({
  onCreated,
  onCancel,
}: {
  onCreated: (method: AccountMethod) => void;
  onCancel: () => void;
}) {
  const [state, action] = useActionState(createAccountMethodAction, initialState);
  const handled = useRef(false);
  const panel = useRef<HTMLFormElement>(null);

  useEffect(() => {
    panel.current?.scrollIntoView({ block: "nearest" });
  }, []);

  useEffect(() => {
    if (state.status === "success" && state.method && !handled.current) {
      handled.current = true;
      onCreated(state.method);
    }
  }, [state, onCreated]);

  return (
    <form ref={panel} action={action} className="space-y-4 rounded-md border border-[var(--line)] bg-[var(--canvas)] p-3 sm:p-4">
      <p className="text-sm font-medium text-[var(--ink)]">Nuevo método de pago</p>
      <label className="block">
        <span className="text-xs text-[var(--muted)]">Nombre</span>
        <input name="name" required maxLength={120} autoComplete="off" placeholder="Ej. Brubank" className={control} />
      </label>
      <label className="block">
        <span className="text-xs text-[var(--muted)]">Tipo</span>
        <select name="kind" defaultValue="other" className={control}>
          <option value="bank">Banco</option>
          <option value="wallet">Billetera virtual</option>
          <option value="cash">Efectivo</option>
          <option value="other">Otra</option>
        </select>
      </label>
      <AppearanceFields initialIcon="wallet" initialColor="#3987e5" />
      <div className="flex flex-wrap items-center gap-3">
        <SaveButton />
        <button type="button" onClick={onCancel} className="button-secondary">
          Cancelar
        </button>
        <p
          role="status"
          aria-live="polite"
          className={`text-xs ${state.status === "error" ? "text-[var(--negative)]" : "text-[var(--positive)]"}`}
        >
          {state.message}
        </p>
      </div>
    </form>
  );
}

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="button-primary disabled:cursor-wait disabled:opacity-60">
      {pending ? "Guardando…" : "Guardar método"}
    </button>
  );
}
