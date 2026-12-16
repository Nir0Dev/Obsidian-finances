import type { SupabaseClient } from "@supabase/supabase-js";
import { parseAccountId } from "../accounts/accounts.ts";
import { parsePositiveAmount } from "../../lib/money.ts";
import type { CsvPreviewRow } from "./finance-csv-import.ts";

export type ImportAccount = { id: string; name: string; currency_code: string };
export type ImportCategory = { id: string; name: string; kind: string };
export type ImportMovement = {
  kind: string; account_id: string; transfer_account_id: string | null;
  category_id: string | null; currency_code: string; amount: string;
  occurred_at: string; note: string | null;
};

export function movementKey(row: ImportMovement) {
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(row.occurred_at));
  return JSON.stringify([row.kind, row.account_id, row.transfer_account_id, row.category_id, row.currency_code, parsePositiveAmount(row.amount), date, row.note?.trim() || null]);
}

export async function readImportContext(client: SupabaseClient, userId: string) {
  async function read<T>(table: string, fields: string) {
    const rows: T[] = [];
    for (let start = 0; ; start += 500) {
      const { data, error } = await client.from(table).select(fields).eq("user_id", userId).order("id").range(start, start + 499);
      if (error) throw new Error("No pudimos consultar tus cuentas o categorías.");
      rows.push(...(data ?? []) as T[]);
      if (!data || data.length < 500) return rows;
    }
  }
  const [accounts, categories] = await Promise.all([
    read<ImportAccount>("accounts", "id,name,currency_code"),
    read<ImportCategory>("categories", "id,name,kind"),
  ]);
  return { accounts, categories };
}

export async function markImportDuplicates(client: SupabaseClient, userId: string, resolved: ReturnType<typeof resolveImportRows>) {
  const valid = resolved.filter(item => item.row.issues.length === 0);
  const keys = new Set<string>();
  if (valid.length) {
    const dates = valid.map(item => item.row.date).sort();
    const end = new Date(`${dates.at(-1)}T12:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 1);
    for (let start = 0; ; start += 500) {
      const { data, error } = await client.from("transactions")
        .select("kind,account_id,transfer_account_id,category_id,currency_code,amount::text,occurred_at,note")
        .eq("user_id", userId).gte("occurred_at", `${dates[0]}T00:00:00-03:00`)
        .lt("occurred_at", `${end.toISOString().slice(0, 10)}T00:00:00-03:00`).order("id").range(start, start + 499);
      if (error) throw new Error("No pudimos revisar los posibles duplicados.");
      for (const row of (data ?? []) as ImportMovement[]) keys.add(movementKey(row));
      if (!data || data.length < 500) break;
    }
  }
  return resolved.map(({ row, movement }) => {
    if (row.issues.length) return row;
    const key = movementKey(movement);
    const duplicate = keys.has(key);
    keys.add(key);
    return { ...row, duplicate };
  });
}

function matchOwn<T extends { id: string; name: string }>(value: string, options: T[]): T | undefined {
  const exact = options.find(item => item.id === value);
  if (exact) return exact;
  const matches = options.filter(item => item.name.trim().toLocaleLowerCase("es-AR") === value.trim().toLocaleLowerCase("es-AR"));
  return matches.length === 1 ? matches[0] : undefined;
}

// Both preview and confirmation use this validation; IDs from a file are never ownership proof.
export function resolveImportRows(rows: CsvPreviewRow[], accounts: ImportAccount[], categories: ImportCategory[]) {
  return rows.map(row => {
    const issues: string[] = [];
    const amount = parsePositiveAmount(row.amount);
    if (!amount) issues.push("Importe positivo con hasta dos decimales requerido.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(Date.parse(`${row.date}T12:00:00Z`)) || new Date(`${row.date}T12:00:00Z`).toISOString().slice(0, 10) !== row.date) issues.push("Fecha inválida.");
    if (!["income", "expense", "transfer"].includes(row.kind)) issues.push("Elegí ingreso, gasto o transferencia.");
    if (!["ARS", "USD"].includes(row.currency)) issues.push("Moneda inválida.");
    if (row.description.length > 240) issues.push("Descripción de hasta 240 caracteres.");
    const currencyAccounts = accounts.filter(account => account.currency_code === row.currency);
    const account = matchOwn(row.account, currencyAccounts);
    const target = row.kind === "transfer" ? matchOwn(row.destination, currencyAccounts) : undefined;
    const category = row.kind !== "transfer" ? matchOwn(row.category, categories.filter(item => item.kind === row.kind)) : undefined;
    if (!account || account.currency_code !== row.currency) issues.push("Elegí una cuenta propia de la moneda indicada; resolvé nombres ambiguos.");
    if (row.kind === "transfer" && (!target || target.id === account?.id || target.currency_code !== row.currency)) issues.push("Elegí otro destino propio de la misma moneda.");
    if (row.kind !== "transfer" && !category) issues.push("Elegí una categoría propia compatible; resolvé nombres ambiguos.");
    if (row.kind === "transfer" && row.category.trim()) issues.push("Una transferencia no lleva categoría.");
    if (row.kind !== "transfer" && row.destination.trim()) issues.push("Solo una transferencia lleva destino.");
    const movement: ImportMovement = {
      kind: row.kind, account_id: account?.id ?? "", transfer_account_id: target?.id ?? null,
      category_id: category?.id ?? null, currency_code: row.currency, amount: amount ?? "",
      occurred_at: `${row.date}T12:00:00-03:00`, note: row.description.trim() || null,
    };
    return { row: { ...row, account: account?.id ?? row.account, destination: target?.id ?? row.destination, category: category?.id ?? row.category, issues }, movement };
  });
}

export function importErrorMessage(code?: string) {
  if (code === "PGRST202" || code === "42P01") return "La importación necesita aplicar la migración de portabilidad. Todavía no se guardó nada.";
  if (code === "23505") return "Se detectaron duplicados o cambió el lote. Volvé a revisar antes de confirmar.";
  if (code === "42501") return "No tenés permiso para importar estas filas. Volvé a iniciar sesión.";
  return "No se pudo importar el lote. Revisá las filas antes de reintentar; si se perdió la conexión, usá el mismo lote.";
}

export async function saveImportBatch(client: SupabaseClient, batchId: string, rows: ImportMovement[], allowDuplicates: boolean) {
  if (!parseAccountId(batchId) || rows.length === 0 || rows.length > 1000) throw new Error("Lote inválido.");
  const { data, error } = await client.rpc("import_finance_movements", {
    p_batch_id: batchId, p_rows: rows, p_allow_duplicates: allowDuplicates,
  });
  if (error) throw new Error(importErrorMessage(error.code));
  return data as { count: number; already_saved: boolean };
}

// Build a proposal without writing. File names never establish ownership.
export function planImport(rows: CsvPreviewRow[], accounts: ImportAccount[], categories: ImportCategory[]) {
  const allAccounts = [...accounts];
  const allCategories = [...categories];
  const newAccounts: (ImportAccount & { kind: string })[] = [];
  const newCategories: ImportCategory[] = [];
  const uuid = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
  for (const row of rows) {
    if (row.issues.length) continue;
    for (const name of [row.account, ...(row.kind === "transfer" ? [row.destination] : [])]) {
      const matches = allAccounts.filter(a => a.currency_code === row.currency && a.name.trim().toLowerCase() === name.trim().toLowerCase());
      if (!name.trim() || name.length > 120 || uuid.test(name) || allAccounts.some(a => a.id === name) || matches.length) continue;
      const account = { id: crypto.randomUUID(), name: name.trim(), currency_code: row.currency, kind: "other" };
      newAccounts.push(account); allAccounts.push(account);
    }
    if (row.kind !== "transfer" && row.category.trim() && row.category.length <= 120 && !uuid.test(row.category)
      && !allCategories.some(c => c.id === row.category || c.kind === row.kind && c.name.trim().toLowerCase() === row.category.trim().toLowerCase())) {
      const category = { id: crypto.randomUUID(), name: row.category.trim(), kind: row.kind };
      newCategories.push(category); allCategories.push(category);
    }
  }
  const resolved = resolveImportRows(rows, allAccounts, allCategories);
  resolved.forEach(({ row }, index) => { row.issues = [...new Set([...rows[index].issues, ...row.issues])]; });
  const valid = resolved.filter(item => !item.row.issues.length);
  const accountIds = new Set(valid.flatMap(item => [item.movement.account_id, item.movement.transfer_account_id]));
  const categoryIds = new Set(valid.map(item => item.movement.category_id));
  return { resolved, newAccounts: newAccounts.filter(a => accountIds.has(a.id)), newCategories: newCategories.filter(c => categoryIds.has(c.id)) };
}
