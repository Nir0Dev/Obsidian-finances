"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getDollarType, getQuote } from "@/features/exchange/exchange-server";
import { convertedTransferAmount, createOwnTransfer, parseTransferInput, transferErrorMessage, type TransferState } from "@/features/movements/transfers/transfers";

export async function createTransferAction(_previous: TransferState, form: FormData): Promise<TransferState> {
  const { userId } = await auth.protect();
  const parsed = parseTransferInput(form);
  if (!("value" in parsed)) return { status: "error", message: parsed.error };
  try {
    const client = createServerSupabaseClient();
    const { data: accounts, error } = await client.from("accounts").select("id,currency_code")
      .eq("user_id", userId).in("id", [parsed.value.account_id, parsed.value.transfer_account_id]);
    if (error) throw error;
    const source = accounts.find(account => account.id === parsed.value.account_id);
    const target = accounts.find(account => account.id === parsed.value.transfer_account_id);
    if (!source || !target) return { status: "error", message: "Una cuenta no existe o no tenés permiso para usarla." };
    let targetAmount: string | null = null;
    if (source.currency_code !== target.currency_code) {
      const quote = await getQuote(await getDollarType(client, userId));
      if (!quote) return { status: "error", message: "No hay una cotización disponible para convertir el traspaso." };
      if (form.get("quote_rate") !== quote.rate || form.get("quote_type") !== quote.type) {
        revalidatePath("/dashboard/accounts");
        return { status: "error", message: "Cambió la cotización. Revisá el nuevo importe antes de confirmar." };
      }
      targetAmount = convertedTransferAmount(parsed.value.amount, source.currency_code, target.currency_code, quote.rate);
      if (!targetAmount) return { status: "error", message: "El importe convertido no se puede registrar. Revisá el monto de origen." };
    }
    const result = await createOwnTransfer(client, userId, { ...parsed.value, target_amount: targetAmount });
    revalidatePath("/dashboard/accounts");
    revalidatePath("/dashboard/transactions");
    revalidatePath("/dashboard/alerts");
    revalidatePath("/dashboard");
    revalidatePath("/dashboard", "layout");
    return {
      status: "success",
      message: result === "already_saved"
        ? "Movimiento de saldo ya registrado. No se duplicó."
        : "Saldo movido: se registró el egreso en origen y el ingreso en destino.",
    };
  } catch (error) {
    return { status: "error", message: transferErrorMessage(error) };
  }
}
