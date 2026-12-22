"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { parseAccountId } from "@/features/accounts/accounts";
import { getDollarType, getQuote } from "@/features/exchange/exchange-server";
import { createOwnTransaction, deleteOwnTransaction, parseTransactionInput, transactionErrorMessage, updateOwnTransaction, type TransactionState } from "@/features/movements/transactions/transactions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { localDay } from "@/features/planning/planning";

function revalidateFinancialPages() {
  revalidatePath("/dashboard/transactions");
  revalidatePath("/dashboard/accounts");
  revalidatePath("/dashboard");
  revalidatePath("/dashboard", "layout");
}

export async function createTransactionAction(_previous: TransactionState, form: FormData): Promise<TransactionState> {
  const { userId } = await auth.protect();
  const parsed = parseTransactionInput(form);
  if (!("value" in parsed)) return { status: "error", message: parsed.error };
  try {
    const client = createServerSupabaseClient();
    await createOwnTransaction(
      client,
      userId,
      parsed.value,
      () => getDollarType(client, userId).then(getQuote).catch(() => null),
    );
    revalidateFinancialPages();
    return { status: "success", message: "Movimiento creado." };
  } catch (error) { return { status: "error", message: transactionErrorMessage(error) }; }
}

export async function updateTransactionAction(_previous: TransactionState, form: FormData): Promise<TransactionState> {
  const { userId } = await auth.protect();
  const id = parseAccountId(form.get("id"));
  if (!id) return { status: "error", message: "Movimiento inválido." };
  const parsed = parseTransactionInput(form);
  if (!("value" in parsed)) return { status: "error", message: parsed.error };
  try {
    await updateOwnTransaction(createServerSupabaseClient(), userId, id, parsed.value);
    revalidateFinancialPages();
    return { status: "success", message: "Movimiento actualizado." };
  } catch (error) { return { status: "error", message: transactionErrorMessage(error) }; }
}

export async function deleteTransactionAction(_previous: TransactionState, form: FormData): Promise<TransactionState> {
  const { userId } = await auth.protect();
  const id = parseAccountId(form.get("id"));
  if (!id) return { status: "error", message: "Movimiento inválido." };
  try {
    await deleteOwnTransaction(createServerSupabaseClient(), userId, id);
    revalidateFinancialPages();
    return { status: "success", message: "Movimiento eliminado." };
  } catch (error) { return { status: "error", message: transactionErrorMessage(error) }; }
}

export async function updateFixedPaymentDateAction(_previous: TransactionState, form: FormData): Promise<TransactionState> {
  const { userId } = await auth.protect();
  const id = parseAccountId(form.get("id"));
  const date = form.get("occurred_at");
  if (!id || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)
    || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date || date > localDay()) {
    return { status: "error", message: "Ingresá una fecha de pago válida." };
  }
  const { data, error } = await createServerSupabaseClient().from("transactions")
    .update({ occurred_at: date + "T12:00:00-03:00" }).eq("user_id", userId).eq("id", id)
    .not("fixed_expense_id", "is", null).select("id").maybeSingle();
  if (error || !data) return { status: "error", message: "No se pudo corregir la fecha del pago." };
  revalidateFinancialPages();
  return { status: "success", message: "Fecha de pago actualizada." };
}
