import type { SupabaseClient } from "@supabase/supabase-js";
import { parseAccountId } from "../../accounts/accounts.ts";
import { convertCents } from "../../exchange/exchange.ts";
import { spendableBalance } from "../transactions/transactions.ts";
import { centsToDecimal, decimalToCents, parsePositiveAmount } from "../../../lib/money.ts";

export type TransferInput = {
  id: string;
  account_id: string;
  transfer_account_id: string;
  amount: string;
  target_amount: string | null;
  note: string | null;
  occurred_at: string;
};

export type TransferState = { status: "idle" | "success" | "error"; message: string };

export class TransferDataError extends Error {
  readonly code: string;
  constructor(code: string) {
    super("No se pudo mover el saldo entre cuentas");
    this.code = code;
  }
}

export function parseTransferInput(form: FormData): { value: TransferInput } | { error: string } {
  const id = parseAccountId(form.get("id"));
  const account_id = parseAccountId(form.get("account_id"));
  const transfer_account_id = parseAccountId(form.get("transfer_account_id"));
  const amount = parsePositiveAmount(form.get("amount"));
  const rawTargetAmount = form.get("target_amount");
  const hasTargetAmount = typeof rawTargetAmount === "string" && rawTargetAmount.trim() !== "";
  const target_amount = hasTargetAmount ? parsePositiveAmount(rawTargetAmount) : null;
  const rawDate = form.get("occurred_at");
  const note = form.get("note");

  if (!id) return { error: "La solicitud de movimiento de saldo no es válida." };
  if (!account_id || !transfer_account_id || account_id === transfer_account_id) {
    return { error: "Elegí dos cuentas diferentes y válidas." };
  }
  if (!amount) return { error: "Ingresá un importe positivo con hasta dos decimales." };
  if (hasTargetAmount && !target_amount) {
    return { error: "Ingresá un importe acreditado positivo con hasta dos decimales." };
  }
  if (
    typeof rawDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(rawDate) ||
    !Number.isFinite(Date.parse(`${rawDate}T12:00:00Z`)) ||
    new Date(`${rawDate}T12:00:00Z`).toISOString().slice(0, 10) !== rawDate
  ) {
    return { error: "Elegí una fecha válida." };
  }
  if (typeof note !== "string" || note.trim().length > 240) {
    return { error: "La descripción puede tener hasta 240 caracteres." };
  }
  return {
    value: {
      id,
      account_id,
      transfer_account_id,
      amount,
      target_amount,
      note: note.trim() || null,
      occurred_at: `${rawDate}T12:00:00-03:00`,
    },
  };
}

export async function createOwnTransfer(
  client: SupabaseClient,
  userId: string,
  input: TransferInput,
): Promise<"created" | "already_saved"> {
  // Un reintento ya registrado debe llegar a la RPC aunque el saldo haya bajado.
  const receipt = await client.from("account_balance_moves").select("request_id")
    .eq("user_id", userId).eq("request_id", input.id).maybeSingle();
  if (receipt.error) throw new TransferDataError(receipt.error.code);
  if (!receipt.data) {
    const balance = await spendableBalance(client, userId, input.account_id);
    if (balance !== null && decimalToCents(input.amount) > balance) throw new TransferDataError("insufficient_balance");
  }

  const { data, error } = await client.rpc("move_account_balance", {
    p_request_id: input.id,
    p_source_account_id: input.account_id,
    p_target_account_id: input.transfer_account_id,
    p_amount: input.amount,
    p_target_amount: input.target_amount,
    p_occurred_at: input.occurred_at,
    p_note: input.note,
  });

  if (error) {
    if (error.code === "23505") throw new TransferDataError("conflict");
    if (error.code === "42501") {
      if (error.message?.includes("account")) throw new TransferDataError("account_missing");
      throw new TransferDataError("42501");
    }
    throw new TransferDataError(error.code ?? "unknown");
  }

  const result = data as { already_saved?: boolean } | null;
  return result?.already_saved ? "already_saved" : "created";
}

export function transferErrorMessage(error: unknown): string {
  if (error instanceof Error && error.name === "SupabaseConfigurationError") {
    return "Falta configurar Supabase. Revisá .env.local y reiniciá el servidor.";
  }
  if (!(error instanceof TransferDataError)) return "No pudimos conectar con Supabase. Intentá nuevamente.";
  if (error.code === "PGRST202") return "Falta aplicar la migración de movimiento de saldos.";
  if (error.code === "account_missing") return "Una cuenta no existe o no tenés permiso para usarla.";
  if (error.code === "insufficient_balance") return "El importe supera el saldo de la cuenta de origen.";
  if (error.code === "currency_mismatch") return "Indicá el importe acreditado para mover saldo entre distintas monedas.";
  if (error.code === "conflict") return "Esta solicitud ya se usó para otro movimiento. Recargá la página.";
  if (error.code === "23503" || error.code === "23514") return "El movimiento de saldo no cumple las restricciones de cuentas o importe.";
  if (error.code === "42501") return "Tu sesión no tiene permiso. Volvé a iniciar sesión.";
  return "No pudimos registrar el movimiento de saldo. Intentá nuevamente.";
}

export function convertedTransferAmount(
  amount: string,
  source: string,
  target: string,
  rate: string | null,
) {
  const parsed = parsePositiveAmount(amount);
  if (!parsed) return null;
  if (source === target) return parsed;
  if (![source, target].every(currency => currency === "ARS" || currency === "USD")) return null;
  if (!rate || !/^\d{1,10}(?:\.\d{1,8})?$/.test(rate) || Number(rate) <= 0) return null;
  return parsePositiveAmount(centsToDecimal(convertCents(decimalToCents(parsed), source, target, rate)));
}
