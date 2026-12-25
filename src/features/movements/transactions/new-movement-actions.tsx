"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import type { Account } from "@/features/accounts/accounts";
import type { Category } from "@/features/categories/categories";
import type { Quote } from "@/features/exchange/exchange-server";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import { TransactionForm } from "./transaction-form";
import { loadMovementOptions } from "./movement-options";

export function NewMovementActions({
  accounts = [],
  categories = [],
  quote = null,
  loadOnOpen = false,
  className = "button-primary button-create",
}: {
  accounts?: Account[];
  categories?: Category[];
  quote?: Quote | null;
  loadOnOpen?: boolean;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef(0);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [options, setOptions] = useState<{ accounts: Account[]; categories: Category[]; balances: Map<string, bigint>; quote: Quote | null } | null>(null);

  async function loadOptions() {
    const currentRequest = ++request.current;
    setLoading(true);
    setLoadError(false);
    setOptions(null);
    try {
      const result = await loadMovementOptions();
      if (request.current === currentRequest) setOptions(result);
    } catch {
      if (request.current === currentRequest) setLoadError(true);
    } finally {
      if (request.current === currentRequest) setLoading(false);
    }
  }

  function showDialog() {
    setOpen(true);
    dialog.current?.showModal();
    if (loadOnOpen) void loadOptions();
  }

  const availableAccounts = options?.accounts ?? accounts;
  const availableCategories = options?.categories ?? categories;
  const activeQuote = options ? options.quote : quote;

  return (
    <>
      <button type="button" className={className} onClick={showDialog}>
        <span>Nuevo movimiento</span>
      </button>

      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => { request.current += 1; setOpen(false); }}
        onClick={closeDialogOnBackdropClick}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[min(92vw,40rem)] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 text-[var(--ink)] shadow-2xl backdrop:bg-black/70 sm:p-8"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-xl font-medium">
            Nuevo ingreso o gasto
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

        {open && (
          loading ? (
            <p role="status" className="text-sm text-[var(--muted)]">Cargando cuentas y categorías…</p>
          ) : loadError ? (
            <div>
              <p role="alert" className="text-sm text-[var(--negative)]">No pudimos cargar las cuentas y categorías.</p>
              <button type="button" className="button-secondary mt-4" onClick={() => void loadOptions()}>Reintentar</button>
            </div>
          ) : availableAccounts.length === 0 ? (
            <Link href="/dashboard/accounts" className="text-sm underline">
              Primero creá una cuenta
            </Link>
          ) : (
            <TransactionForm accounts={availableAccounts} categories={availableCategories} balances={options?.balances} quote={activeQuote} />
          )
        )}
      </dialog>
    </>
  );
}
