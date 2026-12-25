import type { SupabaseClient } from "@supabase/supabase-js";
import { decimalToCents } from "../../lib/money.ts";
import { spendableBalance } from "../movements/transactions/transactions.ts";

export type CreditCardConfig = {
  account_id: string; currency_code: "ARS" | "USD"; bank: string; network: "visa" | "mastercard" | "amex" | "other";
  last_four: string | null; credit_limit: string | null; closing_day: number | null; due_day: number | null; tracking_from: string;
};
export type CardStatement = {
  id: string; account_id: string; cycle_start: string; snapshot_close: string; snapshot_total: string;
  closing_date: string; due_date: string; recorded_total: string; official_total: string | null;
  confirmed_available: string | null; confirmed_at: string | null; paid_total: string; adjustment_total: string;
};
export type CardPayment = {
  id: string; account_id: string; source_account_id: string; statement_id: string; amount: string; paid_on: string;
  expense_id: string; income_id: string; reversed_at: string | null; reverse_expense_id: string | null; reverse_income_id: string | null;
};
export type CardAdjustment = {
  id: string; account_id: string; statement_id: string; transaction_id: string; amount: string; posted_on: string;
  kind: "interest" | "tax" | "fee";
};
export type CreditCardData = { configs: CreditCardConfig[]; statements: CardStatement[]; payments: CardPayment[]; adjustments: CardAdjustment[] };
export type CardActionState = { status: "idle" | "success" | "error"; message: string };
export class CreditCardDataError extends Error {
  readonly code: string;
  constructor(code: string) { super("No se pudieron cargar las tarjetas."); this.code = code; }
}

export async function cardPaymentExceedsBalance(
  client: SupabaseClient, userId: string, requestId: string, sourceId: string, amount: string,
): Promise<boolean> {
  // Un reintento ya registrado debe llegar a la RPC aunque el saldo haya bajado.
  const { data, error } = await client.from("credit_card_payments").select("id").eq("user_id", userId).eq("id", requestId).maybeSingle();
  if (error) throw new CreditCardDataError(error.code);
  if (data) return false;
  const balance = await spendableBalance(client, userId, sourceId);
  return balance !== null && decimalToCents(amount) > balance;
}

// Deterministic pagination keeps reconciliation totals exact even on long histories.
async function allOwn<T>(client: SupabaseClient, userId: string, table: string, columns: string, order = "id"): Promise<T[]> {
  const result: T[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await client.from(table).select(columns).eq("user_id", userId).order(order).range(start, start + 499);
    if (error) throw new CreditCardDataError(error.code);
    result.push(...(data ?? []) as T[]);
    if (!data || data.length < 500) return result;
  }
}

export async function listCreditCardData(client: SupabaseClient, userId: string): Promise<CreditCardData> {
  const [configs, statements, payments, adjustments] = await Promise.all([
    allOwn<CreditCardConfig>(client, userId, "credit_card_configs", "account_id,currency_code,bank,network,last_four,credit_limit::text,closing_day,due_day,tracking_from", "account_id"),
    allOwn<CardStatement>(client, userId, "credit_card_statement_totals", "id,account_id,cycle_start,snapshot_close,snapshot_total::text,closing_date,due_date,recorded_total::text,official_total::text,confirmed_available::text,confirmed_at,paid_total::text,adjustment_total::text"),
    allOwn<CardPayment>(client, userId, "credit_card_payments", "id,account_id,statement_id,source_account_id,amount::text,paid_on,expense_id,income_id,reversed_at,reverse_expense_id,reverse_income_id"),
    allOwn<CardAdjustment>(client, userId, "credit_card_adjustments", "id,account_id,statement_id,transaction_id,amount::text,posted_on,kind"),
  ]);
  statements.sort((a, b) => b.closing_date.localeCompare(a.closing_date));
  return { configs, statements, payments, adjustments };
}
