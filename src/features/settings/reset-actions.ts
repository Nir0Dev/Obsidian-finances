"use server";

import { auth, clerkClient } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type ResetResult = { status: "idle" | "error" | "success"; message: string; deleted?: boolean };

const rpcConfirmations = {
  movements: "BORRAR MOVIMIENTOS",
  reset: "EMPEZAR DE CERO",
  delete_account: "ELIMINAR MI CUENTA",
} as const;

type ResetMode = keyof typeof rpcConfirmations;

export async function resetFinanceAction(_previous: ResetResult, form: FormData): Promise<ResetResult> {
  const { userId, sessionId } = await auth.protect();
  const mode = form.get("mode");
  if (typeof mode !== "string" || !Object.hasOwn(rpcConfirmations, mode)) {
    return { status: "error", message: "Operación no válida." };
  }
  const typedMode = mode as ResetMode;

  if (typedMode === "delete_account") {
    if (form.get("confirmation") !== "CONFIRMAR") {
      return { status: "error", message: "Escribí exactamente CONFIRMAR para eliminar tu cuenta." };
    }
  } else if (form.get("confirmed") !== "yes") {
    return { status: "error", message: "Confirmá la operación antes de continuar." };
  }

  let financeDeleted = false;
  try {
    const clerk = typedMode === "delete_account" ? await clerkClient() : null;
    if (clerk) {
      if (!sessionId) return { status: "error", message: "Volvé a iniciar sesión para eliminar tu cuenta." };
      const session = await clerk.sessions.getSession(sessionId);
      if (Date.now() - session.createdAt > 10 * 60 * 1000) {
        return { status: "error", message: "Para eliminar la cuenta, cerrá sesión y volvé a entrar. Confirmá dentro de los próximos 10 minutos." };
      }
    }
    const { error } = await createServerSupabaseClient().rpc("reset_own_finance_data", {
      p_mode: typedMode,
      p_confirmation: rpcConfirmations[typedMode],
    });
    if (error) {
      return {
        status: "error",
        message: error.code === "PGRST202"
          ? "Falta aplicar la migración de borrado de datos."
          : "No se pudieron borrar los datos. Intentá nuevamente.",
      };
    }
    financeDeleted = true;
    if (clerk) {
      await clerk.users.deleteUser(userId);
      return { status: "success", message: "Tu cuenta fue eliminada.", deleted: true };
    }
    for (const path of ["/dashboard", "/dashboard/accounts", "/dashboard/transactions", "/dashboard/categories", "/dashboard/settings", "/dashboard/alerts"]) {
      revalidatePath(path);
    }
    revalidatePath("/dashboard", "layout");
    return {
      status: "success",
      message: typedMode === "movements"
        ? "Se borraron tus movimientos. Las cuentas conservan su saldo inicial."
        : "Se borraron tus datos financieros. Las categorías predeterminadas se crearán al volver a cargar Ajustes.",
    };
  } catch {
    return {
      status: "error",
      message: financeDeleted
        ? "Tus datos en Obsidian Finances se borraron, pero falló la baja de tu usuario en Clerk. Reintentá ahora para completar la eliminación o escribinos desde Centro legal."
        : "No se pudo completar la operación. Intentá nuevamente.",
    };
  }
}
