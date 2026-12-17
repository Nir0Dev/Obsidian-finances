"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { DialogSuccess } from "@/components/dialog-success";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useUser } from "@clerk/nextjs";
import { inferCounterpartyAccount, suggestsOwnTransfer } from "@/features/data-portability/import-owner";
import { buildObsidianTemplateCsv, obsidianTemplateFilename } from "@/features/data-portability/template-csv-builder";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import type { CsvPreviewRow, CsvPreviewState } from "@/features/data-portability/finance-csv-import";
import { previewCsvAction, confirmImportAction, createImportAccount } from "./preview-csv-action";

const initialState: CsvPreviewState = { status: "idle", message: "", rows: [], totalRows: 0, invalidRows: 0, skippedAccountRows: 0 };
const control = "mt-1 w-full min-w-0 rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2 text-sm text-[var(--ink)]";

type ProposedAccount = NonNullable<CsvPreviewState["newAccounts"]>[number];

const kindLabels: Record<string, string> = {
  bank: "Banco",
  wallet: "Billetera",
  cash: "Efectivo",
  other: "Otra",
};

function downloadTemplateCsv(
  fileName: string | undefined,
  rows: readonly CsvPreviewRow[],
  newAccounts: readonly ProposedAccount[],
  allAccounts: readonly { id: string; name: string }[],
  allCategories: readonly { id: string; name: string }[],
) {
  const csv = buildObsidianTemplateCsv(rows, {
    accounts: newAccounts.map(a => ({
      name: a.name,
      kind: (["cash", "bank", "wallet", "other"].includes(a.kind) ? a.kind : "other") as "cash" | "bank" | "wallet" | "other",
      currency_code: (a.currency_code === "USD" ? "USD" : "ARS") as "ARS" | "USD",
      opening_balance: a.opening_balance ?? "0.00",
    })),
    accountNamesById: new Map(allAccounts.map(a => [a.id, a.name])),
    categoryNamesById: new Map(allCategories.map(c => [c.id, c.name])),
  });
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = obsidianTemplateFilename(fileName ?? "obsidian-finances");
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function Review({
  preview,
  initialRows,
  initialOwner,
  initialNewAccounts,
}: {
  preview: CsvPreviewState;
  initialRows: CsvPreviewRow[];
  initialOwner: string;
  initialNewAccounts: ProposedAccount[];
}) {
  const [rows, setRows] = useState(() =>
    initialRows.map(row => ({ ...row, selected: !row.duplicate && row.issues.length === 0 })),
  );
  const router = useRouter();
  const [result, confirm, pending] = useActionState(confirmImportAction, { status: "idle" as const, message: "" });
  useEffect(() => {
    if (result.status === "success") {
      router.push("/dashboard");
      router.refresh();
    }
  }, [result.status, router]);
  function edit(index: number, field: keyof CsvPreviewRow, value: string) {
    setRows(current =>
      current.map((row, position) => {
        if (position !== index) return row;
        const next = { ...row, [field]: value, issues: [] };
        const hasRequired =
          Boolean(next.date && next.kind && next.currency && next.amount) &&
          (next.kind === "transfer" ? true : Boolean(next.category));
        return { ...next, selected: next.selected || (!next.duplicate && hasRequired) };
      }),
    );
  }
  const { user } = useUser();
  const [ownerOverride, setOwner] = useState<string | null>(initialOwner || null);
  const owner = ownerOverride ?? user?.fullName ?? "";
  const [newAccounts] = useState<ProposedAccount[]>(initialNewAccounts);
  const [accounts, setAccounts] = useState(() => {
    const base = preview.accounts ?? [];
    const seen = new Set(base.map(a => a.id));
    const extras = initialNewAccounts
      .filter(a => !seen.has(a.id))
      .map(a => ({ id: a.id, name: a.name, currency: a.currency_code }));
    return [...base, ...extras];
  });
  const [accountMessage, create, creating] = useActionState(async (_: string, form: FormData) => {
    try {
      const created = await createImportAccount(form);
      if (!created.account) return created.error ?? "No se pudo crear la cuenta.";
      const account = created.account;
      setAccounts(current => [...current, account]);
      setRows(current => current.map(row => {
        if (row.currency !== account.currency) return row;
        const matches = (value: string) => value.trim().toLowerCase() === account.name.toLowerCase();
        return {
          ...row,
          account: matches(row.account) ? account.id : row.account,
          destination: matches(row.destination) ? account.id : row.destination,
        };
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
    <label className="mt-3 block text-sm">Nombre completo del titular en los extractos<input className={control} value={owner} onChange={e => setOwner(e.target.value)} /></label>
    <form action={confirm} className="mt-6 space-y-5">
      <p className="text-sm text-[var(--muted)]">{rows.length} filas; {preview.skippedAccountRows} filas de cuenta omitidas. Podés dejar una cuenta vacía para completarla luego desde Alertas.</p>
      <fieldset disabled={pending} className="max-h-[48vh] space-y-4 overflow-y-auto pr-1 disabled:opacity-60">
        <legend className="sr-only">Movimientos a revisar</legend>
        {rows.map((row, index) => (
          <fieldset key={index} className="rounded-lg border border-[var(--line)] p-3 sm:p-4">
            <legend className="px-1 text-sm">{row.sheet && `${row.sheet} · `}Fila {row.line}</legend>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={row.selected} onChange={event => setRows(current => current.map((item, position) => position === index ? { ...item, selected: event.target.checked } : item))} /> Incluir este movimiento</label>
            {row.kind !== "transfer" && suggestsOwnTransfer(row.description, owner, accounts, row.account) && (
              <button
                type="button"
                className="button-secondary mt-2"
                onClick={() => setRows(current => current.map((item, pos) => {
                  if (pos !== index) return item;
                  const counterparty = inferCounterpartyAccount(item.description, item.account, item.currency, accounts) ?? "";
                  return {
                    ...item,
                    kind: "transfer",
                    account: item.kind === "income" ? counterparty : item.account,
                    destination: item.kind === "income" ? item.account : counterparty,
                    category: "",
                    selected: true,
                    issues: [],
                  };
                }))}
              >
                Coincide el titular · convertir en transferencia propia
              </button>
            )}
            {row.duplicate && <p className="mt-2 text-sm text-[var(--negative)]">Posible duplicado. Está excluido inicialmente; si lo incluís, confirmá expresamente que querés duplicarlo.</p>}
            {row.issues.length > 0 && <p className="mt-2 text-sm text-[var(--negative)]">{row.issues.join(" ")}</p>}
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-sm">Fecha<input type="date" className={control} value={row.date} onChange={event => edit(index, "date", event.target.value)} /></label>
              <label className="text-sm">Tipo<select className={control} value={row.kind} onChange={event => { edit(index, "kind", event.target.value); edit(index, "category", ""); edit(index, "destination", ""); }}><option value="">Elegir tipo</option><option value="income">Ingreso</option><option value="expense">Gasto</option><option value="transfer">Transferencia</option></select></label>
              <label className="text-sm">Moneda<select className={control} value={row.currency} onChange={event => edit(index, "currency", event.target.value)}><option value="">Elegir moneda</option><option value="ARS">ARS</option><option value="USD">USD</option></select></label>
              <label className="text-sm">Importe<input inputMode="decimal" className={control} value={row.amount} onChange={event => edit(index, "amount", event.target.value)} placeholder="1500,00" /></label>
              <label className="text-sm">Cuenta de origen<select className={control} value={row.account} onChange={event => edit(index, "account", event.target.value)}><option value="">Sin cuenta (pendiente en Alertas)</option>{!accounts.some(account => account.id === row.account) && row.account && <option value={row.account}>Sin resolver: {row.account}</option>}{accounts.filter(account => account.currency === row.currency).map(account => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}</select></label>
              {row.kind === "transfer" ? <label className="text-sm">Cuenta destino<select className={control} value={row.destination} onChange={event => edit(index, "destination", event.target.value)}><option value="">Sin cuenta (pendiente en Alertas)</option>{!accounts.some(account => account.id === row.destination) && row.destination && <option value={row.destination}>Sin resolver: {row.destination}</option>}{accounts.filter(account => account.currency === row.currency && account.id !== row.account).map(account => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}</select></label> : <label className="text-sm">Categoría<select className={control} value={row.category} onChange={event => edit(index, "category", event.target.value)}><option value="">Elegir categoría compatible</option>{preview.categories?.filter(category => category.kind === row.kind).map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>}
              <label className="text-sm sm:col-span-2">Descripción<input className={control} maxLength={240} value={row.description} onChange={event => edit(index, "description", event.target.value)} /></label>
            </div>
          </fieldset>
        ))}
      </fieldset>
      <button type="button" disabled={pending || rows.length >= 1000} className="button-secondary" onClick={() => setRows(current => [...current, { line: current.length + 1, date: "", kind: "", account: "", destination: "", category: "", currency: "", amount: "", description: "", issues: [], selected: true }])}>Agregar fila para revisar</button>
      <input type="hidden" name="batch_id" value={preview.batchId} />
      <input type="hidden" name="new_accounts" value={JSON.stringify(newAccounts)} />
      <input type="hidden" name="new_categories" value={JSON.stringify(preview.newCategories ?? [])} />
      <input type="hidden" name="rows" value={JSON.stringify(selected)} />
      <input type="hidden" name="confirmed" value="yes" />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending || selected.length === 0} className="button-primary">{pending ? "Importando…" : `Importar ${selected.length} movimientos`}</button>
        <button
          type="button"
          disabled={pending || rows.length === 0}
          className="button-secondary"
          onClick={() => downloadTemplateCsv(preview.fileName, rows, newAccounts, accounts, preview.categories ?? [])}
        >
          Descargar como plantilla CSV
        </button>
      </div>
      {result.status === "error" && <p role="alert" className="text-sm text-[var(--negative)]">{result.message}</p>}
    </form>
    </>
  );
}

function ConfirmImport({ preview, close }: { preview: CsvPreviewState; close: () => void }) {
  const router = useRouter();
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [manual, setManual] = useState(false);
  const [result, confirm, pending] = useActionState(confirmImportAction, { status: "idle" as const, message: "" });

  useEffect(() => {
    if (result.status === "success") {
      close();
      router.push("/dashboard");
      router.refresh();
    }
  }, [result.status, close, router]);

  const newAccounts = preview.newAccounts ?? [];
  const allAccounts = preview.accounts ?? [];
  const validRows = preview.rows.filter(row => row.issues.length === 0);
  const invalidRows = preview.rows.filter(row => row.issues.length > 0);
  const duplicateRows = validRows.filter(row => row.duplicate);
  const toImport = skipDuplicates ? validRows.filter(row => !row.duplicate) : validRows;
  const pendingAlertsCount = toImport.filter(
    row => !row.account.trim() || (row.kind === "transfer" && !row.destination.trim()),
  ).length;

  if (manual) {
    return (
      <Review
        preview={preview}
        initialRows={invalidRows}
        initialOwner={preview.detectedOwner ?? ""}
        initialNewAccounts={newAccounts}
      />
    );
  }

  if (result.status === "success") {
    return (
      <section className="mt-4 space-y-4">
        <p role="status" className="font-medium text-[var(--positive)]">{result.message}</p>
        {pendingAlertsCount > 0 && (
          <p className="text-sm text-[var(--muted)]">
            {pendingAlertsCount} {pendingAlertsCount === 1 ? "movimiento quedó" : "movimientos quedaron"} sin cuenta asignada. Podés completarlos desde{" "}
            <Link href="/dashboard/alerts" className="text-[var(--action)] underline" onClick={close}>Alertas</Link>.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="button-primary" onClick={close}>Cerrar</button>
          {invalidRows.length > 0 && (
            <button type="button" className="button-secondary" onClick={() => setManual(true)}>
              Resolver {invalidRows.length} {invalidRows.length === 1 ? "fila con error" : "filas con error"}
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="mt-4 space-y-4">
      {preview.sheets && (
        <ul className="text-sm text-[var(--muted)]">
          {preview.sheets.map(sheet => (
            <li key={sheet.name}>
              {sheet.name} · {sheet.imported
                ? sheet.kind === "accounts"
                  ? `${sheet.rows} cuentas detectadas`
                  : sheet.kind === "categories"
                    ? `${sheet.rows} categorías detectadas`
                    : `${sheet.rows} movimientos leídos`
                : "Omitida: formato no reconocido o vacía"}
            </li>
          ))}
        </ul>
      )}

      <dl className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)] p-3 text-sm">
        <div className="flex justify-between gap-3 py-2"><dt>Movimientos para importar</dt><dd>{toImport.length}</dd></div>
        <div className="flex justify-between gap-3 py-2">
          <dt>Transferencias propias traducidas</dt>
          <dd>
            {preview.translatedTransfers ?? 0}
            {(preview.mergedPairs ?? 0) > 0 ? ` (${preview.mergedPairs} patas espejo fusionadas)` : ""}
          </dd>
        </div>
        <div className="flex justify-between gap-3 py-2"><dt>Cuentas nuevas</dt><dd>{newAccounts.length}</dd></div>
        <div className="flex justify-between gap-3 py-2"><dt>Categorías nuevas</dt><dd>{preview.newCategories?.length ?? 0}</dd></div>
        {duplicateRows.length > 0 && (
          <div className="flex justify-between gap-3 py-2"><dt>Duplicados detectados</dt><dd>{duplicateRows.length}</dd></div>
        )}
        {invalidRows.length > 0 && (
          <div className="flex justify-between gap-3 py-2 text-[var(--negative)]"><dt>Filas con error (omitidas)</dt><dd>{invalidRows.length}</dd></div>
        )}
      </dl>

      {!!newAccounts.length && (
        <p className="text-sm text-[var(--muted)]">
          Cuentas nuevas:{" "}
          {newAccounts.map(a => {
            const kind = kindLabels[a.kind] ?? "Otra";
            const balance = a.opening_balance && a.opening_balance !== "0.00" ? `, saldo inicial ${a.opening_balance}` : "";
            return `${a.name} (${a.currency_code} · ${kind}${balance})`;
          }).join(", ")}.
        </p>
      )}

      {pendingAlertsCount > 0 && (
        <p className="text-sm text-[var(--muted)]">
          {pendingAlertsCount} {pendingAlertsCount === 1 ? "movimiento quedará" : "movimientos quedarán"} sin cuenta asignada para completar luego desde Alertas.
        </p>
      )}

      {duplicateRows.length > 0 && (
        <label className="flex items-start gap-2 rounded-lg border border-[var(--line)] p-3 text-sm">
          <input
            type="checkbox"
            checked={skipDuplicates}
            onChange={e => setSkipDuplicates(e.target.checked)}
            disabled={pending}
            className="mt-1"
          />
          <span>
            Saltar duplicados ({duplicateRows.length} {duplicateRows.length === 1 ? "detectado" : "detectados"}). Destildá esta opción si querés importarlos igual.
          </span>
        </label>
      )}

      {toImport.length === 0 && duplicateRows.length > 0 && (
        <p className="text-sm text-[var(--muted)]">
          Todos los movimientos válidos ya existen. Destildá «Saltar duplicados» si querés importarlos igualmente.
        </p>
      )}

      {invalidRows.length > 0 && (
        <details className="text-sm">
          <summary>Ver {invalidRows.length} {invalidRows.length === 1 ? "fila con error" : "filas con error"}</summary>
          <ul className="mt-2 max-h-40 overflow-auto text-xs text-[var(--negative)]">
            {invalidRows.map(row => (
              <li key={`${row.sheet ?? ""}-${row.line}`}>
                {row.sheet && `${row.sheet} · `}Fila {row.line} · {row.issues.join(" ")}
              </li>
            ))}
          </ul>
        </details>
      )}

      <form action={confirm} className="flex flex-wrap gap-2">
        <input type="hidden" name="automatic" value="yes" />
        <input type="hidden" name="skip_duplicates" value={skipDuplicates ? "yes" : "no"} />
        <input type="hidden" name="new_accounts" value={JSON.stringify(newAccounts)} />
        <input type="hidden" name="new_categories" value={JSON.stringify(preview.newCategories ?? [])} />
        <input type="hidden" name="batch_id" value={preview.batchId} />
        <input type="hidden" name="rows" value={JSON.stringify(toImport)} />
        <input type="hidden" name="confirmed" value="yes" />
        <button type="submit" className="button-primary" disabled={pending || toImport.length === 0}>
          {pending ? "Importando…" : `Confirmar e importar ${toImport.length} ${toImport.length === 1 ? "movimiento" : "movimientos"}`}
        </button>
        <button type="button" className="button-secondary" disabled={pending} onClick={close}>Cancelar</button>
        <button
          type="button"
          className="button-secondary"
          disabled={pending || preview.rows.length === 0}
          onClick={() => downloadTemplateCsv(preview.fileName, preview.rows, newAccounts, allAccounts, preview.categories ?? [])}
        >
          Descargar como plantilla CSV
        </button>
        {invalidRows.length > 0 && (
          <button type="button" className="button-secondary" disabled={pending} onClick={() => setManual(true)}>
            Resolver {invalidRows.length} {invalidRows.length === 1 ? "fila" : "filas"} manualmente
          </button>
        )}
      </form>
      {result.status === "error" && <p role="alert" className="text-sm text-[var(--negative)]">{result.message}</p>}
    </section>
  );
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
      <div className="mb-5 flex items-start justify-between gap-4"><h2 id="csv-preview-title" className="text-xl font-medium">Importar movimientos</h2><button type="button" aria-label="Cerrar" onClick={() => dialog.current?.close()} className="rounded-md px-2 py-1 text-xl text-[var(--muted)]">×</button></div>
      {pending && <p role="status">Analizando archivo…</p>}
      {state.status === "error" && <p role="alert" className="text-sm text-[var(--negative)]">{state.message}</p>}
      {state.status === "ready" && <ConfirmImport preview={state} close={() => dialog.current?.close()} />}
    </dialog>
  </>;
}
