"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { validateAcceptanceForm } from "./acceptance";
import { LEGAL_BUNDLE_VERSION } from "./config";

export type LegalActionResult = {
  status: "idle" | "error" | "success";
  message: string;
};

export async function recordLegalAcceptanceAction(
  _previous: LegalActionResult,
  formData: FormData,
): Promise<LegalActionResult> {
  await auth.protect();

  const parsed = validateAcceptanceForm(formData, LEGAL_BUNDLE_VERSION);
  if (!parsed.ok) {
    return { status: "error", message: parsed.error };
  }

  try {
    const client = createServerSupabaseClient();
    const { error } = await client.rpc("record_legal_acceptance", {
      p_version: parsed.version,
      p_age_confirmed: true,
      p_terms_privacy_accepted: true,
      p_source: parsed.source,
    });

    if (error) {
      if (error.code === "PGRST202" || error.code === "PGRST205" || error.code === "42P01") {
        return {
          status: "error",
          message: "Falta aplicar la migración local de registros legales antes de guardar tu aceptación.",
        };
      }
      return {
        status: "error",
        message: "No pudimos registrar tu aceptación en este momento. Intentá nuevamente.",
      };
    }

    revalidatePath("/dashboard", "layout");
    revalidatePath("/dashboard/settings");
    return { status: "success", message: "Registramos tu aceptación correctamente." };
  } catch {
    return {
      status: "error",
      message: "No pudimos conectar con el servidor para registrar tu aceptación. Intentá nuevamente.",
    };
  }
}
