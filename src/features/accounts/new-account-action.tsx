"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import { AccountForm } from "./account-form";
import { NewMethodPanel } from "./new-method-panel";
import {
  accountMethodKindLabels,
  type AccountMethod,
  type AccountMethodState,
} from "@/features/settings/account-methods";
import {
  deleteAccountMethodAction,
  updateAccountMethodAction,
} from "@/features/settings/actions";
import type { AccountTemplate } from "@/features/settings/account-templates";
import { iconChipBackground } from "@/features/settings/appearance";
import { AppearanceFields } from "@/features/settings/appearance-fields";
import { SettingsIcon } from "@/features/settings/settings-icon";

const initialMethodState: AccountMethodState = { status: "idle", message: "" };
const control = "mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white outline-none transition focus:border-white/40";

type Tab = "account" | "methods";
type MethodView = { type: "list" } | { type: "create" } | { type: "edit"; method: AccountMethod } | { type: "delete"; method: AccountMethod };

export function NewAccountAction({ templates, methods = [] }: { templates: AccountTemplate[]; methods?: AccountMethod[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("account");
  const [methodList, setMethodList] = useState<AccountMethod[]>(methods);

  function showDialog() {
    setMethodList(methods);
    setTab("account");
    setOpen(true);
    dialog.current?.showModal();
  }

  return (
    <>
      <button type="button" className="button-primary button-create" onClick={showDialog}>
        Crear cuenta
      </button>

      <dialog
        ref={dialog}
        aria-labelledby="create-account-dialog-title"
        onClose={() => setOpen(false)}
        onClick={closeDialogOnBackdropClick}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[min(92vw,40rem)] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 text-[var(--ink)] shadow-2xl backdrop:bg-black/70 sm:p-8"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2
            id="create-account-dialog-title"
            className="text-xl font-medium text-white"
          >
            Crear cuenta
          </h2>
          <button
            type="button"
            aria-label="Cerrar ventana"
            onClick={() => dialog.current?.close()}
            className="rounded-md px-2 py-1 text-xl text-[var(--muted)] hover:bg-white/[0.05] hover:text-white"
          >
            ×
          </button>
        </div>

        <div role="tablist" aria-label="Opciones de cuenta" className="mb-5 flex flex-wrap gap-2 border-b border-[var(--line)] pb-3">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "account"}
            onClick={() => setTab("account")}
            className={`rounded-md px-3 py-2 text-sm transition ${tab === "account" ? "bg-[var(--accent-soft)] font-medium text-[var(--action)]" : "text-[var(--muted)] hover:bg-[var(--raised)] hover:text-[var(--ink)]"}`}
          >
            Nueva cuenta
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "methods"}
            onClick={() => setTab("methods")}
            className={`rounded-md px-3 py-2 text-sm transition ${tab === "methods" ? "bg-[var(--accent-soft)] font-medium text-[var(--action)]" : "text-[var(--muted)] hover:bg-[var(--raised)] hover:text-[var(--ink)]"}`}
          >
            Métodos personalizados{methodList.length > 0 ? ` (${methodList.length})` : ""}
          </button>
        </div>

        {open && tab === "account" && (
          <AccountForm
            templates={templates}
            methods={methodList}
            onMethodCreated={created => setMethodList(current => [...current, created])}
          />
        )}
        {open && tab === "methods" && (
          <ManageCustomMethods
            methods={methodList}
            onCreated={created => setMethodList(current => [...current, created])}
            onUpdated={updated => setMethodList(current => current.map(m => m.id === updated.id ? updated : m))}
            onDeleted={id => setMethodList(current => current.filter(m => m.id !== id))}
          />
        )}
      </dialog>
    </>
  );
}

function ManageCustomMethods({
  methods,
  onCreated,
  onUpdated,
  onDeleted,
}: {
  methods: AccountMethod[];
  onCreated: (method: AccountMethod) => void;
  onUpdated: (method: AccountMethod) => void;
  onDeleted: (id: string) => void;
}) {
  const [view, setView] = useState<MethodView>({ type: "list" });

  if (view.type === "create") {
    return (
      <NewMethodPanel
        onCreated={created => {
          onCreated(created);
          setView({ type: "list" });
        }}
        onCancel={() => setView({ type: "list" })}
      />
    );
  }

  if (view.type === "edit") {
    return (
      <EditMethodForm
        method={view.method}
        onSaved={updated => {
          onUpdated(updated);
          setView({ type: "list" });
        }}
        onCancel={() => setView({ type: "list" })}
      />
    );
  }

  if (view.type === "delete") {
    return (
      <DeleteMethodForm
        method={view.method}
        onDeleted={() => {
          onDeleted(view.method.id);
          setView({ type: "list" });
        }}
        onCancel={() => setView({ type: "list" })}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--muted)]">
          Creá, editá o eliminá tus métodos de pago propios con icono y color.
        </p>
        <button type="button" className="button-secondary" onClick={() => setView({ type: "create" })}>
          Nuevo método
        </button>
      </div>

      {methods.length === 0 ? (
        <p className="rounded-lg border border-[var(--line)] bg-[var(--canvas)] p-4 text-sm text-[var(--muted)]">
          Todavía no creaste métodos personalizados.
        </p>
      ) : (
        <ul role="list" className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)] bg-[var(--canvas)]">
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
                className="flex size-10 shrink-0 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--raised)] hover:text-[var(--ink)]"
                onClick={() => setView({ type: "edit", method })}
              >
                <SettingsIcon name="edit" className="size-4" />
              </button>
              <button
                type="button"
                aria-label={`Eliminar ${method.name}`}
                className="min-h-10 shrink-0 rounded-md px-2 text-xs text-[var(--negative)] hover:bg-[var(--raised)]"
                onClick={() => setView({ type: "delete", method })}
              >
                Eliminar
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function EditMethodForm({
  method,
  onSaved,
  onCancel,
}: {
  method: AccountMethod;
  onSaved: (updated: AccountMethod) => void;
  onCancel: () => void;
}) {
  const [state, action] = useActionState(updateAccountMethodAction, initialMethodState);
  const formRef = useRef<HTMLFormElement>(null);
  const handled = useRef(false);

  useEffect(() => {
    if (state.status === "success" && !handled.current && formRef.current) {
      handled.current = true;
      const data = new FormData(formRef.current);
      onSaved({
        ...method,
        name: String(data.get("name") ?? method.name).trim(),
        kind: (String(data.get("kind") ?? method.kind) as AccountMethod["kind"]),
        icon: String(data.get("icon") ?? method.icon) as AccountMethod["icon"],
        icon_color: String(data.get("icon_color") ?? method.icon_color),
      });
    }
  }, [state, method, onSaved]);

  return (
    <form ref={formRef} action={action} className="space-y-4 rounded-md border border-[var(--line)] bg-[var(--canvas)] p-4">
      <p className="text-sm font-medium text-[var(--ink)]">Editar método</p>
      <input type="hidden" name="id" value={method.id} />
      <label className="block">
        <span className="text-xs text-[var(--muted)]">Nombre</span>
        <input name="name" required maxLength={120} autoComplete="off" defaultValue={method.name} className={control} />
      </label>
      <label className="block">
        <span className="text-xs text-[var(--muted)]">Tipo</span>
        <select name="kind" defaultValue={method.kind} className={control}>
          <option value="bank">Banco</option>
          <option value="wallet">Billetera virtual</option>
          <option value="cash">Efectivo</option>
          <option value="other">Otra</option>
        </select>
      </label>
      <AppearanceFields initialIcon={method.icon} initialColor={method.icon_color} />
      <div className="flex flex-wrap items-center gap-3">
        <MethodSubmitButton label="Guardar cambios" />
        <button type="button" onClick={onCancel} className="button-secondary">Cancelar</button>
        <p role="status" aria-live="polite" className={`text-xs ${state.status === "error" ? "text-[var(--negative)]" : "text-[var(--positive)]"}`}>{state.message}</p>
      </div>
    </form>
  );
}

function DeleteMethodForm({
  method,
  onDeleted,
  onCancel,
}: {
  method: AccountMethod;
  onDeleted: () => void;
  onCancel: () => void;
}) {
  const [state, action] = useActionState(deleteAccountMethodAction, initialMethodState);
  const handled = useRef(false);

  useEffect(() => {
    if (state.status === "success" && !handled.current) {
      handled.current = true;
      onDeleted();
    }
  }, [state, onDeleted]);

  return (
    <form action={action} className="space-y-4 rounded-md border border-[var(--negative)]/40 bg-[var(--canvas)] p-4">
      <input type="hidden" name="id" value={method.id} />
      <p className="text-sm leading-6 text-[var(--muted)]">
        Se eliminará el método «{method.name}». Las cuentas que ya lo usan conservarán su nombre, tipo e icono.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <MethodDeleteButton />
        <button type="button" onClick={onCancel} className="button-secondary">Cancelar</button>
      </div>
      <p role="status" aria-live="polite" className="text-xs text-[var(--negative)]">{state.message}</p>
    </form>
  );
}

function MethodSubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="button-primary disabled:cursor-wait disabled:opacity-60">
      {pending ? "Guardando…" : label}
    </button>
  );
}

function MethodDeleteButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-md border border-[var(--negative)]/40 px-3 py-2 text-sm text-[var(--negative)] hover:bg-[var(--negative)]/10 disabled:opacity-60"
    >
      {pending ? "Eliminando…" : "Confirmar eliminación"}
    </button>
  );
}
