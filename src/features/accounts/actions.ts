"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import {
  accountErrorMessage,
  createOwnAccount,
  deleteOwnAccount,
  parseAccountId,
  parseAccountInput,
  updateOwnAccount,
  type AccountActionState,
} from "@/features/accounts/accounts";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function createAccountAction(_previous: AccountActionState, form: FormData): Promise<AccountActionState> {
  await auth.protect();
  const parsed = parseAccountInput(form);
  if (!parsed.value) return { status: "error", message: parsed.error };

  try {
    await createOwnAccount(createServerSupabaseClient(), parsed.value);
    revalidatePath("/dashboard/accounts");
    revalidatePath("/dashboard");
    return { status: "success", message: "Cuenta creada." };
  } catch (error) {
    return { status: "error", message: accountErrorMessage(error) };
  }
}

export async function updateAccountAction(_previous: AccountActionState, form: FormData): Promise<AccountActionState> {
  const { userId } = await auth.protect();
  const id = parseAccountId(form.get("id"));
  if (!id) return { status: "error", message: "La cuenta indicada no es válida." };
  const parsed = parseAccountInput(form);
  if (!parsed.value) return { status: "error", message: parsed.error };

  try {
    await updateOwnAccount(createServerSupabaseClient(), userId, id, parsed.value);
    revalidatePath("/dashboard/accounts");
    revalidatePath("/dashboard");
    return { status: "success", message: "Cuenta actualizada." };
  } catch (error) {
    return { status: "error", message: accountErrorMessage(error) };
  }
}

export async function deleteAccountAction(_previous: AccountActionState, form: FormData): Promise<AccountActionState> {
  const { userId } = await auth.protect();
  const id = parseAccountId(form.get("id"));
  if (!id) return { status: "error", message: "La cuenta indicada no es válida." };

  try {
    await deleteOwnAccount(createServerSupabaseClient(), userId, id);
    revalidatePath("/dashboard/accounts");
    revalidatePath("/dashboard");
    revalidatePath("/dashboard", "layout");
    return { status: "success", message: "Cuenta eliminada. Los movimientos se conservaron." };
  } catch (error) {
    return { status: "error", message: accountErrorMessage(error, "delete") };
  }
}

export async function clearAccountMovementsAction(
  _previous: AccountActionState,
  form: FormData,
): Promise<AccountActionState> {
  await auth.protect();

  const id = parseAccountId(form.get("id"));
  if (!id || form.get("confirmation") !== "VACIAR") {
    return { status: "error", message: "Confirmación inválida." };
  }

  try {
    const { data, error } = await createServerSupabaseClient().rpc(
      "clear_account_movements",
      { p_account_id: id, p_confirmation: "VACIAR" },
    );

    if (error) {
      if (error.code === "P0002") {
        return { status: "error", message: "La cuenta no existe o no tenés permiso." };
      }
      if (error.code === "42501") {
        return { status: "error", message: "Tu sesión no tiene permiso. Volvé a iniciar sesión." };
      }
      return { status: "error", message: "No pudimos vaciar los movimientos." };
    }

    revalidatePath("/dashboard/accounts");
    revalidatePath("/dashboard/transactions");
    revalidatePath("/dashboard/transfers");
    revalidatePath("/dashboard");

    return {
      status: "success",
      message: `Movimientos eliminados: ${data}.`,
    };
  } catch {
    return {
      status: "error",
      message: "No pudimos conectar con Supabase. Intentá nuevamente.",
    };
  }
}