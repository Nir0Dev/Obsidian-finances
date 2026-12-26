"use client";

import Link from "next/link";
import { accountOption, categoryOption, FinanceSelect } from "@/components/finance-select";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useMemo, useRef, useState, type InputHTMLAttributes } from "react";
import { CARD_NETWORKS, cardNetworkLabel, normalizeImportCard, type ImportCard } from "@/features/data-portability/import-card";
import { suggestIncomeCategory } from "@/features/data-portability/bank-concept-classifier";
import {
  buildFinanceWorkbook,
  obsidianWorkbookFilename,
  XLSX_CONTENT_TYPE,
} from "@/features/data-portability/workbook-builder";
import { iconChipBackground, isIconChoice, isIconColor } from "@/features/settings/appearance";
import { SettingsIcon } from "@/features/settings/settings-icon";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import type { CsvPreviewRow, CsvPreviewState } from "@/features/data-portability/finance-csv-import";
import { previewCsvAction, confirmImportAction } from "./preview-csv-action";

const initialState: CsvPreviewState = {
  status: "idle",
  message: "",
  rows: [],
  totalRows: 0,
  invalidRows: 0,
  skippedAccountRows: 0,
};
const control =
  "mt-1 w-full min-w-0 rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2 text-sm text-[var(--ink)]";

type ProposedAccount = NonNullable<CsvPreviewState["newAccounts"]>[number];
type ProposedCategory = NonNullable<CsvPreviewState["newCategories"]>[number];
type EditableRow = CsvPreviewRow & { selected: boolean };
type ModalTab = "summary" | "categories" | "accounts" | "movements";
type MovementFilter = "all" | "alerts" | "duplicates";

const kindLabels: Record<string, string> = {
  bank: "Banco",
  wallet: "Billetera virtual",
  cash: "Efectivo",
  credit: "Tarjeta de crédito",
  investment: "Inversión",
  other: "Otra",
};

function normalizeText(value: string): string {
  return value.trim().toLocaleLowerCase("es-AR");
}

function downloadEditedWorkbook(
  fileName: string | undefined,
  rows: readonly EditableRow[],
  accounts: readonly { id: string; name: string; currency: string; kind?: string; opening_balance?: string; card?: ImportCard }[],
  categories: readonly { id: string; name: string; kind: string; icon?: string | null; icon_color?: string | null }[],
) {
  const accountNamesById = new Map(accounts.map(a => [a.id, a.name]));
  const categoryNamesById = new Map(categories.map(c => [c.id, c.name]));

  const bytes = buildFinanceWorkbook({
    categories: categories
      .filter(c => c.kind === "income" || c.kind === "expense")
      .map(c => ({
        name: c.name,
        kind: c.kind as "income" | "expense",
        icon: c.icon ?? null,
        icon_color: c.icon_color ?? null,
      })),
    accounts: accounts.map(a => ({
      name: a.name,
      kind: a.kind ?? "other",
      currency_code: a.currency,
      opening_balance: a.opening_balance ?? "0.00",
      card: a.card,
    })),
    movements: rows.map(row => ({
      date: row.date,
      kind: row.kind,
      category: categoryNamesById.get(row.category) ?? row.category,
      amount: row.amount,
      currency: row.currency,
      account: accountNamesById.get(row.account) ?? row.account,
      description: row.description,
    })),
  });

  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: XLSX_CONTENT_TYPE });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = obsidianWorkbookFilename(fileName ?? "obsidian-finances");
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function CategoryBadge({
  name,
  kind,
  icon,
  iconColor,
}: {
  name: string;
  kind: string;
  icon?: string | null;
  iconColor?: string | null;
}) {
  const color = isIconColor(iconColor) ? iconColor : kind === "income" ? "#1baf7a" : "#eda100";
  const resolvedIcon = isIconChoice(icon) ? icon : kind === "income" ? "income" : "expense";
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden="true"
        className="inline-flex size-7 shrink-0 items-center justify-center rounded-md"
        style={{ color, backgroundColor: iconChipBackground(color) }}
      >
        <SettingsIcon name={resolvedIcon} className="size-4" />
      </span>
      <span className="min-w-0 font-medium text-[var(--ink)] [overflow-wrap:anywhere]">{name}</span>
    </span>
  );
}

function NewCardFields({
  card,
  currency,
  onChange,
}: {
  card: ImportCard;
  currency: string;
  onChange: (field: keyof ImportCard, value: string) => void;
}) {
  const field = (name: keyof ImportCard, label: string, props: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="text-xs text-[var(--muted)]">
      {label}
      <input {...props} className={control} value={card[name]} onChange={event => onChange(name, event.target.value)} />
    </label>
  );
  return (
    <fieldset className="grid gap-3 sm:col-span-3 sm:grid-cols-3">
      <legend className="mb-2 text-xs text-[var(--muted)]">
        Datos de la tarjeta. Una deuda se carga como saldo inicial negativo.
      </legend>
      <label className="text-xs text-[var(--muted)]">
        Red
        <select className={control} value={card.network} onChange={event => onChange("network", event.target.value)}>
          {CARD_NETWORKS.map(network => <option key={network} value={network}>{cardNetworkLabel(network)}</option>)}
        </select>
      </label>
      {field("bank", "Banco emisor", { maxLength: 120 })}
      {field("last_four", "Últimos 4 dígitos", { inputMode: "numeric", maxLength: 4 })}
      {field("credit_limit", `Límite de crédito (${currency})`, { inputMode: "decimal" })}
      {field("closing_day", "Día de cierre", { type: "number", min: 1, max: 31 })}
      {field("due_day", "Día de vencimiento", { type: "number", min: 1, max: 31 })}
      {field("tracking_from", "Seguimiento desde (vacío: primer movimiento)", { type: "date" })}
    </fieldset>
  );
}

function ConfirmImport({ preview, close }: { preview: CsvPreviewState; close: () => void }) {
  const router = useRouter();
  const [tab, setTab] = useState<ModalTab>("summary");
  const [filter, setFilter] = useState<MovementFilter>("all");
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [rows, setRows] = useState<EditableRow[]>(() =>
    preview.rows.map(row => ({
      ...row,
      selected: row.issues.length === 0,
    })),
  );
  const [newAccounts, setNewAccounts] = useState<ProposedAccount[]>(() => preview.newAccounts ?? []);
  const [newCategories, setNewCategories] = useState<ProposedCategory[]>(() => preview.newCategories ?? []);
  const [bulkAccountArs, setBulkAccountArs] = useState("");
  const [bulkAccountUsd, setBulkAccountUsd] = useState("");
  const [result, confirm, pending] = useActionState(confirmImportAction, {
    status: "idle" as const,
    message: "",
  });

  useEffect(() => {
    if (result.status === "success") {
      close();
      router.push("/dashboard");
      router.refresh();
    }
  }, [result.status, close, router]);

  const newAccountIds = useMemo(() => new Set(newAccounts.map(a => a.id)), [newAccounts]);
  const newCategoryIds = useMemo(() => new Set(newCategories.map(c => c.id)), [newCategories]);

  const existingAccounts = useMemo(
    () => (preview.accounts ?? []).filter(a => !newAccountIds.has(a.id)),
    [preview.accounts, newAccountIds],
  );
  const existingCategories = useMemo(
    () => (preview.categories ?? []).filter(c => !newCategoryIds.has(c.id)),
    [preview.categories, newCategoryIds],
  );

  const allAccounts = useMemo(
    () => [
      ...existingAccounts,
      ...newAccounts.map(a => ({
        id: a.id,
        name: a.name,
        currency: a.currency_code,
        kind: a.kind,
        opening_balance: a.opening_balance ?? "0.00",
        card: a.card,
      })),
    ],
    [existingAccounts, newAccounts],
  );

  const allCategories = useMemo(
    () => [
      ...existingCategories,
      ...newCategories.map(c => ({
        id: c.id,
        name: c.name,
        kind: c.kind,
        icon: c.icon ?? null,
        icon_color: c.icon_color ?? null,
      })),
    ],
    [existingCategories, newCategories],
  );

  const categoryNameById = useMemo(
    () => new Map(allCategories.map(c => [c.id, c.name])),
    [allCategories],
  );

  const validRows = rows.filter(row => row.selected && row.issues.length === 0);
  const invalidRows = rows.filter(row => row.issues.length > 0);
  const duplicateRows = validRows.filter(row => row.duplicate);
  const suspectedRows = rows.filter(row => row.suspectedIncome);
  const toImport = skipDuplicates ? validRows.filter(row => !row.duplicate) : validRows;
  const pendingAlertsCount = toImport.filter(row => !row.account.trim()).length;
  const unassignedArs = rows.filter(row => row.currency === "ARS" && !row.account.trim());
  const unassignedUsd = rows.filter(row => row.currency === "USD" && !row.account.trim());
  const canConfirm = toImport.length > 0 || newAccounts.length > 0 || newCategories.length > 0;

  function editRow(index: number, patch: Partial<EditableRow>) {
    setRows(current =>
      current.map((row, position) => {
        if (position !== index) return row;
        const next: EditableRow = { ...row, ...patch, issues: [] };
        const hasRequired = Boolean(next.date && next.kind && next.currency && next.amount && next.category);
        return { ...next, selected: patch.selected ?? (next.selected || hasRequired) };
      }),
    );
  }

  function convertRowsToIncome(indices: number[]) {
    if (indices.length === 0) return;
    const indexSet = new Set(indices);
    const addedCategories: ProposedCategory[] = [];
    const availableIncome = [...allCategories.filter(c => c.kind === "income")];

    const resolveOrCreateIncomeCategoryId = (description: string, existingCatId: string) => {
      const existingName = categoryNameById.get(existingCatId) ?? existingCatId;
      const suggestedName = suggestIncomeCategory(description, existingName);
      const found = availableIncome.find(c => normalizeText(c.name) === normalizeText(suggestedName));
      if (found) return found.id;
      const created: ProposedCategory = {
        id: crypto.randomUUID(),
        name: suggestedName,
        kind: "income",
        icon: suggestedName === "Sueldo" ? "salary" : suggestedName === "Inversiones" ? "investment" : "income",
        icon_color: "#1baf7a",
      };
      addedCategories.push(created);
      availableIncome.push(created);
      return created.id;
    };

    const nextRows = rows.map((row, idx) => {
      if (!indexSet.has(idx)) return row;
      const nextCategoryId = resolveOrCreateIncomeCategoryId(row.description, row.category);
      return {
        ...row,
        kind: "income",
        category: nextCategoryId,
        suspectedIncome: false,
        suspectedIncomeReason: undefined,
        issues: [],
        selected: true,
      };
    });

    // Drop any newly-planned expense category that became unused after flipping inverted rows (e.g. "Sueldo | expense").
    const usedCategoryIds = new Set(nextRows.map(r => r.category).filter(Boolean));
    const seededCategorySet = new Set(
      (preview.newCategories ?? [])
        .filter(c => c.icon !== null || c.icon_color !== null)
        .map(c => c.id),
    );
    setNewCategories(current => [
      ...current.filter(
        c => c.kind !== "expense" || seededCategorySet.has(c.id) || usedCategoryIds.has(c.id),
      ),
      ...addedCategories,
    ]);
    setRows(nextRows);
  }

  function assignAccountToUnassigned(currency: "ARS" | "USD", accountId: string) {
    if (!accountId) return;
    setRows(current =>
      current.map(row =>
        row.currency === currency && !row.account.trim()
          ? { ...row, account: accountId }
          : row,
      ),
    );
  }

  function editNewAccount(id: string, field: "kind" | "opening_balance", value: string) {
    setNewAccounts(current =>
      current.map(account => {
        if (account.id !== id) return account;
        const next = { ...account, [field]: value };
        if (field === "kind") {
          next.card = value === "credit" ? account.card ?? normalizeImportCard({}, account.name) : undefined;
        }
        return next;
      }),
    );
  }

  function editNewCard(id: string, field: keyof ImportCard, value: string) {
    setNewAccounts(current =>
      current.map(account =>
        account.id === id && account.card ? { ...account, card: { ...account.card, [field]: value } } : account,
      ),
    );
  }

  const visibleMovementIndices = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => {
      if (filter === "alerts") return row.issues.length > 0 || Boolean(row.suspectedIncome) || !row.account.trim();
      if (filter === "duplicates") return Boolean(row.duplicate);
      return true;
    });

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
        <button type="button" className="button-primary" onClick={close}>Cerrar</button>
      </section>
    );
  }

  const tabs: { id: ModalTab; label: string; count?: number }[] = [
    { id: "summary", label: "Resumen" },
    { id: "categories", label: "Categorías", count: newCategories.length },
    { id: "accounts", label: "Cuentas", count: newAccounts.length },
    { id: "movements", label: "Movimientos", count: rows.length },
  ];

  return (
    <section className="mt-3 space-y-4">
      <div role="tablist" aria-label="Hojas del archivo" className="flex flex-wrap gap-1 border-b border-[var(--line)] pb-2">
        {tabs.map(item => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`rounded-md px-3 py-1.5 text-sm transition ${
                active
                  ? "bg-[var(--accent-soft)] font-medium text-[var(--action)]"
                  : "text-[var(--muted)] hover:bg-[var(--raised)] hover:text-[var(--ink)]"
              }`}
            >
              {item.label}
              {item.count !== undefined && (
                <span className="ml-1.5 text-xs tabular-nums opacity-80">({item.count})</span>
              )}
            </button>
          );
        })}
      </div>

      {tab === "summary" && (
        <div className="space-y-4">
          {preview.sheets && preview.sheets.length > 0 && (
            <div className="rounded-lg border border-[var(--line)] bg-[var(--canvas)] p-3">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-[var(--subtle)]">
                Hojas detectadas
              </p>
              <ul className="space-y-1 text-sm text-[var(--muted)]">
                {preview.sheets.map(sheet => (
                  <li key={sheet.name} className="flex items-center justify-between gap-2">
                    <span className="text-[var(--ink)]">{sheet.name}</span>
                    <span className="text-xs">
                      {sheet.imported
                        ? sheet.kind === "accounts"
                          ? `${sheet.rows} cuentas`
                          : sheet.kind === "categories"
                            ? `${sheet.rows} categorías`
                            : `${sheet.rows} movimientos`
                        : "Omitida (vacía o no aplicable)"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <dl className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)] p-3 text-sm">
            <div className="flex justify-between gap-3 py-2">
              <dt>Movimientos para importar</dt>
              <dd className="tabular-nums font-medium">{toImport.length}</dd>
            </div>
            <div className="flex justify-between gap-3 py-2">
              <dt>Cuentas nuevas</dt>
              <dd className="tabular-nums">{newAccounts.length}</dd>
            </div>
            <div className="flex justify-between gap-3 py-2">
              <dt>Categorías nuevas</dt>
              <dd className="tabular-nums">{newCategories.length}</dd>
            </div>
            {duplicateRows.length > 0 && (
              <div className="flex justify-between gap-3 py-2">
                <dt>Duplicados detectados</dt>
                <dd className="tabular-nums">{duplicateRows.length}</dd>
              </div>
            )}
            {invalidRows.length > 0 && (
              <div className="flex justify-between gap-3 py-2 text-[var(--negative)]">
                <dt>Filas con error (revisables en Movimientos)</dt>
                <dd className="tabular-nums">{invalidRows.length}</dd>
              </div>
            )}
          </dl>

          {suspectedRows.length > 0 && (
            <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
              <p className="font-medium text-amber-200">
                Detectamos {suspectedRows.length}{" "}
                {suspectedRows.length === 1 ? "posible ingreso marcado" : "posibles ingresos marcados"} como Egreso
              </p>
              <p className="text-xs text-[var(--muted)]">
                Por ejemplo: conceptos de sueldo/haberes, transferencias recibidas o rendimientos que venían etiquetados como Egreso.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  className="button-secondary text-xs"
                  onClick={() =>
                    convertRowsToIncome(
                      rows.map((r, i) => (r.suspectedIncome ? i : -1)).filter(i => i >= 0),
                    )
                  }
                >
                  Corregir {suspectedRows.length} a Ingreso en 1 clic
                </button>
                <button
                  type="button"
                  className="button-secondary text-xs"
                  onClick={() => {
                    setFilter("alerts");
                    setTab("movements");
                  }}
                >
                  Revisarlos en Movimientos
                </button>
              </div>
            </div>
          )}

          {pendingAlertsCount > 0 && (
            <p className="text-sm text-[var(--muted)]">
              {pendingAlertsCount} {pendingAlertsCount === 1 ? "movimiento quedará" : "movimientos quedarán"} sin cuenta asignada. Podés asignarlos ahora desde la pestaña Movimientos o después en Alertas.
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
                Saltar duplicados ({duplicateRows.length}{" "}
                {duplicateRows.length === 1 ? "detectado" : "detectados"}). Destildá esta opción si querés importarlos igual.
              </span>
            </label>
          )}
        </div>
      )}

      {tab === "categories" && (
        <div className="max-h-[48vh] space-y-4 overflow-y-auto pr-1">
          {newCategories.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-[var(--subtle)]">
                Categorías nuevas a crear ({newCategories.length})
              </h3>
              <ul className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)] bg-[var(--canvas)]">
                {newCategories.map(cat => (
                  <li key={cat.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <CategoryBadge
                      name={cat.name}
                      kind={cat.kind}
                      icon={cat.icon}
                      iconColor={cat.icon_color}
                    />
                    <span className="shrink-0 text-xs text-[var(--muted)]">
                      {cat.kind === "income" ? "Ingreso" : "Egreso"} · Nueva
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {existingCategories.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-[var(--subtle)]">
                Categorías existentes ({existingCategories.length})
              </h3>
              <ul className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)] bg-[var(--canvas)]">
                {existingCategories.map(cat => (
                  <li key={cat.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm opacity-80">
                    <CategoryBadge
                      name={cat.name}
                      kind={cat.kind}
                      icon={cat.icon}
                      iconColor={cat.icon_color}
                    />
                    <span className="shrink-0 text-xs text-[var(--muted)]">
                      {cat.kind === "income" ? "Ingreso" : "Egreso"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {newCategories.length === 0 && existingCategories.length === 0 && (
            <p className="text-sm text-[var(--muted)]">No hay categorías para mostrar.</p>
          )}
        </div>
      )}

      {tab === "accounts" && (
        <div className="max-h-[48vh] space-y-4 overflow-y-auto pr-1">
          {newAccounts.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--subtle)]">
                Cuentas nuevas a crear ({newAccounts.length}) — podés ajustar tipo y saldo inicial
              </h3>
              {newAccounts.map(account => (
                <div
                  key={account.id}
                  className="grid gap-3 rounded-lg border border-[var(--line)] bg-[var(--canvas)] p-3 sm:grid-cols-3"
                >
                  <div>
                    <p className="text-sm font-medium text-[var(--ink)]">{account.name}</p>
                    <p className="text-xs text-[var(--muted)]">{account.currency_code} · Nueva</p>
                  </div>
                  <label className="text-xs text-[var(--muted)]">
                    Tipo
                    <select
                      className={control}
                      value={account.kind}
                      onChange={event => editNewAccount(account.id, "kind", event.target.value)}
                    >
                      <option value="bank">Banco</option>
                      <option value="wallet">Billetera virtual</option>
                      <option value="cash">Efectivo</option>
                      <option value="credit">Tarjeta de crédito</option>
                      <option value="investment">Inversión</option>
                      <option value="other">Otra</option>
                    </select>
                  </label>
                  <label className="text-xs text-[var(--muted)]">
                    Saldo inicial ({account.currency_code})
                    <input
                      inputMode="decimal"
                      className={control}
                      value={account.opening_balance ?? "0.00"}
                      onChange={event => editNewAccount(account.id, "opening_balance", event.target.value)}
                    />
                  </label>
                  {account.kind === "credit" && account.card && (
                    <NewCardFields
                      card={account.card}
                      currency={account.currency_code}
                      onChange={(field, value) => editNewCard(account.id, field, value)}
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          {existingAccounts.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-[var(--subtle)]">
                Cuentas existentes ({existingAccounts.length})
              </h3>
              <ul className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)] bg-[var(--canvas)]">
                {existingAccounts.map(account => (
                  <li key={account.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm opacity-80">
                    <span className="font-medium text-[var(--ink)]">{account.name}</span>
                    <span className="text-xs text-[var(--muted)]">
                      {account.currency} · {kindLabels[account.kind ?? "other"] ?? "Otra"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {newAccounts.length === 0 && existingAccounts.length === 0 && (
            <p className="text-sm text-[var(--muted)]">No hay cuentas para mostrar.</p>
          )}
        </div>
      )}

      {tab === "movements" && (
        <div className="space-y-3">
          {suspectedRows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
              <span className="text-amber-200">
                {suspectedRows.length} {suspectedRows.length === 1 ? "fila parece" : "filas parecen"} ser Ingreso pero figura como Egreso.
              </span>
              <button
                type="button"
                className="button-secondary text-xs"
                onClick={() =>
                  convertRowsToIncome(
                    rows.map((r, i) => (r.suspectedIncome ? i : -1)).filter(i => i >= 0),
                  )
                }
              >
                Corregir todas a Ingreso
              </button>
            </div>
          )}

          {(unassignedArs.length > 0 || unassignedUsd.length > 0) && (
            <div className="grid gap-2 rounded-lg border border-[var(--line)] bg-[var(--canvas)] p-3 text-xs sm:grid-cols-2">
              {unassignedArs.length > 0 && (
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <FinanceSelect label={"Asignar a " + unassignedArs.length + " sin cuenta (ARS)"}
                      value={bulkAccountArs} onChange={setBulkAccountArs} placeholder="Elegí una cuenta en ARS"
                      options={allAccounts.filter(account => account.currency === "ARS").map(account => accountOption(account, false))} />
                  </div>
                  <button
                    type="button"
                    disabled={!bulkAccountArs}
                    className="button-secondary text-xs disabled:opacity-50"
                    onClick={() => {
                      assignAccountToUnassigned("ARS", bulkAccountArs);
                      setBulkAccountArs("");
                    }}
                  >
                    Aplicar
                  </button>
                </div>
              )}
              {unassignedUsd.length > 0 && (
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <FinanceSelect label={"Asignar a " + unassignedUsd.length + " sin cuenta (USD)"}
                      value={bulkAccountUsd} onChange={setBulkAccountUsd} placeholder="Elegí una cuenta en USD"
                      options={allAccounts.filter(account => account.currency === "USD").map(account => accountOption(account, false))} />
                  </div>
                  <button
                    type="button"
                    disabled={!bulkAccountUsd}
                    className="button-secondary text-xs disabled:opacity-50"
                    onClick={() => {
                      assignAccountToUnassigned("USD", bulkAccountUsd);
                      setBulkAccountUsd("");
                    }}
                  >
                    Aplicar
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setFilter("all")}
              className={`rounded-full px-3 py-1 ${filter === "all" ? "bg-[var(--accent-soft)] text-[var(--action)]" : "border border-[var(--line)] text-[var(--muted)]"}`}
            >
              Todos ({rows.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter("alerts")}
              className={`rounded-full px-3 py-1 ${filter === "alerts" ? "bg-[var(--accent-soft)] text-[var(--action)]" : "border border-[var(--line)] text-[var(--muted)]"}`}
            >
              Alertas / sin cuenta ({rows.filter(r => r.issues.length > 0 || r.suspectedIncome || !r.account.trim()).length})
            </button>
            <button
              type="button"
              onClick={() => setFilter("duplicates")}
              className={`rounded-full px-3 py-1 ${filter === "duplicates" ? "bg-[var(--accent-soft)] text-[var(--action)]" : "border border-[var(--line)] text-[var(--muted)]"}`}
            >
              Duplicados ({rows.filter(r => r.duplicate).length})
            </button>
          </div>

          {rows.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">
              Este archivo no contiene movimientos; solo importará las cuentas y categorías detectadas.
            </p>
          ) : (
            <div className="max-h-[42vh] space-y-3 overflow-y-auto pr-1">
              {visibleMovementIndices.map(({ row, index }) => (
                <fieldset key={`${row.sheet ?? ""}-${row.line}-${index}`} className="rounded-lg border border-[var(--line)] p-3">
                  <legend className="px-1 text-xs text-[var(--muted)]">
                    {row.sheet && `${row.sheet} · `}Fila {row.line}
                  </legend>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={e => editRow(index, { selected: e.target.checked })}
                      />
                      Incluir movimiento
                    </label>
                    {row.suspectedIncome && (
                      <button
                        type="button"
                        className="rounded-md border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-xs text-amber-200 hover:bg-amber-500/25"
                        onClick={() => convertRowsToIncome([index])}
                      >
                        Pasar a Ingreso
                      </button>
                    )}
                  </div>
                  {row.suspectedIncome && (
                    <p className="mt-1.5 text-xs text-amber-300">
                      Aviso: {row.suspectedIncomeReason ?? "Posible ingreso marcado como Egreso."}
                    </p>
                  )}
                  {row.duplicate && <p className="mt-1.5 text-xs text-[var(--negative)]">Posible duplicado.</p>}
                  {row.issues.length > 0 && (
                    <p className="mt-1.5 text-xs text-[var(--negative)]">{row.issues.join(" ")}</p>
                  )}
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    <label className="text-xs text-[var(--muted)]">
                      Fecha
                      <input
                        type="date"
                        className={control}
                        value={row.date}
                        onChange={e => editRow(index, { date: e.target.value })}
                      />
                    </label>
                    <label className="text-xs text-[var(--muted)]">
                      Tipo
                      <select
                        className={control}
                        value={row.kind}
                        onChange={e =>
                          editRow(index, {
                            kind: e.target.value,
                            category: "",
                            suspectedIncome: false,
                            suspectedIncomeReason: undefined,
                          })
                        }
                      >
                        <option value="expense">Egreso</option>
                        <option value="income">Ingreso</option>
                      </select>
                    </label>
                    <label className="text-xs text-[var(--muted)]">
                      Moneda · Importe
                      <div className="mt-1 flex gap-1">
                        <select
                          className="rounded-md border border-[var(--line)] bg-[var(--canvas)] px-2 py-2 text-xs text-[var(--ink)]"
                          value={row.currency}
                          onChange={e => editRow(index, { currency: e.target.value })}
                        >
                          <option value="ARS">ARS</option>
                          <option value="USD">USD</option>
                        </select>
                        <input
                          inputMode="decimal"
                          className="w-full min-w-0 rounded-md border border-[var(--line)] bg-[var(--canvas)] px-2 py-2 text-sm text-[var(--ink)]"
                          value={row.amount}
                          onChange={e => editRow(index, { amount: e.target.value })}
                        />
                      </div>
                    </label>
                    <FinanceSelect label="Cuenta" value={row.account} onChange={account => editRow(index, { account })}
                      options={[
                        { value: "", label: "Sin cuenta (Alertas)" },
                        ...(!allAccounts.some(account => account.id === row.account) && row.account ? [{ value: row.account, label: "Sin resolver: " + row.account }] : []),
                        ...allAccounts.filter(account => account.currency === row.currency).map(account => accountOption(account)),
                      ]} />
                    <FinanceSelect label="Categoría" value={row.category} onChange={category => editRow(index, { category })}
                      options={[{ value: "", label: "Elegí una categoría" }, ...allCategories.filter(category => category.kind === row.kind).map(categoryOption)]} />
                    <label className="text-xs text-[var(--muted)]">
                      Descripción
                      <input
                        className={control}
                        maxLength={240}
                        value={row.description}
                        onChange={e => editRow(index, { description: e.target.value })}
                      />
                    </label>
                  </div>
                </fieldset>
              ))}
            </div>
          )}
        </div>
      )}

      <form action={confirm} className="flex flex-wrap gap-2 border-t border-[var(--line)] pt-4">
        <input type="hidden" name="automatic" value="yes" />
        <input type="hidden" name="skip_duplicates" value={skipDuplicates ? "yes" : "no"} />
        <input type="hidden" name="new_accounts" value={JSON.stringify(newAccounts)} />
        <input type="hidden" name="new_categories" value={JSON.stringify(newCategories)} />
        <input type="hidden" name="batch_id" value={preview.batchId} />
        <input type="hidden" name="rows" value={JSON.stringify(toImport)} />
        <input type="hidden" name="confirmed" value="yes" />
        <button type="submit" className="button-primary" disabled={pending || !canConfirm}>
          {pending
            ? "Importando…"
            : toImport.length > 0
              ? `Confirmar e importar ${toImport.length} ${toImport.length === 1 ? "movimiento" : "movimientos"}`
              : "Confirmar e importar cuentas y categorías"}
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={pending}
          onClick={() => downloadEditedWorkbook(preview.fileName, rows, allAccounts, allCategories)}
        >
          Descargar como Excel (.xlsx)
        </button>
        <button type="button" className="button-secondary" disabled={pending} onClick={close}>
          Cancelar
        </button>
      </form>
      {result.status === "error" && (
        <p role="alert" className="text-sm text-[var(--negative)]">{result.message}</p>
      )}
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
  return (
    <>
      <button type="button" className="button-secondary" onClick={() => input.current?.click()}>
        Importar PDF / CSV / Excel
      </button>
      <input
        hidden
        ref={input}
        type="file"
        accept=".pdf,.csv,.xlsx,.xls"
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          if (!file) return;
          const form = new FormData();
          form.set("file", file);
          dialog.current?.showModal();
          startTransition(() => action(form));
        }}
      />
      <dialog
        ref={dialog}
        aria-labelledby="csv-preview-title"
        onClose={reset}
        onClick={closeDialogOnBackdropClick}
        className="fixed inset-0 m-auto max-h-[90dvh] w-[min(94vw,54rem)] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 text-[var(--ink)] shadow-2xl backdrop:bg-black/70 sm:p-8"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id="csv-preview-title" className="text-xl font-medium">Revisar e importar</h2>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={() => dialog.current?.close()}
            className="rounded-md px-2 py-1 text-xl text-[var(--muted)]"
          >
            ×
          </button>
        </div>
        {pending && <p role="status">Analizando archivo…</p>}
        {state.status === "error" && (
          <p role="alert" className="text-sm text-[var(--negative)]">{state.message}</p>
        )}
        {state.status === "ready" && (
          <ConfirmImport preview={state} close={() => dialog.current?.close()} />
        )}
      </dialog>
    </>
  );
}
