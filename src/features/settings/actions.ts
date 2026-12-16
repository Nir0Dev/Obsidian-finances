"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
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
