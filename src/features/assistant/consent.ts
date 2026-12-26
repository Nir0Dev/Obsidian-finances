export const CURRENT_CONSENT_VERSION = "2026-12-v5";

export function hasCurrentAssistantConsent(participant: {
  consented_at: string | null;
  consent_version: string | null;
}): boolean {
  return Boolean(participant.consented_at) && participant.consent_version === CURRENT_CONSENT_VERSION;
}
