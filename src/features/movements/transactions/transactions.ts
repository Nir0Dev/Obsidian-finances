import type { SupabaseClient } from "@supabase/supabase-js";
import { parseAccountId } from "../../accounts/accounts.ts";
import { calculateBalances, centsToDecimal, decimalToCents, formatMoney, parsePositiveAmount, type BalanceMovement } from "../../../lib/money.ts";
import { convertCents, dollarTypes, type DollarType } from "../../exchange/exchange.ts";

export type TransactionKind = "income" | "expense";
export type FixedPaymentDetails = {
  original_amount?: string | number | null;
  original_currency?: string | null;
  rate?: string | number | null;
  dollar_type?: string | null;
  quote_at?: string | null;
};
export type Transaction = { id: string; kind: TransactionKind; amount: string; currency_code: string; account_id: string | null; category_id: string; note: string | null; occurred_at: string; created_at: string; fixed_expense_id?: string | null; fixed_payment_details?: FixedPaymentDetails | null };
export type TransactionInput = {
  id?: string;
  kind: TransactionKind;
  amount: string;
  account_id: string;
  category_id: string;
  note: string | null;
  occurred_at: string;
  currency_code?: "ARS" | "USD";
};
export type ConversionQuote = { type: DollarType; rate: string; updatedAt: string; stale?: boolean };
export type TransactionState = { status: "idle" | "success" | "error"; message: string };

export type MovementFeedItem = { type: "transaction"; data: Transaction };

export function mergeMovementFeed(
  transactions: Transaction[],
): MovementFeedItem[] {
  return transactions
    .map((data) => ({
      type: "transaction" as const,
      data,
    }))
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
  const rawCurrency = form.get("currency_code");
  if (kind !== "income" && kind !== "expense") return { error: "Elegí ingreso o gasto." };
  if (!amount) return { error: "Ingresá un importe positivo con hasta dos decimales." };
  if (!account_id || !category_id) return { error: "Elegí una cuenta y una categoría válidas." };
  if (rawCurrency !== null && rawCurrency !== "" && rawCurrency !== "ARS" && rawCurrency !== "USD") {
    return { error: "Elegí ARS o USD como moneda." };
  }
  if (typeof rawDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || !Number.isFinite(Date.parse(`${rawDate}T12:00:00Z`)) || new Date(`${rawDate}T12:00:00Z`).toISOString().slice(0, 10) !== rawDate) return { error: "Elegí una fecha válida." };
  if (typeof note !== "string" || note.trim().length > 240) return { error: "La descripción puede tener hasta 240 caracteres." };
  return {
    value: {
      kind,
      amount,
      account_id,
      category_id,
      note: note.trim() || null,
      occurred_at: `${rawDate}T12:00:00-03:00`,
      ...(rawCurrency === "ARS" || rawCurrency === "USD" ? { currency_code: rawCurrency } : {}),
    },
  };
}

export function convertMovementAmount(
  amount: string,
  fromCurrency: "ARS" | "USD",
  toCurrency: "ARS" | "USD",
  quote: ConversionQuote | null,
): { amount: string; fixed_payment_details: FixedPaymentDetails | null } {
  if (fromCurrency === toCurrency) return { amount, fixed_payment_details: null };
  if (!quote) throw new TransactionDataError("quote_unavailable");
  const converted = convertCents(decimalToCents(amount), fromCurrency, toCurrency, quote.rate);
  if (converted <= 0n) throw new TransactionDataError("converted_too_small");
  return {
    amount: centsToDecimal(converted),
    fixed_payment_details: {
      original_amount: amount,
      original_currency: fromCurrency,
      rate: quote.rate,
      dollar_type: quote.type,
      quote_at: quote.updatedAt,
    },
  };
}

async function checkedPayload(
  client: SupabaseClient,
  userId: string,
  input: TransactionInput,
  resolveQuote?: () => Promise<ConversionQuote | null>,
): Promise<{
  id?: string;
  kind: TransactionKind;
  amount: string;
  account_id: string;
  category_id: string;
  note: string | null;
  occurred_at: string;
  currency_code: string;
  fixed_payment_details?: FixedPaymentDetails;
}> {
  const [account, category] = await Promise.all([
    client.from("accounts").select("id,currency_code").eq("id", input.account_id).eq("user_id", userId).maybeSingle(),
    client.from("categories").select("id").eq("id", input.category_id).eq("user_id", userId).eq("kind", input.kind).maybeSingle(),
  ]);
  if (account.error) throw new TransactionDataError(account.error.code);
  if (category.error) throw new TransactionDataError(category.error.code);
  if (!account.data) throw new TransactionDataError("account_missing");
  if (!category.data) throw new TransactionDataError("category_missing");

  const accountCurrency = account.data.currency_code as "ARS" | "USD";
  const inputCurrency = input.currency_code ?? accountCurrency;
  let amount = input.amount;
  let fixedPaymentDetails: FixedPaymentDetails | null = null;

  if (inputCurrency !== accountCurrency) {
    const quote = resolveQuote ? await resolveQuote() : null;
    const converted = convertMovementAmount(input.amount, inputCurrency, accountCurrency, quote);
    amount = converted.amount;
    fixedPaymentDetails = converted.fixed_payment_details;
  }

  return {
    ...(input.id ? { id: input.id } : {}),
    kind: input.kind,
    amount,
    account_id: input.account_id,
    category_id: input.category_id,
    note: input.note,
    occurred_at: input.occurred_at,
    currency_code: accountCurrency,
    ...(fixedPaymentDetails ? { fixed_payment_details: fixedPaymentDetails } : {}),
  };
}

type PreviousMovement = { kind: string; amount: string; account_id: string | null };

// Al editar, el saldo ya incluye el movimiento original: se descuenta su efecto antes de comparar.
export function expenseLimit(balance: bigint, accountId: string, previous?: PreviousMovement | null): bigint {
  if (!previous || previous.account_id !== accountId) return balance;
  const amount = decimalToCents(previous.amount);
  return previous.kind === "expense" ? balance + amount : balance - amount;
}

export function expenseExceedsBalance(amount: bigint, balance: bigint, accountId: string, previous?: PreviousMovement | null): boolean {
  // Mantener o reducir un gasto nunca empeora la cuenta, aunque ya esté en negativo.
  if (previous?.kind === "expense" && previous.account_id === accountId && amount <= decimalToCents(previous.amount)) return false;
  return amount > expenseLimit(balance, accountId, previous);
}

// Saldo disponible para egresos. Devuelve null en cuentas de crédito, donde gastar aumenta la deuda.
export async function spendableBalance(client: SupabaseClient, userId: string, accountId: string): Promise<bigint | null> {
  const account = await client.from("accounts").select("id,kind,currency_code,opening_balance::text")
    .eq("id", accountId).eq("user_id", userId).maybeSingle();
  if (account.error) throw new TransactionDataError(account.error.code);
  if (!account.data) throw new TransactionDataError("account_missing");
  if (account.data.kind === "credit") return null;
  const movements: BalanceMovement[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await client.from("transactions")
      .select("account_id,transfer_account_id,currency_code,kind,amount::text")
      .eq("user_id", userId).in("kind", ["income", "expense", "transfer"])
      .or(`account_id.eq.${accountId},transfer_account_id.eq.${accountId}`)
      .order("id").range(start, start + 499);
    if (error) throw new TransactionDataError(error.code);
    // La otra punta de una transferencia no afecta el saldo de esta cuenta.
    movements.push(...((data ?? []) as BalanceMovement[]).map(movement => ({
      ...movement,
      account_id: movement.account_id === accountId ? accountId : null,
      transfer_account_id: movement.transfer_account_id === accountId ? accountId : null,
    })));
    if (!data || data.length < 500) break;
  }
  return calculateBalances([account.data], movements).get(accountId) ?? 0n;
}

export async function createOwnTransaction(
  client: SupabaseClient,
  userId: string,
  input: TransactionInput,
  resolveQuote?: () => Promise<ConversionQuote | null>,
): Promise<string> {
  const payload = await checkedPayload(client, userId, input, resolveQuote);
  if (payload.kind === "expense") {
    const balance = await spendableBalance(client, userId, payload.account_id);
    if (balance !== null && expenseExceedsBalance(decimalToCents(payload.amount), balance, payload.account_id)) throw new TransactionDataError("insufficient_balance");
  }
  const { data, error } = await client.from("transactions").insert(payload).select("id").maybeSingle();
  if (error) throw new TransactionDataError(error.code);
  return (data as { id?: string } | null)?.id ?? payload.id ?? "";
}

export async function updateOwnTransaction(client: SupabaseClient, userId: string, id: string, input: TransactionInput): Promise<void> {
  const payload = await checkedPayload(client, userId, input);
  if (payload.kind === "expense") {
    const previous = await client.from("transactions").select("kind,amount::text,account_id")
      .eq("id", id).eq("user_id", userId).in("kind", ["income", "expense"]).maybeSingle();
    if (previous.error) throw new TransactionDataError(previous.error.code);
    if (!previous.data) throw new TransactionDataError("not_found");
    const balance = await spendableBalance(client, userId, payload.account_id);
    if (balance !== null && expenseExceedsBalance(decimalToCents(payload.amount), balance, payload.account_id, previous.data)) {
      throw new TransactionDataError("insufficient_balance");
    }
  }
  const { data, error } = await client.from("transactions").update(payload).eq("currency_code", payload.currency_code).is("fixed_expense_id", null).eq("id", id).eq("user_id", userId).in("kind", ["income", "expense"]).select("id").maybeSingle();
  if (error) throw new TransactionDataError(error.code);
  if (!data) throw new TransactionDataError("not_found");
}

export async function deleteOwnTransaction(client: SupabaseClient, userId: string, id: string): Promise<void> {
  const { data, error } = await client.from("transactions").delete().eq("id", id).eq("user_id", userId).in("kind", ["income", "expense"]).select("id").maybeSingle();
  if (error) throw new TransactionDataError(error.code);
  if (!data) throw new TransactionDataError("not_found");
}

export async function listOwnTransactions(client: SupabaseClient, userId: string, period?: { from: string; to: string }, unassigned = false): Promise<Transaction[]> {
  let query = client.from("transactions").select("id,kind,amount::text,currency_code,account_id,category_id,note,occurred_at,created_at,fixed_expense_id,fixed_payment_details").eq("user_id", userId).in("kind", ["income", "expense"]);
  if (unassigned) query = query.is("account_id", null);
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
  if (error.code === "insufficient_balance") return "El importe supera el saldo de la cuenta seleccionada.";
  if (error.code === "currency_mismatch") return "Elegí una cuenta de la moneda original del movimiento.";
  if (error.code === "category_missing") return "La categoría no coincide con el tipo o no tenés permiso.";
  if (error.code === "quote_unavailable") return "No pudimos obtener la cotización para convertir entre ARS y USD. Intentá nuevamente.";
  if (error.code === "converted_too_small") return "El importe convertido es demasiado pequeño para registrarse en esta cuenta.";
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

export type MovementDay<T = MovementFeedItem> = {
  key: string;
  label: string;
  items: T[];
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

export function groupMovementFeedByDay<T extends { data: { occurred_at: string } }>(
  items: T[],
): MovementDay<T>[] {
  const days = new Map<string, MovementDay<T>>();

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
