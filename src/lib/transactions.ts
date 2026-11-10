import type { SupabaseClient } from "@supabase/supabase-js";
import { parseAccountId } from "./accounts.ts";
import { parsePositiveAmount, type BalanceMovement } from "./money.ts";

export type TransactionKind = "income" | "expense";
export type Transaction = { id: string; kind: TransactionKind; amount: string; currency_code: string; account_id: string; category_id: string; note: string | null; occurred_at: string; created_at: string };
export type TransactionInput = { kind: TransactionKind; amount: string; account_id: string; category_id: string; note: string | null; occurred_at: string };
export type TransactionState = { status: "idle" | "success" | "error"; message: string };

export class TransactionDataError extends Error {
  readonly code: string;
  constructor(code: string) { super("No se pudo completar la operación de movimientos"); this.code = code; }
}

export function parseTransactionInput(form: FormData): { value: TransactionInput } | { error: string } {
  const kind = form.get("kind");
  const amount = parsePositiveAmount(form.get("amount"));
  const account_id = parseAccountId(form.get("account_id"));
  const category_id = parseAccountId(form.get("category_id"));
  const rawDate = form.get("occurred_at");
  const note = form.get("note");
  if (kind !== "income" && kind !== "expense") return { error: "Elegí ingreso o gasto." };
  if (!amount) return { error: "Ingresá un importe positivo con hasta dos decimales." };
  if (!account_id || !category_id) return { error: "Elegí una cuenta y una categoría válidas." };
  if (typeof rawDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || !Number.isFinite(Date.parse(`${rawDate}T12:00:00Z`)) || new Date(`${rawDate}T12:00:00Z`).toISOString().slice(0, 10) !== rawDate) return { error: "Elegí una fecha válida." };
  if (typeof note !== "string" || note.trim().length > 240) return { error: "La descripción puede tener hasta 240 caracteres." };
  return { value: { kind, amount, account_id, category_id, note: note.trim() || null, occurred_at: `${rawDate}T12:00:00-03:00` } };
}

async function checkedPayload(client: SupabaseClient, userId: string, input: TransactionInput): Promise<TransactionInput & { currency_code: string }> {
  const [account, category] = await Promise.all([
    client.from("accounts").select("id,currency_code").eq("id", input.account_id).eq("user_id", userId).maybeSingle(),
    client.from("categories").select("id").eq("id", input.category_id).eq("user_id", userId).eq("kind", input.kind).maybeSingle(),
  ]);
  if (account.error) throw new TransactionDataError(account.error.code);
  if (category.error) throw new TransactionDataError(category.error.code);
  if (!account.data) throw new TransactionDataError("account_missing");
  if (!category.data) throw new TransactionDataError("category_missing");
  return { ...input, currency_code: account.data.currency_code };
}

export async function createOwnTransaction(client: SupabaseClient, userId: string, input: TransactionInput): Promise<void> {
  const payload = await checkedPayload(client, userId, input);
  const { error } = await client.from("transactions").insert(payload);
  if (error) throw new TransactionDataError(error.code);
}

export async function updateOwnTransaction(client: SupabaseClient, userId: string, id: string, input: TransactionInput): Promise<void> {
  const payload = await checkedPayload(client, userId, input);
  const { data, error } = await client.from("transactions").update(payload).eq("id", id).eq("user_id", userId).in("kind", ["income", "expense"]).select("id").maybeSingle();
  if (error) throw new TransactionDataError(error.code);
  if (!data) throw new TransactionDataError("not_found");
}

export async function deleteOwnTransaction(client: SupabaseClient, userId: string, id: string): Promise<void> {
  const { data, error } = await client.from("transactions").delete().eq("id", id).eq("user_id", userId).in("kind", ["income", "expense"]).select("id").maybeSingle();
  if (error) throw new TransactionDataError(error.code);
  if (!data) throw new TransactionDataError("not_found");
}

export async function listOwnTransactions(client: SupabaseClient, userId: string): Promise<Transaction[]> {
  const { data, error } = await client.from("transactions").select("id,kind,amount::text,currency_code,account_id,category_id,note,occurred_at,created_at").eq("user_id", userId).in("kind", ["income", "expense"]).order("occurred_at", { ascending: false }).order("created_at", { ascending: false }).limit(100);
  if (error) throw new TransactionDataError(error.code);
  return (data ?? []) as Transaction[];
}

export async function listBalanceMovements(client: SupabaseClient, userId: string): Promise<BalanceMovement[]> {
  const rows: BalanceMovement[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await client.from("transactions").select("account_id,currency_code,kind,amount::text").eq("user_id", userId).in("kind", ["income", "expense"]).order("id").range(start, start + 499);
    if (error) throw new TransactionDataError(error.code);
    rows.push(...((data ?? []) as BalanceMovement[]));
    if (!data || data.length < 500) break;
  }
  return rows;
}

export function transactionErrorMessage(error: unknown): string {
  if (error instanceof Error && error.name === "SupabaseConfigurationError") return "Falta configurar Supabase. Revisá .env.local y reiniciá el servidor.";
  if (!(error instanceof TransactionDataError)) return "No pudimos conectar con Supabase. Intentá nuevamente.";
  if (error.code === "not_found") return "El movimiento no existe o no tenés permiso.";
  if (error.code === "account_missing") return "La cuenta no existe o no tenés permiso.";
  if (error.code === "category_missing") return "La categoría no coincide con el tipo o no tenés permiso.";
  if (error.code === "23503" || error.code === "23514") return "La cuenta, categoría, moneda o importe no cumplen las restricciones.";
  if (error.code === "42501") return "Tu sesión no tiene permiso. Volvé a iniciar sesión.";
  return "No pudimos guardar el movimiento. Intentá nuevamente.";
}
