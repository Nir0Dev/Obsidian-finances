"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { parseAccountId } from "@/features/accounts/accounts";
import type { TransferState } from "@/features/movements/transfers/transfers";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function assignTransferAccounts(_previous: TransferState, form: FormData): Promise<TransferState> {
  const { userId } = await auth.protect();
  const id = parseAccountId(form.get("id"));
  const source = parseAccountId(form.get("account_id"));
  const target = parseAccountId(form.get("transfer_account_id"));
  if (!id || !source || !target || source === target) return { status: "error", message: "Elegí dos cuentas distintas." };
  try {
    const client = createServerSupabaseClient();
    const movement = await client.from("transactions").select("currency_code").eq("id", id).eq("user_id", userId).eq("kind", "transfer").maybeSingle();
    if (movement.error || !movement.data) return { status: "error", message: "La transferencia no está disponible." };
    const accounts = await client.from("accounts").select("id").eq("user_id", userId).eq("currency_code", movement.data.currency_code).in("id", [source, target]);
    if (accounts.error || accounts.data?.length !== 2) return { status: "error", message: "Las cuentas deben ser tuyas y de la moneda original." };
    const result = await client.from("transactions").update({ account_id: source, transfer_account_id: target })
      .eq("id", id).eq("user_id", userId).eq("kind", "transfer").eq("currency_code", movement.data.currency_code).select("id").maybeSingle();
    if (result.error || !result.data) return { status: "error", message: "No se pudieron asignar las cuentas." };
    revalidatePath("/dashboard", "layout");
    return { status: "success", message: "Cuentas asignadas." };
  } catch {
    return { status: "error", message: "No pudimos conectar. Intentá nuevamente." };
  }
}
