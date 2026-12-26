import assert from "node:assert/strict";
import test from "node:test";
import {
  AAIP_OFFICIAL_LEGEND,
  buildPrivacyMailto,
  getLegalConfig,
  LEGAL_BUNDLE_VERSION,
  LEGAL_DOCUMENTS,
} from "../../src/features/legal/config.ts";
import {
  evaluateLegalAcceptance,
  formatLegalTimestamp,
  validateAcceptanceForm,
} from "../../src/features/legal/acceptance.ts";

test("getLegalConfig nunca inventa identidad y señala bloqueantes de publicación", () => {
  const empty = getLegalConfig({});
  assert.equal(empty.isPublicationReady, false);
  assert.equal(empty.controllerName.configured, false);
  assert.equal(empty.controllerAddress.configured, false);
  assert.equal(empty.privacyEmail.configured, false);
  assert.equal(empty.missingPublicationFields.length, 3);
  assert.match(empty.controllerName.display, /Pendiente de completar/);
  assert.equal(buildPrivacyMailto(empty, "Consulta"), null);

  const invalidEmail = getLegalConfig({
    NEXT_PUBLIC_LEGAL_CONTROLLER_NAME: "Titular de Prueba",
    NEXT_PUBLIC_LEGAL_CONTROLLER_ADDRESS: "CABA, Argentina",
    NEXT_PUBLIC_LEGAL_PRIVACY_EMAIL: "no-es-un-correo",
  });
  assert.equal(invalidEmail.isPublicationReady, false);
  assert.equal(invalidEmail.privacyEmail.configured, false);

  const configured = getLegalConfig({
    NEXT_PUBLIC_LEGAL_CONTROLLER_NAME: "Titular de Prueba",
    NEXT_PUBLIC_LEGAL_CONTROLLER_ADDRESS: "Av. Ejemplo 123, CABA, Argentina",
    NEXT_PUBLIC_LEGAL_PRIVACY_EMAIL: "privacidad@example.test",
    NEXT_PUBLIC_LEGAL_ADDITIONAL_ROLES: "Operación técnica: Colaborador de Prueba",
  });
  assert.equal(configured.isPublicationReady, true);
  assert.equal(configured.missingPublicationFields.length, 0);
  assert.equal(configured.additionalRoles, "Operación técnica: Colaborador de Prueba");
  assert.match(
    buildPrivacyMailto(configured, "Derecho de acceso") ?? "",
    /^mailto:privacidad@example\.test\?subject=Derecho\+de\+acceso/,
  );
});

test("contiene los 4 documentos de V1 sin rutas de V2/V3 y la leyenda exacta AAIP Res. 14/2018", () => {
  const slugs = LEGAL_DOCUMENTS.map((doc) => doc.slug);
  assert.deepEqual(slugs, [
    "terminos",
    "privacidad",
    "cookies",
    "inteligencia-artificial",
  ]);
  assert.ok(!slugs.includes("whatsapp"));
  assert.ok(!slugs.includes("conexiones"));
  assert.equal(
    AAIP_OFFICIAL_LEGEND,
    "LA AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley N° 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.",
  );
});

test("evaluateLegalAcceptance distingue aceptación vigente, faltante, revocada y re-aceptación por cambio sustancial", () => {
  const empty = evaluateLegalAcceptance([], LEGAL_BUNDLE_VERSION);
  assert.equal(empty.state, "needs_initial");

  const partialOnlyAge = evaluateLegalAcceptance(
    [
      {
        purpose: "age_18_plus",
        document_version: LEGAL_BUNDLE_VERSION,
        accepted_at: "2026-12-26T12:00:00.000Z",
        revoked_at: null,
      },
    ],
    LEGAL_BUNDLE_VERSION,
  );
  assert.equal(partialOnlyAge.state, "needs_initial");

  const current = evaluateLegalAcceptance(
    [
      {
        purpose: "age_18_plus",
        document_version: LEGAL_BUNDLE_VERSION,
        accepted_at: "2026-12-26T12:00:00.000Z",
        revoked_at: null,
      },
      {
        purpose: "terms_and_privacy",
        document_version: LEGAL_BUNDLE_VERSION,
        accepted_at: "2026-12-26T12:00:05.000Z",
        revoked_at: null,
      },
    ],
    LEGAL_BUNDLE_VERSION,
  );
  assert.equal(current.state, "accepted");
  assert.equal(current.acceptedVersion, LEGAL_BUNDLE_VERSION);
  assert.equal(current.acceptedAt, "2026-12-26T12:00:05.000Z");

  // Un cambio sustancial de versión exige volver a aceptar y conserva referencia a la anterior.
  const reconsent = evaluateLegalAcceptance(current.history, "2027-02-v2");
  assert.equal(reconsent.state, "needs_reconsent");
  assert.equal(reconsent.previousVersion, LEGAL_BUNDLE_VERSION);
  assert.equal(reconsent.previousAcceptedAt, "2026-12-26T12:00:05.000Z");

  // Una fila revocada no cuenta como aceptación activa.
  const revoked = evaluateLegalAcceptance(
    [
      {
        purpose: "age_18_plus",
        document_version: LEGAL_BUNDLE_VERSION,
        accepted_at: "2026-12-26T12:00:00.000Z",
        revoked_at: null,
      },
      {
        purpose: "terms_and_privacy",
        document_version: LEGAL_BUNDLE_VERSION,
        accepted_at: "2026-12-26T12:00:00.000Z",
        revoked_at: "2026-12-26T13:00:00.000Z",
      },
    ],
    LEGAL_BUNDLE_VERSION,
  );
  assert.equal(revoked.state, "needs_initial");
});

test("validateAcceptanceForm exige ambas casillas sin DNI/fecha y rechaza versión desactualizada", () => {
  const missingAge = new FormData();
  missingAge.set("terms_and_privacy", "on");
  missingAge.set("version", LEGAL_BUNDLE_VERSION);
  assert.equal(validateAcceptanceForm(missingAge).ok, false);

  const missingTerms = new FormData();
  missingTerms.set("age_18_plus", "on");
  missingTerms.set("version", LEGAL_BUNDLE_VERSION);
  assert.equal(validateAcceptanceForm(missingTerms).ok, false);

  const wrongVersion = new FormData();
  wrongVersion.set("age_18_plus", "on");
  wrongVersion.set("terms_and_privacy", "on");
  wrongVersion.set("version", "2025-01-v0");
  assert.equal(validateAcceptanceForm(wrongVersion).ok, false);

  const valid = new FormData();
  valid.set("age_18_plus", "on");
  valid.set("terms_and_privacy", "on");
  valid.set("version", LEGAL_BUNDLE_VERSION);
  valid.set("source", "reconsent_gate");
  assert.deepEqual(validateAcceptanceForm(valid), {
    ok: true,
    version: LEGAL_BUNDLE_VERSION,
    source: "reconsent_gate",
  });

  // Origen desconocido se normaliza a onboarding_gate en lugar de inyectar valores arbitrarios.
  valid.set("source", "spoofed_source");
  assert.deepEqual(validateAcceptanceForm(valid), {
    ok: true,
    version: LEGAL_BUNDLE_VERSION,
    source: "onboarding_gate",
  });

  assert.equal(formatLegalTimestamp(null), "");
  assert.match(formatLegalTimestamp("2026-12-26T15:00:00.000Z"), /2026/);
});
