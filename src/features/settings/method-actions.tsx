"use client";

import { DialogSuccess } from "@/components/dialog-success";

import { useActionState, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import type { AccountTemplate } from "@/features/settings/account-templates";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import { AppearanceFields } from "./appearance-fields";
import { SettingsIcon } from "./settings-icon";
import { iconChipBackground } from "@/features/settings/appearance";
import { saveAccountTemplateAction } from "./actions";

export function MethodActions({ template }: { template: AccountTemplate }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(saveAccountTemplateAction, { status: "idle" as const, message: "" });
  return <>
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md" style={{ color: template.iconColor, backgroundColor: iconChipBackground(template.iconColor) }}><SettingsIcon name={template.icon} className="size-5" /></span>
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]"><p className="text-sm font-medium text-[var(--ink)]">{template.label}</p><p className="text-sm text-[var(--muted)]">{template.description}</p></div>
      <button type="button" aria-label={`Editar ${template.label}`} className="flex size-11 shrink-0 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--raised)] hover:text-[var(--ink)]" onClick={() => { setOpen(true); dialog.current?.showModal(); }}><SettingsIcon name="edit" className="size-4" /></button>
    </div>
    <dialog ref={dialog} aria-label={`Editar tipo de cuenta: ${template.label}`} onClick={closeDialogOnBackdropClick} onClose={() => setOpen(false)} className="fixed inset-0 m-auto max-h-[85dvh] w-[min(92vw,40rem)] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 text-[var(--ink)] shadow-2xl backdrop:bg-black/70 sm:p-8">
      <div className="mb-6 flex items-start justify-between gap-4"><h2 className="text-xl font-medium">Editar tipo de cuenta</h2><button type="button" aria-label="Cerrar ventana" onClick={() => dialog.current?.close()} className="text-xl">×</button></div>
      <DialogSuccess state={state} />
      {open && <form action={action} className="space-y-4">
        <input type="hidden" name="kind" value={template.kind} />
        <label className="block text-xs text-[var(--muted)]">Nombre<input name="name" required maxLength={120} defaultValue={template.label} className="mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white" /></label>
        <p className="text-xs text-[var(--muted)]">Tipo de cuenta: {template.description}</p>
        <AppearanceFields initialIcon={template.icon} initialColor={template.iconColor} />
        <SaveButton />
        <p role="status" className={state.status === "error" ? "text-sm text-[var(--negative)]" : "text-sm text-[var(--positive)]"}>{state.message}</p>
      </form>}
    </dialog>
  </>;
}

function SaveButton() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className="button-primary disabled:opacity-60">{pending ? "Guardando…" : "Guardar cambios"}</button>;
}
