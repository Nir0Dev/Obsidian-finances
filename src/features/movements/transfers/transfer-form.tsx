"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useFormStatus } from "react-dom";
import type { Account } from "@/features/accounts/accounts";
import { dollarTypes } from "@/features/exchange/exchange";
import type { Quote } from "@/features/exchange/exchange-server";
import { convertedTransferAmount, type TransferState } from "@/features/movements/transfers/transfers";
import { centsToDecimal, decimalToCents, formatMoney, parsePositiveAmount } from "@/lib/money";
import { clearValidControl, FormFeedback, markInvalidControl, positiveAmountHelp, positiveAmountPattern } from "@/components/form-feedback";
import { createTransferAction } from "./actions";

export type TransferBalances = ReadonlyMap<string, { total: bigint; reserved: bigint }>;

const initial: TransferState = { status: "idle", message: "" };
const control = "mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white outline-none focus:border-white/40";

function todayInArgentina(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find(part => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function TransferForm({
  accounts,
  balances,
  initialRequestId,
  fixedSourceId,
  quote,
}: {
  accounts: Account[];
  balances: TransferBalances;
  initialRequestId: string;
  fixedSourceId?: string;
  quote?: Quote | null;
}) {
  const [state, action] = useActionState(createTransferAction, initial);
  const feedbackId = useId();
  const amountHelpId = useId();
  const amountId = useId();
  const sourceBalanceId = useId();
  const amountInput = useRef<HTMLInputElement>(null);
  const [sourceId, setSourceId] = useState(fixedSourceId ?? accounts[0]?.id ?? "");
  const [targetId, setTargetId] = useState("");
  const [sourceAmount, setSourceAmount] = useState("");
  const requestId = useRef<HTMLInputElement>(null);
  const note = useRef<HTMLInputElement>(null);

  const source = accounts.find(account => account.id === sourceId);
  const sourceBalance = source ? balances.get(source.id) : undefined;
  const fullAmount = sourceBalance ? parsePositiveAmount(centsToDecimal(sourceBalance.total)) : null;
  const sourceHeading = (
    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
      <span className="text-[var(--muted)]">Desde (egreso)</span>
      {source && sourceBalance && <span id={sourceBalanceId} className="font-medium tabular-nums text-[var(--ink)] [overflow-wrap:anywhere]">
        Saldo total: {formatMoney(sourceBalance.total, source.currency_code)}
      </span>}
    </span>
  );
  const destinations = accounts.filter(account => account.id !== sourceId);
  const selectedTarget = destinations.some(account => account.id === targetId)
    ? targetId
    : destinations[0]?.id ?? "";
  const target = destinations.find(account => account.id === selectedTarget);
  const crossCurrency = Boolean(source && target && source.currency_code !== target.currency_code);

  const destinationAmount = crossCurrency && source && target
    ? convertedTransferAmount(sourceAmount, source.currency_code, target.currency_code, quote?.rate ?? null)
    : null;
  const hasDestinations = Boolean(source && target);
  const canSave = hasDestinations && (!crossCurrency || destinationAmount !== null);

  useEffect(() => {
    if (state.status === "success") {
      if (note.current) note.current.value = "";
      if (requestId.current) requestId.current.value = crypto.randomUUID();
    }
  }, [state]);

  return (
    <form
      action={action}
      aria-describedby={state.status === "error" ? feedbackId : undefined}
      onInvalid={markInvalidControl}
      onInput={clearValidControl}
      className="grid gap-4 sm:grid-cols-2"
    >
      <input ref={requestId} type="hidden" name="id" defaultValue={initialRequestId} />
      <div className="min-w-0">
      {fixedSourceId ? (
        <div className="block">
          {sourceHeading}
          <p className="mt-2 text-sm text-white">
            {source?.name ?? "Cuenta"} · {source?.currency_code ?? ""}
          </p>
          <input type="hidden" name="account_id" value={sourceId} />
        </div>
      ) : (
        <label className="block">
          {sourceHeading}
          <select
            className={control}
            name="account_id"
            value={sourceId}
            aria-describedby={sourceBalance ? sourceBalanceId : undefined}
            onChange={(event) => {
              setSourceId(event.target.value);
              setSourceAmount("");
            }}
            required
          >
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} · {account.currency_code}
              </option>
            ))}
          </select>
        </label>
      )}
        {source && sourceBalance && sourceBalance.reserved > 0n && (
          <p className="mt-2 text-xs text-[var(--muted)]">El total incluye {formatMoney(sourceBalance.reserved, source.currency_code)} reservado para objetivos.</p>
        )}
      </div>

      <label className="block">
        <span className="block text-xs text-[var(--muted)]">Hacia (ingreso)</span>
        <select
          className={control}
          name="transfer_account_id"
          value={selectedTarget}
          onChange={event => {
            setTargetId(event.target.value);
          }}
          required
        >
          {destinations.map(account => (
            <option key={account.id} value={account.id}>
              {account.name} · {account.currency_code}
            </option>
          ))}
        </select>
      </label>

      <div className="min-w-0">
        <label htmlFor={amountId} className="text-xs text-[var(--muted)]">
          Importe {source ? "(" + source.currency_code + ")" : ""}
        </label>
        <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <input
            ref={amountInput}
            id={amountId}
            className={control + " !mt-0 min-h-11"}
            name="amount"
            value={sourceAmount}
            onChange={e => {
              setSourceAmount(e.target.value);
            }}
            inputMode="decimal"
            required
            pattern={positiveAmountPattern}
            title={positiveAmountHelp}
            aria-describedby={amountHelpId}
            placeholder="0,00"
          />
          <button type="button" disabled={fullAmount === null}
            aria-label="Usar el 100 % del saldo de egreso"
            className="button-secondary min-h-11 shrink-0 whitespace-nowrap !px-3 !py-2"
            onClick={() => {
              if (fullAmount === null) return;
              setSourceAmount(fullAmount);
              amountInput.current?.removeAttribute("aria-invalid");
            }}>
            100 %
          </button>
        </div>
        <p id={amountHelpId} className="mt-2 text-xs text-[var(--subtle)]">
          Mayor que cero, hasta dos decimales y sin separadores de miles.
        </p>
      </div>

      <label className="block">
        <span className="text-xs text-[var(--muted)]">Fecha</span>
        <input className={control} name="occurred_at" type="date" required defaultValue={todayInArgentina()} />
      </label>

      {crossCurrency && target && (
        <div className="min-w-0 rounded-xl border border-[var(--line)] bg-[var(--canvas)] p-3 sm:col-span-2">
          <span className="block text-xs text-[var(--muted)]">Importe en destino ({target.currency_code})</span>
          <output htmlFor={amountId} aria-live="polite" className="mt-1 block text-sm font-medium text-[var(--ink)] tabular-nums [overflow-wrap:anywhere]">
            {!quote ? "Cotización no disponible."
              : destinationAmount ? formatMoney(decimalToCents(destinationAmount), target.currency_code)
              : parsePositiveAmount(sourceAmount) ? "El importe convertido no se puede registrar."
              : "Ingresá el importe de origen para ver la conversión."}
          </output>
          {quote && <>
            <input type="hidden" name="quote_rate" value={quote.rate} />
            <input type="hidden" name="quote_type" value={quote.type} />
            <p className="mt-1 text-xs text-[var(--muted)]">
              Conversión automática con dólar {dollarTypes[quote.type].toLowerCase()}: ARS {Number(quote.rate).toLocaleString("es-AR")} por USD.
              {quote.stale && " Cotización desactualizada."}
            </p>
          </>}
        </div>
      )}

      <label className="block sm:col-span-2">
        <span className="text-xs text-[var(--muted)]">Descripción (opcional)</span>
        <input ref={note} className={control} name="note" maxLength={240} placeholder="Ej. Pasar dinero entre cuentas" />
      </label>

      <p className="text-xs text-[var(--muted)] sm:col-span-2">
        Se registrará un egreso en la cuenta de origen y un ingreso en la cuenta de destino bajo la categoría «Traspaso entre cuentas».
      </p>

      {!hasDestinations && (
        <div className="text-sm text-[var(--muted)] sm:col-span-2">
          <p>Necesitás al menos dos cuentas propias para mover saldo.</p>
          <Link href="/dashboard/accounts" className="mt-2 inline-flex min-h-11 items-center underline">Crear otra cuenta</Link>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Submit disabled={!canSave} />
        <FormFeedback id={feedbackId} state={state} />
      </div>
    </form>
  );
}

function Submit({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending || disabled} className="button-primary disabled:opacity-60">
      {pending ? "Moviendo saldo…" : "Mover saldo"}
    </button>
  );
}
