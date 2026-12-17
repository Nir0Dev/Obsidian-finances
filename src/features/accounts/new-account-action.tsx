"use client";

import { useRef, useState } from "react";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import { AccountForm } from "./account-form";
import type { AccountMethod } from "@/features/settings/account-methods";
import type { AccountTemplate } from "@/features/settings/account-templates";

export function NewAccountAction({ templates, methods = [] }: { templates: AccountTemplate[]; methods?: AccountMethod[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  function showDialog() {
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
        <div className="mb-6 flex items-start justify-between gap-4">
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
            className="rounded-md px-2 py-1 text-xl text-[var(--muted)]"
          >
            ×
          </button>
        </div>
        {open && <AccountForm templates={templates} methods={methods} />}
      </dialog>
    </>
  );
}
