import type { SupabaseClient } from "@supabase/supabase-js";
import { decimalToCents, formatMoney } from "../../lib/money.ts";

export type AccountKind = "cash" | "bank" | "credit" | "investment" | "wallet" | "other";
export type AccountCurrency = "ARS" | "USD";

export type Account = {
  id: string;
  name: string;
  kind: AccountKind;
  currency_code: AccountCurrency;
  opening_balance: string;
  created_at: string;
};

export type AccountInput = {
  name: string;
  kind: AccountKind;
  currency_code: AccountCurrency;
  opening_balance: string;
};

export type AccountActionState = { status: "idle" | "success" | "error"; message: string };

export class AccountDataError extends Error {
  readonly code: string;

  constructor(code: string) {
    super("No se pudo completar la operación de cuentas");
    this.code = code;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AMOUNT = /^-?(?:0|[1-9]\d{0,17})(?:[.,]\d{1,2})?$/;
const KINDS = ["cash", "bank", "credit", "investment", "wallet", "other"];

export function parseAccountInput(form: FormData): { value: AccountInput; error?: never } | { value?: never; error: string } {
  const rawName = form.get("name");
  const rawKind = form.get("kind");
  const rawCurrency = form.get("currency_code");
  const rawAmount = form.get("opening_balance");

  if (typeof rawName !== "string" || !rawName.trim() || rawName.trim().length > 120) {
    return { error: "El nombre debe tener entre 1 y 120 caracteres." };
  }
  if (typeof rawKind !== "string" || !KINDS.includes(rawKind)) {
    return { error: "Elegí un tipo de cuenta válido." };
  }
  if (rawCurrency !== "ARS" && rawCurrency !== "USD") {
    return { error: "Elegí ARS o USD como moneda." };
  }
  if (typeof rawAmount !== "string" || !AMOUNT.test(rawAmount.trim())) {
    return { error: "Ingresá un saldo válido con hasta dos decimales, sin separadores de miles." };
  }

  const [integer, fraction = ""] = rawAmount.trim().replace(",", ".").split(".");
  return {
    value: {
      name: rawName.trim(),
      kind: rawKind as AccountKind,
      currency_code: rawCurrency,
      opening_balance: `${integer}.${fraction.padEnd(2, "0")}`,
    },
  };
}

export function parseAccountId(value: FormDataEntryValue | null): string | null {
  return typeof value === "string" && UUID.test(value) ? value : null;
}

export function formatAccountBalance(value: string, currency: AccountCurrency): string {
  return formatMoney(decimalToCents(value), currency);
}

export async function listOwnAccounts(client: SupabaseClient, userId: string): Promise<Account[]> {
  const rows: Account[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await client.from("accounts").select("id,name,kind,currency_code,opening_balance::text,created_at").eq("user_id", userId).order("created_at", { ascending: false }).order("id").range(start, start + 499);
    if (error) throw new AccountDataError(error.code);
    rows.push(...((data ?? []) as Account[]));
    if (!data || data.length < 500) break;
  }
  return rows;
}

export async function createOwnAccount(client: SupabaseClient, input: AccountInput): Promise<void> {
  const { error } = await client.from("accounts").insert(input);
  if (error) throw new AccountDataError(error.code);
}

export async function updateOwnAccount(client: SupabaseClient, userId: string, id: string, input: AccountInput): Promise<void> {
  const { data, error } = await client
    .from("accounts")
    .update(input)
    .eq("id", id)
    .eq("user_id", userId)
    .select("id")
    .maybeSingle();
  if (error) throw new AccountDataError(error.code);
  if (!data) throw new AccountDataError("not_found");
}

export async function deleteOwnAccount(client: SupabaseClient, userId: string, id: string): Promise<void> {
  const { data, error } = await client
    .from("accounts")
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .select("id")
    .maybeSingle();
  if (error) throw new AccountDataError(error.code);
  if (!data) throw new AccountDataError("not_found");
}

export function accountErrorMessage(error: unknown, operation: "save" | "delete" = "save"): string {
  if (error instanceof Error && error.name === "SupabaseConfigurationError") {
    return "Falta la URL o la clave pública de Supabase en .env.local. Reiniciá el servidor después de agregarlas.";
  }
  if (!(error instanceof AccountDataError)) return "No pudimos conectar con Supabase. Intentá nuevamente.";
  if (error.code === "not_found") return "La cuenta no existe o no tenés permiso para modificarla.";
  if (error.code === "23503") return operation === "delete"
    ? "La cuenta tiene movimientos asociados y no puede eliminarse."
    : "No podés cambiar la moneda de una cuenta con movimientos asociados.";
  if (error.code === "23514" || error.code === "22P02") return "Los datos no cumplen las restricciones de la cuenta.";
  if (error.code === "42501") return "Tu sesión no tiene permiso para esta operación. Volvé a iniciar sesión.";
  return "No pudimos guardar el cambio. Intentá nuevamente.";
}
