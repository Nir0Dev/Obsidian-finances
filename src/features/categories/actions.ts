"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { categoryErrorMessage, createOwnCategory, deleteOwnCategory, parseCategoryInput, updateOwnCategory, type CategoryState } from "@/features/categories/categories";
import { parseAccountId } from "@/features/accounts/accounts";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function createCategoryAction(_previous: CategoryState, form: FormData): Promise<CategoryState> {
  await auth.protect();
  const parsed = parseCategoryInput(form);
  if (!("value" in parsed)) return { status: "error", message: parsed.error };
  try {
    await createOwnCategory(createServerSupabaseClient(), parsed.value);
    revalidatePath("/dashboard/categories");
    revalidatePath("/dashboard/settings");
    revalidatePath("/dashboard/transactions");
    revalidatePath("/dashboard");
    return { status: "success", message: "Categoría creada." };
  } catch (error) { return { status: "error", message: categoryErrorMessage(error) }; }
}

export async function updateCategoryAction(_previous: CategoryState, form: FormData): Promise<CategoryState> {
  const { userId } = await auth.protect();
  const parsed = parseCategoryInput(form, true);
  if (!("value" in parsed) || !parsed.id) return { status: "error", message: "error" in parsed ? parsed.error : "Categoría inválida." };
  try {
    const changed = await updateOwnCategory(createServerSupabaseClient(), userId, parsed.id, parsed.value, form.get("confirm_type_change") === "yes");
    revalidatePath("/dashboard/categories");
    revalidatePath("/dashboard/settings");
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/transactions");
    revalidatePath("/dashboard/accounts");
    return { status: "success", message: changed > 0 ? `Categoría y ${changed} movimientos actualizados.` : "Categoría actualizada." };
  } catch (error) { return { status: "error", message: categoryErrorMessage(error) }; }
}

export async function deleteCategoryAction(_previous: CategoryState, form: FormData): Promise<CategoryState> {
  const { userId } = await auth.protect();
  const id = parseAccountId(form.get("id"));
  if (!id) return { status: "error", message: "Categoría inválida." };
  try {
    await deleteOwnCategory(createServerSupabaseClient(), userId, id);
    revalidatePath("/dashboard/categories");
    revalidatePath("/dashboard/settings");
    revalidatePath("/dashboard");
    return { status: "success", message: "Categoría eliminada." };
  } catch (error) { return { status: "error", message: categoryErrorMessage(error) }; }
}
