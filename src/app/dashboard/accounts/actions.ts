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
} from "@/lib/accounts";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function createAccountAction(_previous: AccountActionState, form: FormData): Promise<AccountActionState> {
  await auth.protect();
  const parsed = parseAccountInput(form);
  if (!parsed.value) return { status: "error", message: parsed.error };

  try {
    await createOwnAccount(createServerSupabaseClient(), parsed.value);
    revalidatePath("/dashboard/accounts");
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
    return { status: "success", message: "Cuenta eliminada." };
  } catch (error) {
    return { status: "error", message: accountErrorMessage(error, "delete") };
  }
}
