"use client";

import { useRef, useState } from "react";
import type { Account } from "@/features/accounts/accounts";
import type { Category } from "@/features/categories/categories";
import { decimalToCents, formatMoney } from "@/lib/money";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import { fixedPaymentReference, type MovementFeedItem } from "@/features/movements/transactions/transactions";
import { DeleteTransaction, FixedPaymentDateForm, TransactionForm } from "./transaction-form";
import { PaymentLogo } from "@/features/accounts/payment-logo";

type Panel = "edit" | "delete" | null;

export function MovementCard({
  item,
  accounts,
  categories,
  balances,
  cardLabel,
}: {
  item: MovementFeedItem;
  accounts: Account[];
  categories: Category[];
  balances?: ReadonlyMap<string, bigint>;
  cardLabel?: string;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const menuTrigger = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  const transaction = item.data;
  const fixedPayment = Boolean(transaction.fixed_expense_id);
  const accountName = (id: string | null) =>
    accounts.find((account) => account.id === id)?.name ?? "Sin método";
  const categoryName =
    categories.find((category) => category.id === transaction.category_id)?.name ?? "Categoría";

  const title = cardLabel ?? categoryName;
  const amount = formatMoney(
    decimalToCents(transaction.amount),
    transaction.currency_code,
  );
  const modalTitleId = `movement-modal-${transaction.id}`;
  const reference = fixedPaymentReference(transaction.fixed_payment_details, transaction.currency_code);

  function openPanel(next: Exclude<Panel, null>) {
    menu.current?.removeAttribute("open");
    setPanel(next);
    dialog.current?.showModal();
  }

  function closePanel() {
    dialog.current?.close();
  }

  return (
    <li className="px-4 py-3 sm:px-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <div className="min-w-0 flex-[1_1_9rem]">
          <p className="[overflow-wrap:anywhere] text-sm font-medium text-[var(--ink)]">{title}</p>
          <p className="mt-1 [overflow-wrap:anywhere] text-xs text-[var(--muted)]">
            <PaymentLogo name={accountName(transaction.account_id)} />{accountName(transaction.account_id)} ·{" "}
            {transaction.kind === "income" ? "Ingreso" : "Gasto"}
          </p>
          {transaction.note && (
            <p className="mt-1 [overflow-wrap:anywhere] text-xs text-[var(--subtle)]">
              {transaction.note}
            </p>
          )}
          {reference && (
            <p className="mt-1 [overflow-wrap:anywhere] text-xs text-[var(--subtle)]">
              {reference}
            </p>
          )}
        </div>

        <div className="ml-auto flex min-w-0 max-w-full items-center gap-2">
          <p
            className={`min-w-0 text-right [overflow-wrap:anywhere] text-sm font-medium tabular-nums ${
              transaction.kind === "income"
                ? "text-[var(--positive)]"
                : "text-[var(--negative)]"
            }`}
          >
            {transaction.kind === "income" ? "+" : "−"}
            {amount}
          </p>

          {!cardLabel && <details ref={menu} className="relative shrink-0">
            <summary
              ref={menuTrigger}
              aria-label={`Acciones de ${title}`}
              className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center rounded-md text-xl text-[var(--muted)] hover:bg-white/[0.05] hover:text-white"
            >
              <span aria-hidden="true">⋯</span>
            </summary>

            <div className="absolute bottom-full right-0 z-40 mb-2 lg:bottom-auto lg:top-full lg:mb-0 lg:mt-2 w-44 rounded-lg border border-[var(--line)] bg-[var(--panel)] p-1 shadow-xl">
              <button
                type="button"
                onClick={() => openPanel("edit")}
                className="block w-full rounded px-3 py-2 text-left text-sm text-white hover:bg-white/[0.05]"
              >
                {fixedPayment ? "Corregir fecha" : "Editar"}
              </button>
              <button
                type="button"
                onClick={() => openPanel("delete")}
                className="block w-full rounded px-3 py-2 text-left text-sm text-[var(--negative)] hover:bg-white/[0.05]"
              >
                {fixedPayment ? "Anular pago" : "Eliminar"}
              </button>
            </div>
          </details>}
        </div>
      </div>

      <dialog
        ref={dialog}
        aria-labelledby={modalTitleId}
        onClose={() => {
          setPanel(null);
          menuTrigger.current?.focus();
        }}
        onClick={closeDialogOnBackdropClick}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[min(92vw,40rem)] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 text-[var(--ink)] shadow-2xl backdrop:bg-black/70 sm:p-8"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <h2 id={modalTitleId} className="text-xl font-medium text-white">
            {fixedPayment
              ? (panel === "edit" ? "Corregir fecha de pago" : "Anular pago")
              : (panel === "edit" ? "Editar movimiento" : "Eliminar movimiento")}
          </h2>
          <button
            type="button"
            onClick={closePanel}
            aria-label="Cerrar ventana"
            className="rounded-md px-2 py-1 text-xl text-[var(--muted)] hover:bg-white/[0.05] hover:text-white"
          >
            ×
          </button>
        </div>

        {panel === "edit" && (
          <>
            {reference && <p className="mb-4 text-sm text-[var(--muted)] [overflow-wrap:anywhere]">{reference}</p>}
            {fixedPayment ? <FixedPaymentDateForm transaction={transaction} /> : <TransactionForm
              transaction={transaction}
              accounts={accounts}
              categories={categories}
              balances={balances}
            />}
          </>
        )}

        {panel === "delete" && (
          <DeleteTransaction
            transaction={transaction}
            accountName={accountName(transaction.account_id)}
            categoryName={categoryName}
            onCancel={closePanel}
          />
        )}
      </dialog>
    </li>
  );
}
