import type { SupabaseClient } from "@supabase/supabase-js";
import { parseAccountId } from "../../accounts/accounts.ts";
import { decimalToCents, formatMoney, parsePositiveAmount, type BalanceMovement } from "../../../lib/money.ts";
import { dollarTypes } from "../../exchange/exchange.ts";
import type { Transfer } from "../transfers/transfers.ts";

export type TransactionKind = "income" | "expense";
export type FixedPaymentDetails = {
  original_amount?: string | number | null;
  original_currency?: string | null;
  rate?: string | number | null;
  dollar_type?: string | null;
  quote_at?: string | null;
};
export type Transaction = { id: string; kind: TransactionKind; amount: string; currency_code: string; account_id: string | null; category_id: string; note: string | null; occurred_at: string; created_at: string; fixed_payment_details?: FixedPaymentDetails | null };
export type TransactionInput = { kind: TransactionKind; amount: string; account_id: string; category_id: string; note: string | null; occurred_at: string };
export type TransactionState = { status: "idle" | "success" | "error"; message: string };

export type MovementFeedItem =
  | { type: "transaction"; data: Transaction }
  | { type: "transfer"; data: Transfer };

export function mergeMovementFeed(
  transactions: Transaction[],
  transfers: Transfer[],
): MovementFeedItem[] {
  return [
    ...transactions.map((data) => ({
      type: "transaction" as const,
      data,
    })),
    ...transfers.map((data) => ({
      type: "transfer" as const,
      data,
    })),
  ]
    .sort(
      (a, b) =>
        Date.parse(b.data.occurred_at) -
          Date.parse(a.data.occurred_at) ||
        Date.parse(b.data.created_at) -
          Date.parse(a.data.created_at) ||
        b.data.id.localeCompare(a.data.id),
    )
    .slice(0, 100);
}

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
  const { data, error } = await client.from("transactions").update(payload).eq("currency_code", payload.currency_code).eq("id", id).eq("user_id", userId).in("kind", ["income", "expense"]).select("id").maybeSingle();
  if (error) throw new TransactionDataError(error.code);
  if (!data) throw new TransactionDataError("not_found");
}

export async function deleteOwnTransaction(client: SupabaseClient, userId: string, id: string): Promise<void> {
  const { data, error } = await client.from("transactions").delete().eq("id", id).eq("user_id", userId).in("kind", ["income", "expense"]).select("id").maybeSingle();
  if (error) throw new TransactionDataError(error.code);
  if (!data) throw new TransactionDataError("not_found");
}

export async function listOwnTransactions(client: SupabaseClient, userId: string, period?: { from: string; to: string }, unassigned = false): Promise<Transaction[]> {
  let query = client.from("transactions").select("id,kind,amount::text,currency_code,account_id,category_id,note,occurred_at,created_at,fixed_payment_details").eq("user_id", userId).in("kind", ["income", "expense"]);
  if (unassigned) query = query.or("account_id.is.null,and(kind.eq.transfer,transfer_account_id.is.null)");
  if (period) query = query.gte("occurred_at", period.from).lt("occurred_at", period.to);
  const { data, error } = await query.order("occurred_at", { ascending: false }).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(100);
  if (error) throw new TransactionDataError(error.code);
  return (data ?? []) as Transaction[];
}


export async function listBalanceMovements(client: SupabaseClient, userId: string): Promise<(BalanceMovement & { occurred_at: string })[]> {
  const rows: (BalanceMovement & { occurred_at: string })[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await client.from("transactions").select("account_id,transfer_account_id,currency_code,kind,amount::text,occurred_at").eq("user_id", userId).in("kind", ["income", "expense", "transfer"]).order("id").range(start, start + 499);
    if (error) throw new TransactionDataError(error.code);
    rows.push(...((data ?? []) as typeof rows));
    if (!data || data.length < 500) break;
  }
  return rows;
}

export function fixedPaymentReference(
  details: FixedPaymentDetails | null | undefined,
  movementCurrency: string,
): string | null {
  if (!details || !details.original_currency || details.original_currency === movementCurrency) return null;
  const rawAmount = details.original_amount;
  if (rawAmount === null || rawAmount === undefined) return null;
  const amount = typeof rawAmount === "number" ? rawAmount.toFixed(2) : String(rawAmount).trim();
  let cents: bigint;
  try { cents = decimalToCents(amount); } catch { return null; }
  if (cents <= 0n) return null;
  const reference = `Referencia original: ${formatMoney(cents, details.original_currency)}`;
  const rate = details.rate === null || details.rate === undefined ? Number.NaN : Number(details.rate);
  if (!Number.isFinite(rate) || rate <= 0) return reference;
  const dollarType = typeof details.dollar_type === "string" && Object.hasOwn(dollarTypes, details.dollar_type)
    ? dollarTypes[details.dollar_type as keyof typeof dollarTypes]
    : null;
  const rateLabel = `ARS ${rate.toLocaleString("es-AR", { maximumFractionDigits: 4 })} por USD`;
  return `${reference} · ${dollarType ? `Dólar ${dollarType} ` : ""}(${rateLabel})`;
}

export function transactionErrorMessage(error: unknown): string {
  if (error instanceof Error && error.name === "SupabaseConfigurationError") return "Falta configurar Supabase. Revisá .env.local y reiniciá el servidor.";
  if (!(error instanceof TransactionDataError)) return "No pudimos conectar con Supabase. Intentá nuevamente.";
  if (error.code === "not_found") return "El movimiento no existe o no tenés permiso.";
  if (error.code === "account_missing") return "La cuenta no existe o no tenés permiso.";
  if (error.code === "currency_mismatch") return "Elegí una cuenta de la moneda original del movimiento.";
  if (error.code === "category_missing") return "La categoría no coincide con el tipo o no tenés permiso.";
  if (error.code === "23503" || error.code === "23514") return "La cuenta, categoría, moneda o importe no cumplen las restricciones.";
  if (error.code === "42501") return "Tu sesión no tiene permiso. Volvé a iniciar sesión.";
  return "No pudimos guardar el movimiento. Intentá nuevamente.";
}

export type MonthlyMovement = {
  kind: TransactionKind;
  amount: string;
  currency_code: string;
  category_id: string;
};

export async function listOwnMonthlyMovements(
  client: SupabaseClient,
  userId: string,
  from: string,
  to: string,
): Promise<MonthlyMovement[]> {
  const rows: MonthlyMovement[] = [];

  for (let start = 0; ; start += 500) {
    const { data, error } = await client
      .from("transactions")
      .select("kind,amount::text,currency_code,category_id")
      .eq("user_id", userId)
      .in("kind", ["income", "expense"])
      .gte("occurred_at", from)
      .lt("occurred_at", to)
      .order("id")
      .range(start, start + 499);

    if (error) throw new TransactionDataError(error.code);

    rows.push(...((data ?? []) as MonthlyMovement[]));
    if (!data || data.length < 500) break;
  }

  return rows;
}

export type MovementDay = {
  key: string;
  label: string;
  items: MovementFeedItem[];
};

const dayKeyFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const dayLabelFormatter = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  dateStyle: "long",
});

export function groupMovementFeedByDay(
  items: MovementFeedItem[],
): MovementDay[] {
  const days = new Map<string, MovementDay>();

  for (const item of items) {
    const date = new Date(item.data.occurred_at);
    const parts = dayKeyFormatter.formatToParts(date);
    const part = (type: string) =>
      parts.find((value) => value.type === type)?.value;

    const key = `${part("year")}-${part("month")}-${part("day")}`;
    let day = days.get(key);

    if (!day) {
      day = {
        key,
        label: dayLabelFormatter.format(date),
        items: [],
      };
      days.set(key, day);
    }

    day.items.push(item);
  }

  return [...days.values()];
}
