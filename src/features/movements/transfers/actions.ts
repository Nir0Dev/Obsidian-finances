"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createOwnTransfer, parseTransferInput, transferErrorMessage, type TransferState } from "@/features/movements/transfers/transfers";

export async function createTransferAction(_previous: TransferState, form: FormData): Promise<TransferState> {
  const { userId } = await auth.protect();
  const parsed = parseTransferInput(form);
  if (!("value" in parsed)) return { status: "error", message: parsed.error };
  try {
    const result = await createOwnTransfer(createServerSupabaseClient(), userId, parsed.value);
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
