import assert from "node:assert/strict";
import test from "node:test";
import { OpenRouterError } from "../../src/features/assistant/openrouter.ts";
import {
  audioFormatFromMime,
  MAX_AUDIO_BYTES,
  MAX_AUDIO_SECONDS,
  transcribeAudio,
  validateAudio,
} from "../../src/features/assistant/transcription.ts";

// Valid minimal container headers
const WEBM_BYTES = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01]);
const OGG_BYTES = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
const M4A_BYTES = new Uint8Array([
  0x00, 0x00, 0x00, 0x18,
  0x66, 0x74, 0x79, 0x70, // "ftyp"
  0x4d, 0x34, 0x41, 0x20, // "M4A "
  0x00, 0x00, 0x00, 0x00,
  0x4d, 0x34, 0x41, 0x20,
  0x69, 0x73, 0x6f, 0x6d,
]);
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const TEXT_BYTES = new TextEncoder().encode("esto no es audio, es texto plano");

test("constantes y audioFormatFromMime: MAX_AUDIO_BYTES=600_000 y soporta webm, ogg, mp4 y x-m4a ignorando codecs", () => {
  assert.equal(MAX_AUDIO_SECONDS, 60);
  assert.equal(MAX_AUDIO_BYTES, 600_000);

  assert.equal(audioFormatFromMime("audio/webm"), "webm");
  assert.equal(audioFormatFromMime("audio/webm;codecs=opus"), "webm");
  assert.equal(audioFormatFromMime("AUDIO/WEBM; codecs=opus"), "webm");
  assert.equal(audioFormatFromMime("audio/ogg"), "ogg");
  assert.equal(audioFormatFromMime("audio/ogg;codecs=opus"), "ogg");
  assert.equal(audioFormatFromMime("audio/mp4"), "m4a");
  assert.equal(audioFormatFromMime("audio/mp4;codecs=mp4a.40.2"), "m4a");
  assert.equal(audioFormatFromMime("audio/x-m4a"), "m4a");
  assert.equal(audioFormatFromMime("audio/x-m4a; codecs=aac"), "m4a");

  assert.equal(audioFormatFromMime("audio/mpeg"), null);
  assert.equal(audioFormatFromMime("audio/wav"), null);
  assert.equal(audioFormatFromMime("video/mp4"), null);
  assert.equal(audioFormatFromMime("text/plain"), null);
  assert.equal(audioFormatFromMime(""), null);
});

test("validateAudio: rechaza vacío, exceso de tamaño (>600_000), MIME inválido y firmas que no coinciden con el tipo", () => {
  // Valid containers matching MIME (without requiring duration in header)
  assert.deepEqual(validateAudio({ bytes: WEBM_BYTES, mime: "audio/webm;codecs=opus" }), { ok: true, format: "webm" });
  assert.deepEqual(validateAudio({ bytes: OGG_BYTES, mime: "audio/ogg;codecs=opus" }), { ok: true, format: "ogg" });
  assert.deepEqual(validateAudio({ bytes: M4A_BYTES, mime: "audio/mp4" }), { ok: true, format: "m4a" });
  assert.deepEqual(validateAudio({ bytes: M4A_BYTES, mime: "audio/x-m4a" }), { ok: true, format: "m4a" });

  // Empty
  assert.equal(validateAudio({ bytes: new Uint8Array(0), mime: "audio/webm" }).ok, false);

  // Oversized (> MAX_AUDIO_BYTES = 600_000)
  const tooBig = new Uint8Array(MAX_AUDIO_BYTES + 1);
  tooBig.set(WEBM_BYTES, 0);
  assert.equal(validateAudio({ bytes: tooBig, mime: "audio/webm" }).ok, false);

  // Exactly MAX_AUDIO_BYTES with valid header is accepted
  const exactMax = new Uint8Array(MAX_AUDIO_BYTES);
  exactMax.set(WEBM_BYTES, 0);
  assert.equal(validateAudio({ bytes: exactMax, mime: "audio/webm" }).ok, true);

  // Unsupported MIME
  assert.equal(validateAudio({ bytes: WEBM_BYTES, mime: "audio/mpeg" }).ok, false);
  assert.equal(validateAudio({ bytes: WEBM_BYTES, mime: "application/octet-stream" }).ok, false);

  // Content does not match declared MIME (spoofed / mismatched magic bytes)
  assert.equal(validateAudio({ bytes: TEXT_BYTES, mime: "audio/webm" }).ok, false);
  assert.equal(validateAudio({ bytes: PNG_BYTES, mime: "audio/webm" }).ok, false);
  assert.equal(validateAudio({ bytes: PNG_BYTES, mime: "audio/ogg" }).ok, false);
  assert.equal(validateAudio({ bytes: PNG_BYTES, mime: "audio/mp4" }).ok, false);
  assert.equal(validateAudio({ bytes: OGG_BYTES, mime: "audio/webm" }).ok, false);
  assert.equal(validateAudio({ bytes: WEBM_BYTES, mime: "audio/ogg" }).ok, false);
  assert.equal(validateAudio({ bytes: WEBM_BYTES, mime: "audio/mp4" }).ok, false);
  assert.equal(validateAudio({ bytes: M4A_BYTES, mime: "audio/webm" }).ok, false);
  assert.equal(validateAudio({ bytes: new Uint8Array([0x1a, 0x45]), mime: "audio/webm" }).ok, false);
});

test("transcribeAudio: envía ZDR y proveedores fijos, recorta a 1000 caracteres, parsea segundos (solo usage, solo duration, ausentes o inválidos) y no escribe en consola", async () => {
  const consoleCalls = [];
  const methods = ["log", "info", "warn", "error", "debug"];
  const originals = Object.fromEntries(methods.map((m) => [m, console[m]]));
  for (const m of methods) {
    console[m] = (...args) => consoleCalls.push([m, args]);
  }

  let capturedUrl = null;
  let capturedInit = null;
  const longText = `   ${"Gasté quince mil pesos en café ".repeat(45)}   `;
  assert.ok(longText.trim().length > 1000);

  try {
    // 1. Seconds ONLY in usage.seconds (no top-level duration)
    const resUsageOnly = await transcribeAudio(
      {
        apiKey: "sk-or-test-secret-key",
        fetchImpl: async (url, init) => {
          capturedUrl = String(url);
          capturedInit = init;
          return new Response(
            JSON.stringify({
              text: longText,
              usage: { cost: 0.00004, seconds: 4.2 },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        },
      },
      { bytes: WEBM_BYTES, format: "webm" },
    );

    assert.equal(capturedUrl, "https://openrouter.ai/api/v1/audio/transcriptions");
    assert.equal(capturedInit.method, "POST");
    assert.ok(capturedInit.signal instanceof AbortSignal, "debe configurar AbortSignal para tiempo máximo de 20s");

    const headers = new Headers(capturedInit.headers);
    assert.equal(headers.get("authorization"), "Bearer sk-or-test-secret-key");

    const body = JSON.parse(capturedInit.body);
    assert.equal(typeof body.model, "string");
    assert.ok(body.model.length > 0);
    assert.equal(body.language, "es");
    assert.deepEqual(body.input_audio, {
      data: Buffer.from(WEBM_BYTES).toString("base64"),
      format: "webm",
    });
    assert.equal(body.provider?.zdr, true);
    assert.equal(body.provider?.data_collection, "deny");
    assert.ok(Array.isArray(body.provider?.only) && body.provider.only.length > 0, "debe fijar provider.only");

    assert.equal(resUsageOnly.text.length, 1000);
    assert.equal(resUsageOnly.text, longText.trim().slice(0, 1000));
    assert.equal(resUsageOnly.costUsd, 0.00004);
    assert.equal(resUsageOnly.seconds, 4.2);

    // 2. Seconds ONLY in top-level duration (no usage.seconds)
    const resDurationOnly = await transcribeAudio(
      {
        apiKey: "sk-or-test-secret-key",
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ text: "Gasté mil", duration: 9.5, usage: { cost: 0.00006 } }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      },
      { bytes: OGG_BYTES, format: "ogg" },
    );
    assert.equal(resDurationOnly.seconds, 9.5, "debe leer duration cuando falta usage.seconds");
    assert.equal(resDurationOnly.costUsd, 0.00006);

    // 3. 200 OK without usage.cost and without seconds -> both null
    const resMissing = await transcribeAudio(
      {
        apiKey: "sk-or-test-secret-key",
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ text: "Gasté mil pesos en pan" }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      },
      { bytes: OGG_BYTES, format: "ogg" },
    );
    assert.equal(resMissing.text, "Gasté mil pesos en pan");
    assert.equal(resMissing.costUsd, null, "respuesta 200 sin usage.cost debe devolver costUsd: null");
    assert.equal(resMissing.seconds, null, "sin usage.seconds ni duration debe devolver seconds: null");

    // 4. Invalid seconds values -> null
    for (const payload of [
      { text: "Ok", usage: { seconds: "no-num", cost: 0.00001 } },
      { text: "Ok", duration: -3, usage: { cost: 0.00001 } },
      { text: "Ok", duration: "", usage: { cost: 0.00001 } },
      { text: "Ok", usage: { seconds: null, cost: 0.00001 }, duration: "NaN" },
    ]) {
      const r = await transcribeAudio(
        {
          apiKey: "sk-or-test-secret-key",
          fetchImpl: async () =>
            new Response(JSON.stringify(payload), { status: 200, headers: { "Content-Type": "application/json" } }),
        },
        { bytes: OGG_BYTES, format: "ogg" },
      );
      assert.equal(r.seconds, null, `segundos inválidos deben devolver null: ${JSON.stringify(payload)}`);
    }

    // Nothing logged to console
    assert.equal(consoleCalls.length, 0, "no debe loguear audio, texto ni errores en consola");
  } finally {
    for (const m of methods) console[m] = originals[m];
  }
});

test("transcribeAudio: errores HTTP y vencimientos (AbortError/TimeoutError) lanzan OpenRouterError con code exacto sin loguear en consola", async () => {
  const consoleCalls = [];
  const methods = ["log", "info", "warn", "error", "debug"];
  const originals = Object.fromEntries(methods.map((m) => [m, console[m]]));
  for (const m of methods) {
    console[m] = (...args) => consoleCalls.push([m, args]);
  }

  try {
    // HTTP errors with exact OpenRouterError.code
    const httpCases = [
      [401, "bad_request"],
      [402, "no_credit"],
      [403, "key_limit"],
      [429, "rate_limit"],
      [500, "upstream_unavailable"],
      [502, "upstream_unavailable"],
    ];
    for (const [status, expectedCode] of httpCases) {
      await assert.rejects(
        transcribeAudio(
          {
            apiKey: "sk-or-test-key",
            fetchImpl: async () =>
              new Response(JSON.stringify({ error: { message: `http ${status}` } }), { status }),
          },
          { bytes: OGG_BYTES, format: "ogg" },
        ),
        (err) => err instanceof OpenRouterError && err.code === expectedCode && err.status === status,
        `HTTP ${status} debe lanzar OpenRouterError con code=${expectedCode}`,
      );
    }

    // Timeout (both AbortError and TimeoutError MUST map to code: "timeout")
    for (const errName of ["AbortError", "TimeoutError"]) {
      await assert.rejects(
        transcribeAudio(
          {
            apiKey: "sk-or-test-key",
            fetchImpl: async (_url, init) => {
              assert.ok(init?.signal instanceof AbortSignal);
              throw new DOMException("Timed out", errName);
            },
          },
          { bytes: M4A_BYTES, format: "m4a" },
        ),
        (err) => err instanceof OpenRouterError && err.code === "timeout",
        `${errName} debe lanzar OpenRouterError con code="timeout"`,
      );
    }

    assert.equal(consoleCalls.length, 0, "errores de transcripción no deben escribir en consola");
  } finally {
    for (const m of methods) console[m] = originals[m];
  }
});
