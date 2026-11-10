"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { categoryErrorMessage, createOwnCategory, deleteOwnCategory, parseCategoryInput, updateOwnCategory, type CategoryState } from "@/lib/categories";
import { parseAccountId } from "@/lib/accounts";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function createCategoryAction(_previous: CategoryState, form: FormData): Promise<CategoryState> {
  await auth.protect();
  const parsed = parseCategoryInput(form);
  if (!("value" in parsed)) return { status: "error", message: parsed.error };
  try {
    await createOwnCategory(createServerSupabaseClient(), parsed.value);
    revalidatePath("/dashboard/categories");
    return { status: "success", message: "Categoría creada." };
  } catch (error) { return { status: "error", message: categoryErrorMessage(error) }; }
}

export async function updateCategoryAction(_previous: CategoryState, form: FormData): Promise<CategoryState> {
  const { userId } = await auth.protect();
  const parsed = parseCategoryInput(form, true);
  if (!("value" in parsed) || !parsed.id) return { status: "error", message: "error" in parsed ? parsed.error : "Categoría inválida." };
  try {
    await updateOwnCategory(createServerSupabaseClient(), userId, parsed.id, parsed.value);
    revalidatePath("/dashboard/categories");
    return { status: "success", message: "Categoría actualizada." };
  } catch (error) { return { status: "error", message: categoryErrorMessage(error) }; }
}

export async function deleteCategoryAction(_previous: CategoryState, form: FormData): Promise<CategoryState> {
  const { userId } = await auth.protect();
  const id = parseAccountId(form.get("id"));
  if (!id) return { status: "error", message: "Categoría inválida." };
  try {
    await deleteOwnCategory(createServerSupabaseClient(), userId, id);
    revalidatePath("/dashboard/categories");
    return { status: "success", message: "Categoría eliminada." };
  } catch (error) { return { status: "error", message: categoryErrorMessage(error) }; }
}
