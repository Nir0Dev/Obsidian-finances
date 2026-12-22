import type { SupabaseClient } from "@supabase/supabase-js";
import { dashboardMonth } from "../../overview/dashboard-month.ts";
import { TransactionDataError, type Transaction } from "./transactions.ts";

type FilterParams = Record<string, string | string[] | undefined>;
type MovementKind = Transaction["kind"] | "transfer";
export type MovementFilters = {
  query: string;
  month: string;
  kind: MovementKind | "";
  category: string;
  method: string;
};
type Named = { id: string; name: string };
type FilterCategory = Named & { kind: string };
export type HistoryRow = Omit<Transaction, "kind" | "category_id"> & {
  kind: MovementKind;
  category_id: string | null;
  transfer_account_id: string | null;
};
export type TransferReceipt = { request_id: string; expense_id: string | null; income_id: string | null };
export type CardMovementLabel = "Pago de tarjeta" | "Anulación de pago" | "Cargo de tarjeta";
export type HistoryItem =
  | { type: "transaction"; data: Transaction; cardLabel?: CardMovementLabel }
  | { type: "transfer"; data: { id: string; occurred_at: string; created_at: string }; rows: HistoryRow[]; cardLabel?: CardMovementLabel };

const validId = (value: string | string[] | undefined) =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : "";

export function readMovementFilters(params: FilterParams): MovementFilters {
  const value = typeof params.mes === "string" ? params.mes : "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && Number(value.slice(0, 4)) >= 1900 && Number(value.slice(0, 4)) <= 9998 ? value : "";
  return {
    query: typeof params.q === "string" ? params.q.trim().slice(0, 120) : "",
    month,
    kind: params.tipo === "income" || params.tipo === "expense" || params.tipo === "transfer" ? params.tipo : "",
    category: validId(params.categoria),
    method: params.metodo === "sin-asignar" ? "sin-asignar" : validId(params.metodo),
  };
}

export function movementHistoryHref(filters: MovementFilters, page = 1): string {
  const params = new URLSearchParams();
  for (const [key, value] of [["q", filters.query], ["mes", filters.month], ["tipo", filters.kind], ["categoria", filters.category], ["metodo", filters.method]]) {
    if (value) params.set(key, value);
  }
  if (page > 1) params.set("pagina", String(page));
  return "/dashboard/transactions" + (params.size ? "?" + params.toString() : "");
}

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es-AR");

export function buildMovementHistory(rows: HistoryRow[], receipts: TransferReceipt[], categories: FilterCategory[], cardLabels: ReadonlyMap<string, CardMovementLabel> = new Map()): HistoryItem[] {
  const rowsById = new Map(rows.map(row => [row.id, row]));
  const used = new Set<string>();
  const categoryNames = new Map(categories.map(category => [category.id, fold(category.name).trim()]));
  const items: HistoryItem[] = [];
  for (const receipt of receipts) {
    const sides = [receipt.expense_id, receipt.income_id].flatMap(id => {
      const row = id && rowsById.get(id);
      return row && !used.has(row.id) ? [row] : [];
    });
    if (!sides.length) continue;
    for (const row of sides) used.add(row.id);
    items.push({ type: "transfer", data: { ...sides[0], id: receipt.request_id }, rows: sides, cardLabel: sides.map(row => cardLabels.get(row.id)).find(Boolean) });
  }
  for (const row of rows) {
    if (used.has(row.id)) continue;
    // Historical conversions did not record a pair ID. Recognize their reserved
    // category + generated memo, but do not infer a pairing from names or amounts.
    const oldTransfer = categoryNames.get(row.category_id ?? "") === "traspaso entre cuentas"
      && /^traspaso (hacia|desde) /i.test(row.note ?? "");
    if (row.kind === "transfer" || oldTransfer) {
      items.push({ type: "transfer", data: row, rows: [row] });
    } else if (row.category_id) {
      items.push({ type: "transaction", data: { ...row, kind: row.kind, category_id: row.category_id }, cardLabel: cardLabels.get(row.id) });
    }
  }
  return items.sort((a, b) =>
    Date.parse(b.data.occurred_at) - Date.parse(a.data.occurred_at)
    || Date.parse(b.data.created_at) - Date.parse(a.data.created_at)
    || b.data.id.localeCompare(a.data.id));
}

export function filterMovementHistory(items: HistoryItem[], filters: MovementFilters, accounts: Named[], categories: FilterCategory[]) {
  const names = new Map(accounts.map(account => [account.id, account.name]));
  const labels = new Map(categories.map(category => [category.id, category.name]));
  const words = fold(filters.query).split(/\s+/).filter(Boolean);
  const period = filters.month ? dashboardMonth(filters.month) : null;
  return items.filter(item => {
    const kind = item.type === "transfer" ? "transfer" : item.data.kind;
    if (filters.kind && kind !== filters.kind) return false;
    if (period && (Date.parse(item.data.occurred_at) < Date.parse(period.from) || Date.parse(item.data.occurred_at) >= Date.parse(period.to))) return false;
    const rows = item.type === "transfer" ? item.rows : [{ ...item.data, transfer_account_id: null }];
    if (filters.category && !rows.some(row => row.category_id === filters.category)) return false;
    if (filters.method === "sin-asignar" && !rows.some(row => row.account_id === null)) return false;
    if (filters.method && filters.method !== "sin-asignar" && !rows.some(row => row.account_id === filters.method || row.transfer_account_id === filters.method)) return false;
    if (!words.length) return true;
    const text = fold([
      kind === "transfer" ? "traspaso transferencia" : kind === "income" ? "ingreso" : "egreso gasto",
      item.cardLabel,
      ...rows.flatMap(row => [
        row.note, labels.get(row.category_id ?? ""), names.get(row.account_id ?? "") ?? "sin metodo",
        names.get(row.transfer_account_id ?? ""), row.amount, row.amount.replace(".", ","), row.currency_code,
      ]),
    ].filter(Boolean).join(" "));
    return words.every(word => text.includes(word));
  });
}

export async function listMovementHistory(client: SupabaseClient, userId: string) {
  const pageSize = 500;
  async function readRows() {
    const rows: HistoryRow[] = [];
    for (let start = 0; ; start += pageSize) {
      const query = client.from("transactions")
        .select("id,kind,amount::text,currency_code,account_id,transfer_account_id,category_id,note,occurred_at,created_at,fixed_expense_id,fixed_payment_details")
        .eq("user_id", userId).in("kind", ["income", "expense", "transfer"]);
      const { data, error } = await query.order("id").range(start, start + pageSize - 1);
      if (error) throw new TransactionDataError(error.code);
      rows.push(...((data ?? []) as HistoryRow[]));
      if (!data || data.length < pageSize) return rows;
    }
  }
  async function readReceipts() {
    const rows: TransferReceipt[] = [];
    for (let start = 0; ; start += pageSize) {
      const { data, error } = await client.from("account_balance_moves").select("request_id,expense_id,income_id")
        .eq("user_id", userId).order("request_id").range(start, start + pageSize - 1);
      if (error) throw new TransactionDataError(error.code);
      rows.push(...(data ?? []));
      if (!data || data.length < pageSize) return rows;
    }
  }
  return Promise.all([readRows(), readReceipts()]);
}

export async function listCardMovementLabels(client: SupabaseClient, userId: string) {
  const labels = new Map<string, CardMovementLabel>();
  const pageSize = 500;
  const missing = (code: string) => code === "42P01" || code === "PGRST205";
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await client.from("credit_card_payments")
      .select("expense_id,income_id,reverse_expense_id,reverse_income_id")
      .eq("user_id", userId).order("id").range(start, start + pageSize - 1);
    if (error && missing(error.code)) break;
    if (error) throw new TransactionDataError(error.code);
    for (const row of data ?? []) {
      for (const id of [row.expense_id, row.income_id]) if (id) labels.set(id, "Pago de tarjeta");
      for (const id of [row.reverse_expense_id, row.reverse_income_id]) if (id) labels.set(id, "Anulación de pago");
    }
    if ((data?.length ?? 0) < pageSize) break;
  }
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await client.from("credit_card_adjustments")
      .select("transaction_id").eq("user_id", userId).order("id").range(start, start + pageSize - 1);
    if (error && missing(error.code)) break;
    if (error) throw new TransactionDataError(error.code);
    for (const row of data ?? []) if (row.transaction_id) labels.set(row.transaction_id, "Cargo de tarjeta");
    if ((data?.length ?? 0) < pageSize) break;
  }
  return labels;
}