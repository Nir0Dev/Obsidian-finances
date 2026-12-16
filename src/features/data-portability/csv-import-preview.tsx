"use client";

import { DialogSuccess } from "@/components/dialog-success";

import { startTransition, useActionState, useRef, useState } from "react";
import { useUser } from "@clerk/nextjs";
import { suggestsOwnTransfer } from "@/features/data-portability/import-owner";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import type { CsvPreviewRow, CsvPreviewState } from "@/features/data-portability/finance-csv-import";
import { previewCsvAction, confirmImportAction, createImportAccount } from "./preview-csv-action";

const initialState: CsvPreviewState = { status: "idle", message: "", rows: [], totalRows: 0, invalidRows: 0, skippedAccountRows: 0 };
const control = "mt-1 w-full min-w-0 rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2 text-sm text-[var(--ink)]";

function Review({ preview }: { preview: CsvPreviewState }) {
  const [rows, setRows] = useState(() => preview.rows.map(row => ({ ...row, selected: !row.duplicate && row.issues.length === 0 })));
  const [result, confirm, pending] = useActionState(confirmImportAction, { status: "idle" as const, message: "" });
  function edit(index: number, field: keyof CsvPreviewRow, value: string) {
    setRows(current => current.map((row, position) => position === index ? { ...row, [field]: value, issues: [] } : row));
  }
  const { user } = useUser();
  const [ownerOverride, setOwner] = useState<string | null>(null);
  const owner = ownerOverride ?? user?.fullName ?? "";
  const [accounts, setAccounts] = useState(preview.accounts ?? []);
  const [accountMessage, create, creating] = useActionState(async (_: string, form: FormData) => {
    try {
      const result = await createImportAccount(form);
      if (!result.account) return result.error ?? "No se pudo crear la cuenta.";
      const account = result.account;
      setAccounts(current => [...current, account]);
      setRows(current => current.map(row => {
        if (row.currency !== account.currency) return row;
        const matches = (value: string) => value.trim().toLowerCase() === account.name.toLowerCase();
        return { ...row, account: matches(row.account) ? account.id : row.account,
          destination: matches(row.destination) ? account.id : row.destination };
      }));
      return "Cuenta disponible para asignar a los movimientos.";
    } catch { return "Revisá Patrimonio antes de volver a crear la cuenta."; }
  }, "");
  const names = [...new Set(rows.flatMap(row => [row.account, row.destination]).filter(name => name && !accounts.some(a => a.id === name)))];
  const selected = rows.filter(row => row.selected);
  if (result.status === "success") return <><DialogSuccess state={result} /><p role="status" className="mt-6 text-[var(--positive)]">{result.message}</p></>;

  return (
    <>
    <details className="mt-4"><summary>Crear cuenta para estos movimientos</summary>
      <form action={create} className="grid gap-2">
        <label>Nombre de la cuenta<input required name="name" maxLength={120} list="import-account-names" className={control} /></label>
        <datalist id="import-account-names">{names.map(name => <option key={name} value={name} />)}</datalist>
        <label>Tipo<select name="kind" className={control}><option value="bank">Banco</option><option value="wallet">Billetera virtual</option><option value="cash">Efectivo</option><option value="other">Otra</option></select></label>
        <label>Moneda<select name="currency_code" className={control}><option>ARS</option><option>USD</option></select></label>
        <button disabled={creating} className="button-secondary">Crear cuenta ahora con saldo inicial cero</button>
        <p role="status">{accountMessage}</p>
      </form>
    </details>
    <label className="mt-3 block">Nombre del titular en el extracto<input className={control} value={owner} onChange={e => setOwner(e.target.value)} /></label>
    <form action={confirm} className="mt-6 space-y-5">
      <p className="text-sm text-[var(--muted)]">{rows.length} filas; {preview.skippedAccountRows} filas de cuenta omitidas. Revisá las cuentas de origen y destino antes de confirmar.</p>
      <fieldset disabled={pending} className="max-h-[48vh] space-y-4 overflow-y-auto pr-1 disabled:opacity-60">
        <legend className="sr-only">Movimientos a revisar</legend>
        {rows.map((row, index) => (
          <fieldset key={index} className="rounded-lg border border-[var(--line)] p-3 sm:p-4">
            <legend className="px-1 text-sm">{row.sheet && `${row.sheet} · `}Fila {row.line}</legend>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={row.selected} onChange={event => setRows(current => current.map((item, position) => position === index ? { ...item, selected: event.target.checked } : item))} /> Incluir este movimiento</label>
            {row.kind !== "transfer" && suggestsOwnTransfer(row.description, owner) && <button type="button" className="button-secondary" onClick={() => setRows(current => current.map((item, pos) => pos !== index ? item : {
              ...item, kind: "transfer", account: item.kind === "income" ? "" : item.account,
              destination: item.kind === "income" ? item.account : "", category: "", selected: false, issues: [],
            }))}>Coincide el titular · revisar como transferencia propia</button>}
            {row.duplicate && <p className="mt-2 text-sm text-[var(--negative)]">Posible duplicado. Está excluido inicialmente; si lo incluís, confirmá expresamente que querés duplicarlo.</p>}
            {row.issues.length > 0 && <p className="mt-2 text-sm text-[var(--negative)]">{row.issues.join(" ")}</p>}
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-sm">Fecha<input type="date" className={control} value={row.date} onChange={event => edit(index, "date", event.target.value)} /></label>
              <label className="text-sm">Tipo<select className={control} value={row.kind} onChange={event => { edit(index, "kind", event.target.value); edit(index, "category", ""); edit(index, "destination", ""); }}><option value="">Elegir tipo</option><option value="income">Ingreso</option><option value="expense">Gasto</option><option value="transfer">Transferencia</option></select></label>
              <label className="text-sm">Moneda<select className={control} value={row.currency} onChange={event => edit(index, "currency", event.target.value)}><option value="">Elegir moneda</option><option value="ARS">ARS</option><option value="USD">USD</option></select></label>
              <label className="text-sm">Importe<input inputMode="decimal" className={control} value={row.amount} onChange={event => edit(index, "amount", event.target.value)} placeholder="1500,00" /></label>
              <label className="text-sm">Cuenta de origen<select className={control} value={row.account} onChange={event => edit(index, "account", event.target.value)}><option value="">Elegir cuenta propia</option>{!accounts.some(account => account.id === row.account) && row.account && <option value={row.account}>Sin resolver: {row.account}</option>}{accounts.filter(account => account.currency === row.currency).map(account => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}</select></label>
              {row.kind === "transfer" ? <label className="text-sm">Cuenta destino<select className={control} value={row.destination} onChange={event => edit(index, "destination", event.target.value)}><option value="">Elegir destino</option>{accounts.filter(account => account.currency === row.currency && account.id !== row.account).map(account => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}</select></label> : <label className="text-sm">Categoría<select className={control} value={row.category} onChange={event => edit(index, "category", event.target.value)}><option value="">Elegir categoría compatible</option>{preview.categories?.filter(category => category.kind === row.kind).map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>}
              <label className="text-sm sm:col-span-2">Descripción<input className={control} maxLength={240} value={row.description} onChange={event => edit(index, "description", event.target.value)} /></label>
            </div>
          </fieldset>
        ))}
      </fieldset>
      <button type="button" disabled={pending || rows.length >= 1000} className="button-secondary" onClick={() => setRows(current => [...current, { line: current.length + 1, date: "", kind: "", account: "", destination: "", category: "", currency: "", amount: "", description: "", issues: [], selected: true }])}>Agregar fila para revisar</button>
      <input type="hidden" name="batch_id" value={preview.batchId} />
      <input type="hidden" name="rows" value={JSON.stringify(selected)} />
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="allow_duplicates" value="yes" disabled={pending} className="mt-1" />Permitir posibles duplicados: confirmo que son movimientos distintos que quiero conservar.</label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirmed" value="yes" required disabled={pending} className="mt-1" />Revisé las {selected.length} filas seleccionadas, sus importes y asociaciones. Confirmo su importación.</label>
      <button type="submit" disabled={pending || selected.length === 0} className="button-primary">{pending ? "Importando…" : `Importar ${selected.length} movimientos`}</button>
      {result.status === "error" && <p role="alert" className="text-sm text-[var(--negative)]">{result.message}</p>}
    </form>
    </>
  );
}

function Proposal({ preview, cancel }: { preview: CsvPreviewState; cancel: () => void }) {
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [result, accept, pending] = useActionState(confirmImportAction, { status: "idle" as const, message: "" });
  const [manual, setManual] = useState(false);
  const { user, isLoaded } = useUser();
  const owner = user?.fullName ?? "";
  const reason = (row: CsvPreviewRow) => {
    if (row.duplicate && skipDuplicates) return "Posible duplicado";
    if (row.kind !== "transfer" && suggestsOwnTransfer(row.description, owner)) return "Posible transferencia propia";
    return row.issues.join(" ");
  };
  const changes = preview.rows.filter(row => !reason(row));
  const skipped = preview.rows.filter(row => reason(row));
  if (manual) return <Review preview={preview} />;
  if (result.status === "success") return <><DialogSuccess state={result} /><p role="status">{result.message}</p></>;
  if (!isLoaded) return <p role="status">Preparando propuesta…</p>;
  return <section className="mt-4 space-y-4">
    <h3 className="font-medium">Cambios propuestos</h3>
    {preview.sheets && <ul className="text-sm">{preview.sheets.map(sheet => <li key={sheet.name}>{sheet.name} · {sheet.imported ? `${sheet.rows} movimientos detectados` : "Omitida: formato no reconocido o vacía"}</li>)}</ul>}
    <p>{changes.length} movimientos para agregar · {skipped.length} omitidos.</p>
    <dl className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)] p-3">
      <div className="flex justify-between gap-3 py-2"><dt>Cuentas (métodos de pago)</dt><dd>{preview.newAccounts?.length ?? 0} nuevas</dd></div>
      <div className="flex justify-between gap-3 py-2"><dt>Categorías</dt><dd>{preview.newCategories?.length ?? 0} nuevas</dd></div>
      <div className="flex justify-between gap-3 py-2"><dt>Movimientos para agregar</dt><dd>{changes.length}</dd></div>
    </dl>
    {!!preview.newAccounts?.length && <p className="text-sm">Cuentas nuevas con saldo inicial cero y tipo Otra: {preview.newAccounts.map(a => a.name + " (" + a.currency_code + ")").join(", ")}.</p>}
    {!!preview.newCategories?.length && <p className="text-sm">Categorías nuevas: {preview.newCategories.map(c => c.name + (c.kind === "income" ? " (ingreso)" : " (egreso)")).join(", ")}.</p>}
    <label className="flex gap-2"><input type="checkbox" checked={skipDuplicates} onChange={e => setSkipDuplicates(e.target.checked)} disabled={pending} />Saltar duplicados ({preview.rows.filter(row => row.duplicate).length} detectados)</label>
    {skipped.length > 0 && <details><summary>Por qué se omiten {skipped.length} filas</summary>
      <ul className="max-h-40 overflow-auto">{skipped.map(row => <li key={`${row.sheet ?? ""}-${row.line}`}>{row.sheet && `${row.sheet} · `}Fila {row.line} · {reason(row)}</li>)}</ul></details>}
    {preview.skippedAccountRows > 0 && <p>{preview.skippedAccountRows} filas de saldo inicial omitidas.</p>}
    <form action={accept} className="flex flex-wrap gap-2">
      <input type="hidden" name="automatic" value="yes" />
      <input type="hidden" name="skip_duplicates" value={skipDuplicates ? "yes" : "no"} />
      <input type="hidden" name="new_accounts" value={JSON.stringify(preview.newAccounts ?? [])} />
      <input type="hidden" name="new_categories" value={JSON.stringify(preview.newCategories ?? [])} />
      <input type="hidden" name="batch_id" value={preview.batchId} />
      <input type="hidden" name="rows" value={JSON.stringify(changes)} />
      <input type="hidden" name="confirmed" value="yes" />
      <button className="button-primary" disabled={pending || !changes.length}>{pending ? "Guardando…" : "Aceptar cambios"}</button>
      <button type="button" className="button-secondary" disabled={pending} onClick={cancel}>Cancelar</button>
    </form>
    {result.status === "error" && <p role="alert">{result.message}</p>}
    {skipped.length > 0 && <button className="button-secondary" disabled={pending} onClick={() => setManual(true)}>Resolver filas manualmente</button>}
  </section>;
}

export function CsvImportPreview() {
  const [version, reset] = useState(0);
  return <ImportPicker key={version} reset={() => reset(value => value + 1)} />;
}

function ImportPicker({ reset }: { reset: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [state, action, pending] = useActionState(previewCsvAction, initialState);
  return <>
    <button type="button" className="button-secondary" onClick={() => input.current?.click()}>Importar CSV / Excel</button>
    <input hidden ref={input} type="file" accept=".csv,.xlsx,.xls" onChange={event => {
      const file = event.currentTarget.files?.[0];
      if (!file) return;
      const form = new FormData();
      form.set("file", file);
      dialog.current?.showModal();
      startTransition(() => action(form));
    }} />
    <dialog ref={dialog} aria-labelledby="csv-preview-title" onClose={reset} onClick={closeDialogOnBackdropClick} className="fixed inset-0 m-auto max-h-[90dvh] w-[min(94vw,48rem)] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 text-[var(--ink)] shadow-2xl backdrop:bg-black/70 sm:p-8">
      <div className="mb-5 flex items-start justify-between gap-4"><h2 id="csv-preview-title" className="text-xl font-medium">Revisar e importar movimientos</h2><button type="button" aria-label="Cerrar sin importar más movimientos" onClick={() => dialog.current?.close()} className="rounded-md px-2 py-1 text-xl text-[var(--muted)]">×</button></div>
      {pending && <p role="status">Analizando archivo…</p>}
      {state.status === "error" && <p role="alert">{state.message}</p>}
      {state.status === "ready" && <Proposal preview={state} cancel={() => dialog.current?.close()} />}
    </dialog>
  </>;
}
