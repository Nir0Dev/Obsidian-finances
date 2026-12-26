import assert from "node:assert/strict";
import test from "node:test";
import {
  CURRENT_CONSENT_VERSION,
  hasCurrentAssistantConsent,
} from "../../src/features/assistant/consent.ts";

test("el consentimiento anterior requiere aceptar de nuevo", () => {
  const consented_at = "2026-12-09T17:10:00.000Z";
  assert.equal(hasCurrentAssistantConsent({ consented_at, consent_version: "2026-12-v2" }), false);
  assert.equal(hasCurrentAssistantConsent({ consented_at, consent_version: "2026-12-v3" }), false);
  assert.equal(hasCurrentAssistantConsent({ consented_at, consent_version: null }), false);
  assert.equal(hasCurrentAssistantConsent({ consented_at: null, consent_version: CURRENT_CONSENT_VERSION }), false);
  assert.equal(hasCurrentAssistantConsent({ consented_at, consent_version: CURRENT_CONSENT_VERSION }), true);
});