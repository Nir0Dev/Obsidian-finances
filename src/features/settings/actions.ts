"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import {
  accountMethodErrorMessage,
  createAccountMethod,
  deleteAccountMethod,
  parseAccountMethod,
  parseAccountMethodId,
  updateAccountMethod,
  type AccountMethodState,
} from "@/features/settings/account-methods";
import { parseAccountTemplate, saveAccountTemplate } from "@/features/settings/account-templates";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function saveAccountTemplateAction(_previous: { status: "idle" | "success" | "error"; message: string }, form: FormData): Promise<{ status: "idle" | "success" | "error"; message: string }> {
  const { userId } = await auth.protect();
  const parsed = parseAccountTemplate(form);
  if (!("value" in parsed) || !parsed.value) return { status: "error" as const, message: parsed.error ?? "Datos inválidos." };
  try {
    await saveAccountTemplate(createServerSupabaseClient(), userId, parsed.value);
    revalidatePath("/dashboard/settings");
    revalidatePath("/dashboard/accounts");
    return { status: "success" as const, message: "Método actualizado." };
  } catch {
    return { status: "error" as const, message: "No pudimos guardar el método. Comprobá que la migración esté aplicada." };
  }
}

const idle: AccountMethodState = { status: "idle", message: "" };

function revalidateMethods() {
  revalidatePath("/dashboard/settings");
  revalidatePath("/dashboard/accounts");
  revalidatePath("/dashboard");
}

export async function createAccountMethodAction(
  _previous: AccountMethodState,
  form: FormData,
): Promise<AccountMethodState> {
  await auth.protect();
  const parsed = parseAccountMethod(form);
  if ("error" in parsed) return { ...idle, status: "error", message: parsed.error };
  try {
    const method = await createAccountMethod(createServerSupabaseClient(), parsed.value);
    revalidateMethods();
    return { status: "success", message: "Método creado.", method };
  } catch (error) {
    return { ...idle, status: "error", message: accountMethodErrorMessage(error) };
  }
}

export async function updateAccountMethodAction(
  _previous: AccountMethodState,
  form: FormData,
): Promise<AccountMethodState> {
  const { userId } = await auth.protect();
  const parsed = parseAccountMethod(form, true);
  if ("error" in parsed) return { ...idle, status: "error", message: parsed.error };
  try {
    await updateAccountMethod(createServerSupabaseClient(), userId, parsed.id!, parsed.value);
    revalidateMethods();
    return { status: "success", message: "Método actualizado.", method: { id: parsed.id!, ...parsed.value } };
  } catch (error) {
    return { ...idle, status: "error", message: accountMethodErrorMessage(error) };
  }
}

export async function deleteAccountMethodAction(
  _previous: AccountMethodState,
  form: FormData,
): Promise<AccountMethodState> {
  const { userId } = await auth.protect();
  const id = parseAccountMethodId(form.get("id"));
  if (!id) return { ...idle, status: "error", message: "El método indicado no es válido." };
  try {
    await deleteAccountMethod(createServerSupabaseClient(), userId, id);
    revalidateMethods();
    return { status: "success", message: "Método eliminado." };
  } catch (error) {
    return { ...idle, status: "error", message: accountMethodErrorMessage(error) };
  }
}
