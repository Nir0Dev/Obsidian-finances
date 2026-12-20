"use client";

import { useId, useRef, useState } from "react";
import type { Account } from "@/features/accounts/accounts";
import type { Quote } from "@/features/exchange/exchange-server";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import { TransferForm, type TransferBalances } from "./transfer-form";

export function TransferAction({
  accounts,
  balances,
  initialRequestId,
  label = "Mover saldo entre cuentas",
  quote,
}: {
  accounts: Account[];
  balances: TransferBalances;
  initialRequestId: string;
  label?: string;
  quote?: Quote | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [requestId, setRequestId] = useState(initialRequestId);

  return (
    <>
      <button
        type="button"
        className="button-secondary"
        onClick={() => {
          setRequestId(crypto.randomUUID());
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        {label}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        onClick={closeDialogOnBackdropClick}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[min(92vw,40rem)] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 text-[var(--ink)] shadow-2xl backdrop:bg-black/70 sm:p-8"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-xl font-medium">Mover saldo entre cuentas</h2>
          <button
            type="button"
            aria-label="Cerrar ventana"
            onClick={() => dialog.current?.close()}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-xl text-[var(--muted)] hover:bg-[var(--raised)]"
          >
            ×
          </button>
        </div>
        {open && <TransferForm balances={balances} accounts={accounts} initialRequestId={requestId} quote={quote} />}
      </dialog>
    </>
  );
}
