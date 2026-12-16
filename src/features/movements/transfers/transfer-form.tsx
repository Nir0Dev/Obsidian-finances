"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useFormStatus } from "react-dom";
import type { Account } from "@/features/accounts/accounts";
import type { TransferState } from "@/features/movements/transfers/transfers";
import { clearValidControl, FormFeedback, markInvalidControl, positiveAmountHelp, positiveAmountPattern } from "@/components/form-feedback";
import { createTransferAction } from "./actions";

const initial: TransferState = { status: "idle", message: "" };
const control = "mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white outline-none focus:border-white/40";

function todayInArgentina(): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (type: string) => parts.find(part => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function TransferForm({

  accounts,
  initialRequestId,
  fixedSourceId,
}: {
  accounts: Account[];
  initialRequestId: string;
  fixedSourceId?: string;
}) {
  const [state, action] = useActionState(createTransferAction, initial);
  const feedbackId = useId();
  const amountHelpId = useId();
  const eligibleSource = accounts.find(account => accounts.some(other => other.id !== account.id && other.currency_code === account.currency_code));
  const [sourceId, setSourceId] = useState(
    fixedSourceId ?? eligibleSource?.id ?? accounts[0]?.id ?? "",
  );
  const [targetId, setTargetId] = useState("");
  const requestId = useRef<HTMLInputElement>(null);
  const amount = useRef<HTMLInputElement>(null);
  const note = useRef<HTMLInputElement>(null);
  const source = accounts.find(account => account.id === sourceId);
  const destinations = accounts.filter(account => account.id !== sourceId && account.currency_code === source?.currency_code);
  const selectedTarget = destinations.some(account => account.id === targetId) ? targetId : destinations[0]?.id ?? "";
  const canSave = Boolean(source && selectedTarget);

  useEffect(() => {
    if (state.status === "success") {
      if (amount.current) amount.current.value = "";
      if (note.current) note.current.value = "";
      if (requestId.current) requestId.current.value = crypto.randomUUID();
    }
  }, [state]);

  return <form action={action} aria-describedby={state.status === "error" ? feedbackId : undefined} onInvalid={markInvalidControl} onInput={clearValidControl} className="grid gap-4 sm:grid-cols-2">
    <input ref={requestId} type="hidden" name="id" defaultValue={initialRequestId} />
    {fixedSourceId ? (
      <div className="block">
        <span className="text-xs text-[var(--muted)]">Desde</span>
        <p className="mt-2 text-sm text-white">
          {source?.name ?? "Cuenta"} · {source?.currency_code ?? ""}
        </p>
        <input type="hidden" name="account_id" value={sourceId} />
      </div>
    ) : (
      <label className="block">
        <span className="text-xs text-[var(--muted)]">Desde</span>
        <select
          className={control}
          name="account_id"
          value={sourceId}
          onChange={(event) => setSourceId(event.target.value)}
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
    <label className="block"><span className="text-xs text-[var(--muted)]">Hacia</span><select className={control} name="transfer_account_id" value={selectedTarget} onChange={event => setTargetId(event.target.value)} required>{destinations.map(account => <option key={account.id} value={account.id}>{account.name} · {account.currency_code}</option>)}</select></label>
    <label className="block"><span className="text-xs text-[var(--muted)]">Importe</span><input ref={amount} className={control} name="amount" inputMode="decimal" required pattern={positiveAmountPattern} title={positiveAmountHelp} aria-describedby={amountHelpId} placeholder="0,00" /><span id={amountHelpId} className="mt-2 block text-xs text-[var(--subtle)]">Mayor que cero, hasta dos decimales y sin separadores de miles.</span></label>
    <label className="block"><span className="text-xs text-[var(--muted)]">Fecha</span><input className={control} name="occurred_at" type="date" required defaultValue={todayInArgentina()} /></label>
    <label className="block sm:col-span-2"><span className="text-xs text-[var(--muted)]">Descripción (opcional)</span><input ref={note} className={control} name="note" maxLength={240} placeholder="Ej. Pasar dinero entre cuentas" /></label>
    {!canSave && <div className="text-sm text-[var(--muted)] sm:col-span-2"><p>Necesitás otra cuenta en {source?.currency_code ?? "la misma moneda"} para recibir la transferencia.</p><Link href="/dashboard/accounts" className="mt-2 inline-flex min-h-11 items-center underline">Crear otra cuenta</Link>{!fixedSourceId && eligibleSource && <button type="button" className="ml-3 min-h-11 underline" onClick={() => setSourceId(eligibleSource.id)}>Usar cuentas en {eligibleSource.currency_code}</button>}</div>}
    <div className="flex flex-wrap items-center gap-3 sm:col-span-2"><Submit disabled={!canSave} /><FormFeedback id={feedbackId} state={state} /></div>
  </form>;
}

function Submit({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending || disabled} className="button-primary disabled:opacity-60">{pending ? "Transfiriendo…" : "Registrar transferencia"}</button>;
}
