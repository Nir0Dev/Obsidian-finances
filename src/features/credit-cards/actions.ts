"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { parseAccountId } from "../accounts/accounts";
import { parsePositiveAmount } from "@/lib/money";
import { TransactionDataError, transactionErrorMessage } from "../movements/transactions/transactions";
import { cardPaymentExceedsBalance, type CardActionState } from "./repository";

const fields = {
  configure: "account_id name bank network last_four currency_code credit_limit closing_day due_day tracking_from opening_debt effective_on",
  close: "account_id closing_date due_date",
  reconcile: "account_id statement_id official_total closing_date due_date confirmed_available confirmed_at",
  purchase: "account_id amount posted_on category_id note",
  refund: "account_id amount posted_on category_id note",
  charge: "account_id statement_id amount posted_on category_id note kind",
  payment: "account_id statement_id amount source_account_id paid_on",
  reverse: "account_id payment_id",
} as const;
const money = new Set(["amount", "official_total", "credit_limit", "confirmed_available", "opening_debt"]);
const labels = {configure: "Tarjeta guardada.", close: "Resumen cerrado.", reconcile: "Resumen conciliado.", purchase: "Consumo registrado.", refund: "Devolución registrada.", charge: "Cargo registrado.", payment: "Pago registrado.", reverse: "Pago revertido."};

export async function runCardAction(_previous: CardActionState, form: FormData): Promise<CardActionState> {
  const { userId } = await auth.protect();
  const operation = form.get("operation");
  const requestId = parseAccountId(form.get("request_id"));
  if (typeof operation !== "string" || !Object.hasOwn(fields, operation) || !requestId) return { status: "error", message: "Solicitud inválida. Volvé a abrir el formulario." };
  const key = operation as keyof typeof fields;
  const payload: Record<string, string> = {};
  for (const name of fields[key].split(" ")) {
    const v = form.get(name);
    if (v == null || v === "") continue;
    if (typeof v !== "string" || v.length > 240) return { status: "error", message: "Revisá los campos ingresados." };
    let value = v.trim();
    if (money.has(name)) value = value.replace(",", ".");
    if (name === "confirmed_at" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) value += "-03:00";
    if (value !== "") payload[name] = value;
  }
  try {
    const client = createServerSupabaseClient();
    if (key === "payment") {
      const sourceId = parseAccountId(payload.source_account_id ?? null);
      const amount = parsePositiveAmount(payload.amount);
      if (!sourceId || !amount) return { status: "error", message: "Elegí una cuenta de origen y un importe válidos." };
      if (await cardPaymentExceedsBalance(client, userId, requestId, sourceId, amount)) {
        return { status: "error", message: "El importe supera el saldo de la cuenta de origen." };
      }
    }
    const { error } = await client.rpc("credit_card_command", {p_operation: key, p_request_id: requestId, p_payload: payload});
    if (error) {
      if (error.code === "42501") return { status: "error", message: "La tarjeta, la cuenta o la categoría no está disponible para esta operación." };
      if (error.code === "23505") return { status: "error", message: "Ya existe un registro para esos datos. Revisá el resumen antes de volver a intentar." };
      if (error.code === "23514" && !/constraint|violates/i.test(error.message)) return { status: "error", message: error.message };
      if (/^22|^23/.test(error.code)) return { status: "error", message: "Revisá fechas, moneda, importes y datos del formulario." };
      return { status: "error", message: "No se pudo guardar. Verificá que la base tenga la migración de tarjetas." };
    }
    revalidatePath("/dashboard", "layout");
    return { status: "success", message: labels[key] };
  } catch (error) {
    if (error instanceof TransactionDataError) return { status: "error", message: transactionErrorMessage(error) };
    return { status: "error", message: "No se pudo conectar. Podés reintentar sin duplicar la operación." };
  }
}
