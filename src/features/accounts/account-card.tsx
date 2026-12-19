"use client";

import { useRef, useState } from "react";
import type { Account } from "@/features/accounts/accounts";
import type { AccountMethod } from "@/features/settings/account-methods";
import type { AccountTemplate } from "@/features/settings/account-templates";
import type { Quote } from "@/features/exchange/exchange-server";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import { TransferForm, type TransferBalances } from "../movements/transfers/transfer-form";
import { AccountForm } from "./account-form";
import { PaymentLogo } from "./payment-logo";
import { ClearAccount } from "./clear-account";
import { DeleteAccount } from "./delete-account";

type Panel = "transfer" | "edit" | "clear" | "delete" | null;

export function AccountCard({
  account,
  accounts,
  transferBalances,
  kindLabel,
  currentBalance,
  currentBalanceValue,
  isNegative,
  reservation,
  openingBalance,
  movementCount,
  initialRequestId,
  templates,
  methods,
  quote,
}: {
  account: Account;
  accounts: Account[];
  transferBalances: TransferBalances;
  kindLabel: string;
  currentBalance: string;
  currentBalanceValue: string;
  isNegative: boolean;
  reservation?: { reserved: string; available: string };
  openingBalance: string;
  movementCount: number;
  initialRequestId: string;
  templates: AccountTemplate[];
  methods: AccountMethod[];
  quote?: Quote | null;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const [requestId, setRequestId] = useState(initialRequestId);
  const menu = useRef<HTMLDetailsElement>(null);
  const menuTrigger = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  function openPanel(next: Exclude<Panel, null>) {
    menu.current?.removeAttribute("open");
    if (next === "transfer") setRequestId(crypto.randomUUID());
    setPanel(next);
    dialog.current?.showModal();
  }

  function closePanel() {
    dialog.current?.close();
  }

  const title =
    panel === "transfer" ? "Mover saldo entre cuentas" :
    panel === "edit" ? "Editar cuenta" :
    panel === "clear" ? "Vaciar movimientos" :
    "Eliminar cuenta";

  return (
    <div role="listitem" className="border-t border-[var(--line)] px-4 py-3 first:border-t-0 sm:px-6">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:gap-6">
        <div className="min-w-0">
          <p className="[overflow-wrap:anywhere] text-sm font-medium text-[var(--ink)]">
            <PaymentLogo name={account.name} size={28} icon={account.icon} iconColor={account.icon_color} />{account.name}
          </p>
          <p className="mt-1 text-xs text-[var(--subtle)]">
            {kindLabel} · {account.currency_code}
          </p>
        </div>

        <div className="flex min-w-0 max-w-[55vw] items-center gap-1 sm:max-w-none sm:gap-3">
          <div className="min-w-0 text-right">
            <p className="sr-only">Saldo actual</p>
            <p className={`[overflow-wrap:anywhere] text-sm font-medium tabular-nums ${isNegative ? "text-[var(--negative)]" : "text-[var(--action)]"}`}>
              {currentBalance}
            </p>
            {reservation && <dl className="mt-1 text-xs text-[var(--muted)] tabular-nums [overflow-wrap:anywhere]">
              <div><dt className="inline">Reservado </dt><dd className="inline">{reservation.reserved}</dd></div>
              <div><dt className="inline">Disponible </dt><dd className="inline">{reservation.available}</dd></div>
            </dl>}
          </div>

          <details ref={menu} className="relative shrink-0">
            <summary
              ref={menuTrigger}
              aria-label={`Acciones de ${account.name}`}
              className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center rounded-md text-xl text-[var(--muted)] hover:bg-white/[0.05] hover:text-white"
            >
              <span aria-hidden="true">⋯</span>
            </summary>

            <div className="absolute bottom-full right-0 z-40 mb-2 lg:bottom-auto lg:top-full lg:mb-0 lg:mt-2 w-52 rounded-lg border border-[var(--line)] bg-[var(--panel)] p-1 shadow-xl">
              <button type="button" onClick={() => openPanel("edit")} className="block w-full rounded px-3 py-2 text-left text-sm text-white hover:bg-white/[0.05]">
                Editar
              </button>
              <button type="button" onClick={() => openPanel("transfer")} className="block w-full rounded px-3 py-2 text-left text-sm text-white hover:bg-white/[0.05]">
                Mover saldo entre cuentas
              </button>
              <button type="button" onClick={() => openPanel("clear")} className="block w-full rounded px-3 py-2 text-left text-sm text-white hover:bg-white/[0.05]">
                Vaciar movimientos
              </button>
              <button type="button" onClick={() => openPanel("delete")} className="block w-full rounded px-3 py-2 text-left text-sm text-[var(--negative)] hover:bg-white/[0.05]">
                Eliminar
              </button>
            </div>
          </details>
        </div>
      </div>

      <dialog
        ref={dialog}
        aria-labelledby={`account-dialog-title-${account.id}`}
        onClose={() => {
          setPanel(null);
          menuTrigger.current?.focus();
        }}
        onClick={closeDialogOnBackdropClick}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[min(92vw,40rem)] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 text-[var(--ink)] shadow-2xl backdrop:bg-black/70 sm:p-8"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <p className="break-words text-sm text-[var(--muted)]">{account.name}</p>
            <h2
              id={`account-dialog-title-${account.id}`}
              className="mt-2 text-xl font-medium text-white"
            >
              {title}
            </h2>
          </div>

          <button
            type="button"
            onClick={closePanel}
            aria-label="Cerrar ventana"
            className="rounded-md px-2 py-1 text-xl text-[var(--muted)] hover:bg-white/[0.05] hover:text-white"
          >
            ×
          </button>
        </div>

        {panel === "transfer" && (
          <TransferForm
            accounts={accounts}
            balances={transferBalances}
            initialRequestId={requestId}
            fixedSourceId={account.id}
            quote={quote}
          />
        )}

        {panel === "edit" && (
          <AccountForm
            key={`${account.id}:${account.name}:${account.kind}:${account.currency_code}:${account.icon ?? ""}:${account.icon_color ?? ""}`}
            account={account}
            templates={templates}
            methods={methods}
            currentBalance={currentBalanceValue}
          />
        )}

        {panel === "clear" && (
          <ClearAccount
            id={account.id}
            name={account.name}
            openingBalance={openingBalance}
            movementCount={movementCount}
          />
        )}

        {panel === "delete" && <DeleteAccount id={account.id} />}
      </dialog>
    </div>
  );
}
