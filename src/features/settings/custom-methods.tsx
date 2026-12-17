"use client";

import { DialogSuccess } from "@/components/dialog-success";
import { Surface } from "@/components/surface";
import { iconChipBackground } from "@/features/settings/appearance";
import { AppearanceFields } from "@/features/settings/appearance-fields";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import { useActionState, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  accountMethodKindLabels,
  type AccountMethod,
  type AccountMethodState,
} from "./account-methods";
import {
  createAccountMethodAction,
  deleteAccountMethodAction,
  updateAccountMethodAction,
} from "./actions";
import { SettingsIcon } from "./settings-icon";

const initialState: AccountMethodState = { status: "idle", message: "" };
const control = "mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white outline-none transition focus:border-white/40";

type Panel = { type: "create" } | { type: "edit"; method: AccountMethod } | { type: "delete"; method: AccountMethod } | null;

export function CustomMethods({ methods }: { methods: AccountMethod[] }) {
  const [panel, setPanel] = useState<Panel>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  function openPanel(next: Exclude<Panel, null>) {
    setPanel(next);
    dialog.current?.showModal();
  }

  const title = panel?.type === "edit" ? "Editar método" : panel?.type === "delete" ? "Eliminar método" : "Nuevo método de pago";

  return (
    <section aria-labelledby="settings-custom-methods-title" className="mt-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="settings-custom-methods-title" className="font-medium text-[var(--ink)]">Métodos personalizados</h3>
          <p className="mt-1 text-sm text-[var(--muted)]">Creá tus propios métodos de pago con nombre, tipo, icono y color.</p>
        </div>
        <button type="button" className="button-secondary" onClick={() => openPanel({ type: "create" })}>
          Nuevo método
        </button>
      </div>

      {methods.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">Todavía no creaste métodos personalizados.</p>
      ) : (
        <Surface>
          <ul role="list" className="divide-y divide-[var(--line)]">
            {methods.map(method => (
              <li key={method.id} className="flex items-center gap-3 px-4 py-3">
                <span
                  aria-hidden="true"
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-md"
                  style={{ color: method.icon_color, backgroundColor: iconChipBackground(method.icon_color) }}
                >
                  <SettingsIcon name={method.icon} className="size-5" />
                </span>
                <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <p className="text-sm font-medium text-[var(--ink)]">{method.name}</p>
                  <p className="text-xs text-[var(--muted)]">{accountMethodKindLabels[method.kind]}</p>
                </div>
                <button
                  type="button"
                  aria-label={`Editar ${method.name}`}
                  className="flex size-11 shrink-0 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--raised)] hover:text-[var(--ink)]"
                  onClick={() => openPanel({ type: "edit", method })}
                >
                  <SettingsIcon name="edit" className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Eliminar ${method.name}`}
                  className="min-h-11 shrink-0 rounded-md px-2 text-xs text-[var(--negative)] hover:bg-[var(--raised)]"
                  onClick={() => openPanel({ type: "delete", method })}
                >
                  Eliminar
                </button>
              </li>
            ))}
          </ul>
        </Surface>
      )}

      <dialog
        ref={dialog}
        aria-label={title}
        onClose={() => setPanel(null)}
        onClick={closeDialogOnBackdropClick}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[min(92vw,40rem)] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 text-[var(--ink)] shadow-2xl backdrop:bg-black/70 sm:p-8"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <h2 className="text-xl font-medium text-white">{title}</h2>
          <button
            type="button"
            aria-label="Cerrar ventana"
            onClick={() => dialog.current?.close()}
            className="rounded-md px-2 py-1 text-xl text-[var(--muted)] hover:bg-white/[0.05] hover:text-white"
          >
            ×
          </button>
        </div>
        {panel?.type === "create" && <AccountMethodForm />}
        {panel?.type === "edit" && <AccountMethodForm key={panel.method.id} method={panel.method} />}
        {panel?.type === "delete" && <DeleteMethod key={panel.method.id} method={panel.method} />}
      </dialog>
    </section>
  );
}

function AccountMethodForm({ method }: { method?: AccountMethod }) {
  const [state, action] = useActionState(method ? updateAccountMethodAction : createAccountMethodAction, initialState);

  return (
    <form action={action} className="space-y-4">
      <DialogSuccess state={state} />
      {method && <input type="hidden" name="id" value={method.id} />}
      <label className="block">
        <span className="text-xs text-[var(--muted)]">Nombre</span>
        <input name="name" required maxLength={120} autoComplete="off" defaultValue={method?.name ?? ""} placeholder="Ej. Brubank" className={control} />
      </label>
      <label className="block">
        <span className="text-xs text-[var(--muted)]">Tipo</span>
        <select name="kind" defaultValue={method?.kind ?? "other"} className={control}>
          <option value="bank">Banco</option>
          <option value="wallet">Billetera virtual</option>
          <option value="cash">Efectivo</option>
          <option value="other">Otra</option>
        </select>
      </label>
      <AppearanceFields initialIcon={method?.icon ?? "wallet"} initialColor={method?.icon_color ?? "#3987e5"} />
      <div className="flex flex-wrap items-center gap-3">
        <SaveButton label={method ? "Guardar cambios" : "Crear método"} />
        <p role="status" aria-live="polite" className={`text-sm ${state.status === "error" ? "text-[var(--negative)]" : "text-[var(--positive)]"}`}>{state.message}</p>
      </div>
    </form>
  );
}

function DeleteMethod({ method }: { method: AccountMethod }) {
  const [state, action] = useActionState(deleteAccountMethodAction, initialState);

  return (
    <form action={action} className="space-y-4 rounded-md border border-[var(--negative)]/40 bg-[var(--canvas)] p-4">
      <DialogSuccess state={state} />
      <input type="hidden" name="id" value={method.id} />
      <p className="text-sm leading-6 text-[var(--muted)]">
        Se eliminará el método «{method.name}». Las cuentas que ya lo usan conservarán su nombre, tipo e icono.
      </p>
      <DeleteButton />
      <p role="status" aria-live="polite" className="text-xs text-[var(--negative)]">{state.message}</p>
    </form>
  );
}

function SaveButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className="button-primary disabled:cursor-wait disabled:opacity-60">{pending ? "Guardando…" : label}</button>;
}

function DeleteButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="rounded-md border border-[var(--negative)]/40 px-3 py-2 text-sm text-[var(--negative)] hover:bg-[var(--negative)]/10 disabled:opacity-60">
      {pending ? "Eliminando…" : "Confirmar eliminación"}
    </button>
  );
}
