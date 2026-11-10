"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import type { Account } from "@/lib/accounts";
import type { Category } from "@/lib/categories";
import type { Transaction, TransactionKind, TransactionState } from "@/lib/transactions";
import { createTransactionAction, deleteTransactionAction, updateTransactionAction } from "./actions";

const initial: TransactionState = { status: "idle", message: "" };
const control = "mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white outline-none focus:border-white/40";
const dateInArgentina = (date: Date) => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
};

export function TransactionForm({ accounts, categories, transaction }: { accounts: Account[]; categories: Category[]; transaction?: Transaction }) {
  const [state, action] = useActionState(transaction ? updateTransactionAction : createTransactionAction, initial);
  const [kind, setKind] = useState<TransactionKind>(transaction?.kind ?? "expense");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (!transaction && state.status === "success") form.current?.reset(); }, [transaction, state]);
  const available = categories.filter(category => category.kind === kind);
  const canSave = accounts.length > 0 && available.length > 0;
  return <form action={action} ref={form} className="grid gap-4 sm:grid-cols-2">
    {transaction && <input type="hidden" name="id" value={transaction.id} />}
    <label className="block"><span className="text-xs text-[var(--muted)]">Tipo</span><select className={control} name="kind" value={kind} onChange={event => setKind(event.target.value as TransactionKind)}><option value="expense">Gasto</option><option value="income">Ingreso</option></select></label>
    <label className="block"><span className="text-xs text-[var(--muted)]">Importe</span><input className={control} name="amount" inputMode="decimal" required defaultValue={transaction?.amount ?? ""} placeholder="0,00" /></label>
    <label className="block"><span className="text-xs text-[var(--muted)]">Cuenta</span><select className={control} name="account_id" defaultValue={transaction?.account_id ?? accounts[0]?.id} required>{accounts.map(account => <option key={account.id} value={account.id}>{account.name} · {account.currency_code}</option>)}</select></label>
    <label className="block"><span className="text-xs text-[var(--muted)]">Categoría</span><select key={kind} className={control} name="category_id" defaultValue={transaction?.kind === kind ? transaction.category_id : available[0]?.id} required>{available.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
    <label className="block"><span className="text-xs text-[var(--muted)]">Fecha</span><input className={control} name="occurred_at" type="date" required defaultValue={transaction ? dateInArgentina(new Date(transaction.occurred_at)) : dateInArgentina(new Date())} /></label>
    <label className="block"><span className="text-xs text-[var(--muted)]">Descripción (opcional)</span><input className={control} name="note" maxLength={240} defaultValue={transaction?.note ?? ""} placeholder="Ej. Compra semanal" /></label>
    {!canSave && <p className="text-xs text-[var(--muted)] sm:col-span-2">Necesitás una cuenta y una categoría de {kind === "expense" ? "gasto" : "ingreso"}.</p>}
    <div className="flex flex-wrap items-center gap-3 sm:col-span-2"><Submit label={transaction ? "Guardar cambios" : "Crear movimiento"} disabled={!canSave} /><p role="status" className={`text-xs ${state.status === "error" ? "text-[var(--negative)]" : "text-[var(--positive)]"}`}>{state.message}</p></div>
  </form>;
}

export function DeleteTransaction({ id }: { id: string }) {
  const [state, action] = useActionState(deleteTransactionAction, initial);
  return <details><summary className="cursor-pointer text-xs text-[var(--negative)]">Eliminar</summary><form action={action} className="mt-3 space-y-3 rounded-md border border-[var(--line)] p-3"><input type="hidden" name="id" value={id} /><p className="text-xs text-[var(--muted)]">El saldo se recalculará al eliminarlo.</p><Submit label="Confirmar eliminación" /><p role="status" className="text-xs text-[var(--negative)]">{state.message}</p></form></details>;
}

function Submit({ label, disabled = false }: { label: string; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending || disabled} className="button-primary disabled:opacity-60">{pending ? "Guardando…" : label}</button>;
}
