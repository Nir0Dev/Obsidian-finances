import { LEGAL_BUNDLE_VERSION } from "./config.ts";

export type LegalPurpose = "age_18_plus" | "terms_and_privacy" | "ai_assistant";
export type LegalSource =
  | "sign_up"
  | "onboarding_gate"
  | "reconsent_gate"
  | "assistant_consent"
  | "settings";

export type LegalAcceptanceRow = {
  id?: string;
  purpose: LegalPurpose;
  document_version: string;
  accepted_at: string;
  revoked_at: string | null;
  source?: string;
};

export type LegalAcceptanceState =
  | "accepted"
  | "needs_initial"
  | "needs_reconsent"
  | "migration_pending";

export type LegalAcceptanceSummary = {
  state: LegalAcceptanceState;
  requiredVersion: string;
  acceptedVersion: string | null;
  acceptedAt: string | null;
  ageConfirmedAt: string | null;
  previousVersion: string | null;
  previousAcceptedAt: string | null;
  history: LegalAcceptanceRow[];
};

const ALLOWED_CLIENT_SOURCES = new Set<LegalSource>([
  "sign_up",
  "onboarding_gate",
  "reconsent_gate",
  "settings",
]);

export function evaluateLegalAcceptance(
  rows: readonly LegalAcceptanceRow[],
  requiredVersion: string = LEGAL_BUNDLE_VERSION,
): LegalAcceptanceSummary {
  const sorted = [...rows].sort((a, b) => Date.parse(b.accepted_at) - Date.parse(a.accepted_at));
  const active = sorted.filter((row) => row.revoked_at === null);

  const currentAge = active.find(
    (row) => row.purpose === "age_18_plus" && row.document_version === requiredVersion,
  );
  const currentTerms = active.find(
    (row) => row.purpose === "terms_and_privacy" && row.document_version === requiredVersion,
  );

  if (currentAge && currentTerms) {
    const acceptedAt =
      Date.parse(currentTerms.accepted_at) >= Date.parse(currentAge.accepted_at)
        ? currentTerms.accepted_at
        : currentAge.accepted_at;
    return {
      state: "accepted",
      requiredVersion,
      acceptedVersion: requiredVersion,
      acceptedAt,
      ageConfirmedAt: currentAge.accepted_at,
      previousVersion: null,
      previousAcceptedAt: null,
      history: sorted,
    };
  }

  const previousTerms = sorted.find(
    (row) => row.purpose === "terms_and_privacy" && row.document_version !== requiredVersion,
  );

  if (previousTerms) {
    return {
      state: "needs_reconsent",
      requiredVersion,
      acceptedVersion: null,
      acceptedAt: null,
      ageConfirmedAt: currentAge?.accepted_at ?? null,
      previousVersion: previousTerms.document_version,
      previousAcceptedAt: previousTerms.accepted_at,
      history: sorted,
    };
  }

  return {
    state: "needs_initial",
    requiredVersion,
    acceptedVersion: null,
    acceptedAt: null,
    ageConfirmedAt: currentAge?.accepted_at ?? null,
    previousVersion: null,
    previousAcceptedAt: null,
    history: sorted,
  };
}

export function validateAcceptanceForm(
  form: FormData,
  expectedVersion: string = LEGAL_BUNDLE_VERSION,
):
  | { ok: true; version: string; source: LegalSource }
  | { ok: false; error: string } {
  const ageConfirmed = form.get("age_18_plus") === "on";
  const termsAccepted = form.get("terms_and_privacy") === "on";
  const rawVersion = form.get("version");
  const rawSource = form.get("source");

  if (!ageConfirmed) {
    return {
      ok: false,
      error: "Debés declarar que tenés 18 años o más para usar Obsidian Finances.",
    };
  }

  if (!termsAccepted) {
    return {
      ok: false,
      error: "Debés aceptar los Términos y condiciones y declarar haber leído la Política de privacidad.",
    };
  }

  if (typeof rawVersion !== "string" || rawVersion.trim() !== expectedVersion) {
    return {
      ok: false,
      error: "La versión legal cambió mientras completabas el formulario. Recargá la página e intentá nuevamente.",
    };
  }

  const sourceCandidate = typeof rawSource === "string" ? rawSource.trim() : "onboarding_gate";
  const source: LegalSource = ALLOWED_CLIENT_SOURCES.has(sourceCandidate as LegalSource)
    ? (sourceCandidate as LegalSource)
    : "onboarding_gate";

  return { ok: true, version: expectedVersion, source };
}

export function formatLegalTimestamp(iso: string | null | undefined): string {
  if (!iso) return "";
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return "";
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}
