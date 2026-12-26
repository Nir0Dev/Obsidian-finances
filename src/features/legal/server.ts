import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { LEGAL_BUNDLE_VERSION } from "./config";
import {
  evaluateLegalAcceptance,
  type LegalAcceptanceRow,
  type LegalAcceptanceSummary,
} from "./acceptance";

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "PGRST205" || error.code === "42P01";
}

export async function getLegalAcceptanceStatus(
  userId: string,
  requiredVersion: string = LEGAL_BUNDLE_VERSION,
): Promise<LegalAcceptanceSummary> {
  const client = createServerSupabaseClient();
  const { data, error } = await client
    .from("legal_acceptances")
    .select("id,purpose,document_version,accepted_at,revoked_at,source")
    .eq("user_id", userId)
    .order("accepted_at", { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      return {
        state: "migration_pending",
        requiredVersion,
        acceptedVersion: null,
        acceptedAt: null,
        ageConfirmedAt: null,
        previousVersion: null,
        previousAcceptedAt: null,
        history: [],
      };
    }
    throw error;
  }

  return evaluateLegalAcceptance((data ?? []) as LegalAcceptanceRow[], requiredVersion);
}

export async function hasExistingUserActivity(userId: string): Promise<boolean> {
  try {
    const client = createServerSupabaseClient();
    const [accountsRes, txRes] = await Promise.all([
      client.from("accounts").select("id").eq("user_id", userId).limit(1),
      client.from("transactions").select("id").eq("user_id", userId).limit(1),
    ]);
    return Boolean((accountsRes.data && accountsRes.data.length > 0) || (txRes.data && txRes.data.length > 0));
  } catch {
    return false;
  }
}

export async function recordAssistantLegalAudit(
  service: SupabaseClient,
  userId: string,
  version: string,
  action: "accept" | "revoke",
): Promise<{ ok: boolean; error?: string }> {
  const nowIso = new Date().toISOString();

  if (action === "accept") {
    // Revoke any older active version before recording the current version.
    const { error: revokeOldErr } = await service
      .from("legal_acceptances")
      .update({ revoked_at: nowIso })
      .eq("user_id", userId)
      .eq("purpose", "ai_assistant")
      .neq("document_version", version)
      .is("revoked_at", null);

    if (revokeOldErr && !isMissingTableError(revokeOldErr)) {
      return { ok: false, error: revokeOldErr.message };
    }
    if (isMissingTableError(revokeOldErr)) return { ok: true };

    const { error: insertErr } = await service.from("legal_acceptances").insert({
      user_id: userId,
      purpose: "ai_assistant",
      document_version: version,
      source: "assistant_consent",
    });

    // Duplicate active row for the same version is idempotent.
    if (insertErr && insertErr.code !== "23505" && !isMissingTableError(insertErr)) {
      return { ok: false, error: insertErr.message };
    }
    return { ok: true };
  }

  const { error: revokeErr } = await service
    .from("legal_acceptances")
    .update({ revoked_at: nowIso })
    .eq("user_id", userId)
    .eq("purpose", "ai_assistant")
    .is("revoked_at", null);

  if (revokeErr && !isMissingTableError(revokeErr)) {
    return { ok: false, error: revokeErr.message };
  }
  return { ok: true };
}
