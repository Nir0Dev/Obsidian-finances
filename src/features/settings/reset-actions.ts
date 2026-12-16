"use server";

import { auth, clerkClient } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type ResetResult = { status: "idle" | "error" | "success"; message: string; deleted?: boolean };

export async function resetFinanceAction(_previous: ResetResult, form: FormData): Promise<ResetResult> {
  const { userId, sessionId } = await auth.protect();
  const mode = form.get("mode");
  const phrases = { movements: "BORRAR MOVIMIENTOS", reset: "EMPEZAR DE CERO", delete_account: "ELIMINAR MI CUENTA" };
  if (typeof mode !== "string" || !Object.hasOwn(phrases, mode)
    || form.get("confirmation") !== phrases[mode as keyof typeof phrases]) {
    return { status: "error", message: "Escribí exactamente la frase de confirmación." };
  }
  let financeDeleted = false;
  try {
    const clerk = mode === "delete_account" ? await clerkClient() : null;
    if (clerk) {
      if (!sessionId) return { status: "error", message: "Volvé a iniciar sesión para eliminar tu cuenta." };
      const session = await clerk.sessions.getSession(sessionId);
      if (Date.now() - session.createdAt > 10 * 60 * 1000) {
        return { status: "error", message: "Para eliminar la cuenta, cerrá sesión y volvé a entrar. Confirmá dentro de los próximos 10 minutos." };
      }
    }
    const { error } = await createServerSupabaseClient().rpc("reset_own_finance_data", {
      p_mode: mode, p_confirmation: form.get("confirmation"),
    });
    if (error) return { status: "error", message: error.code === "PGRST202"
      ? "Falta aplicar la migración de borrado de datos." : "No se pudieron borrar los datos. Intentá nuevamente." };
    financeDeleted = true;
    if (clerk) {
      await clerk.users.deleteUser(userId);
      return { status: "success", message: "Tu cuenta fue eliminada.", deleted: true };
    }
    for (const path of ["/dashboard", "/dashboard/accounts", "/dashboard/transactions", "/dashboard/categories", "/dashboard/settings"]) {
      revalidatePath(path);
    }
    revalidatePath("/dashboard", "layout");
    return { status: "success", message: mode === "movements" ? "Se borraron tus movimientos. Las cuentas conservan su saldo inicial." : "Se borraron tus datos financieros. Las categorías predeterminadas se crearán al volver a cargar Ajustes." };
  } catch {
    return { status: "error", message: financeDeleted
      ? "Los datos financieros se borraron, pero no pudimos completar la operación de cuenta. Reintentá para terminar."
      : "No se pudo completar la operación. Intentá nuevamente." };
  }
}
