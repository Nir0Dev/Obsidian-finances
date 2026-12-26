import { OpenRouterError, TRANSCRIPTION_MODEL } from "./openrouter.ts";

export const MAX_AUDIO_SECONDS = 60;
export const MAX_BILLED_AUDIO_SECONDS = 65;
export const MAX_AUDIO_BYTES = 600_000;
export type AudioFormat = "webm" | "ogg" | "m4a";

const OPENROUTER_TRANSCRIPTIONS_URL = "https://openrouter.ai/api/v1/audio/transcriptions";
const MAX_TRANSCRIPT_CHARS = 1000;

export function audioFormatFromMime(mime: string): AudioFormat | null {
  if (typeof mime !== "string") return null;
  const base = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base === "audio/webm") return "webm";
  if (base === "audio/ogg") return "ogg";
  if (base === "audio/mp4" || base === "audio/x-m4a") return "m4a";
  return null;
}

function hasValidContainerSignature(bytes: Uint8Array, format: AudioFormat): boolean {
  if (format === "webm") {
    return (
      bytes.byteLength >= 4 &&
      bytes[0] === 0x1a &&
      bytes[1] === 0x45 &&
      bytes[2] === 0xdf &&
      bytes[3] === 0xa3
    );
  }
  if (format === "ogg") {
    return (
      bytes.byteLength >= 4 &&
      bytes[0] === 0x4f &&
      bytes[1] === 0x67 &&
      bytes[2] === 0x67 &&
      bytes[3] === 0x53
    );
  }
  if (format === "m4a") {
    return (
      bytes.byteLength >= 8 &&
      bytes[4] === 0x66 &&
      bytes[5] === 0x74 &&
      bytes[6] === 0x79 &&
      bytes[7] === 0x70
    );
  }
  return false;
}

export function validateAudio(input: {
  bytes: Uint8Array;
  mime: string;
}): { ok: true; format: AudioFormat } | { ok: false; error: string } {
  const bytes = input?.bytes;
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
    return { ok: false, error: "El audio está vacío. Grabá un mensaje e intentá nuevamente." };
  }
  if (bytes.byteLength > MAX_AUDIO_BYTES) {
    return { ok: false, error: "El audio supera el tamaño máximo permitido (600 KB)." };
  }
  const format = audioFormatFromMime(input.mime);
  if (!format) {
    return { ok: false, error: "Formato de audio no compatible. Usá WebM, OGG o M4A." };
  }
  if (!hasValidContainerSignature(bytes, format)) {
    return { ok: false, error: "El archivo de audio no coincide con un formato válido." };
  }
  return { ok: true, format };
}

function classifyHttpError(status: number, model: string, detail: string): OpenRouterError {
  if (status === 402) {
    return new OpenRouterError("no_credit", "Se agotó el crédito de OpenRouter.", { status, model });
  }
  if (status === 403) {
    return new OpenRouterError("key_limit", "Se alcanzó el límite configurado en la clave de OpenRouter.", {
      status,
      model,
    });
  }
  if (status === 429) {
    return new OpenRouterError("rate_limit", "OpenRouter recibió demasiados pedidos en este momento.", {
      status,
      model,
    });
  }
  if (status >= 500) {
    return new OpenRouterError("upstream_unavailable", "El proveedor de transcripción no respondió correctamente.", {
      status,
      model,
    });
  }
  return new OpenRouterError("bad_request", detail || "Error en la solicitud de transcripción.", { status, model });
}

export async function transcribeAudio(
  deps: { apiKey: string; fetchImpl?: typeof fetch },
  input: { bytes: Uint8Array; format: AudioFormat },
): Promise<{ text: string; costUsd: number | null; seconds: number | null }> {
  const apiKey = (deps.apiKey ?? "").trim();
  if (!apiKey) {
    throw new OpenRouterError("missing_api_key", "Falta configurar la clave de OpenRouter.", {
      model: TRANSCRIPTION_MODEL.id,
    });
  }

  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TRANSCRIPTION_MODEL.timeoutMs);

  try {
    const base64Audio = Buffer.from(input.bytes.buffer, input.bytes.byteOffset, input.bytes.byteLength).toString(
      "base64",
    );
    const response = await fetchImpl(OPENROUTER_TRANSCRIPTIONS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "X-Title": "Obsidian Finances Assistant",
      },
      body: JSON.stringify({
        model: TRANSCRIPTION_MODEL.id,
        input_audio: {
          data: base64Audio,
          format: input.format,
        },
        language: "es",
        provider: {
          only: [...TRANSCRIPTION_MODEL.providers],
          zdr: true,
          data_collection: "deny",
        },
      }),
      signal: controller.signal,
    });

    const rawBody = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }

    if (!response.ok) {
      const errMsg =
        typeof (parsed.error as Record<string, unknown> | undefined)?.message === "string"
          ? String((parsed.error as Record<string, unknown>).message)
          : `HTTP ${response.status}`;
      throw classifyHttpError(response.status, TRANSCRIPTION_MODEL.id, errMsg);
    }

    if (typeof parsed.text !== "string") {
      throw new OpenRouterError("invalid_response", "Respuesta inesperada del servicio de transcripción.", {
        model: TRANSCRIPTION_MODEL.id,
      });
    }

    const usage = (parsed.usage && typeof parsed.usage === "object" ? parsed.usage : {}) as Record<string, unknown>;
    const hasCost = usage.cost !== undefined && usage.cost !== null && usage.cost !== "";
    const parsedCost = hasCost ? Number(usage.cost) : Number.NaN;
    const costUsd = Number.isFinite(parsedCost) ? Math.max(0, parsedCost) : null;

    const rawSeconds = usage.seconds ?? parsed.duration;
    const hasSeconds = rawSeconds !== undefined && rawSeconds !== null && rawSeconds !== "";
    const parsedSeconds = hasSeconds ? Number(rawSeconds) : Number.NaN;
    const seconds = Number.isFinite(parsedSeconds) && parsedSeconds > 0 ? parsedSeconds : null;

    return {
      text: parsed.text.trim().slice(0, MAX_TRANSCRIPT_CHARS),
      costUsd,
      seconds,
    };
  } catch (error) {
    if (error instanceof OpenRouterError) throw error;
    if (
      (error instanceof Error || error instanceof DOMException) &&
      (error.name === "AbortError" || error.name === "TimeoutError")
    ) {
      throw new OpenRouterError("timeout", "La transcripción tardó demasiado. Intentá nuevamente.", {
        model: TRANSCRIPTION_MODEL.id,
      });
    }
    throw new OpenRouterError("upstream_unavailable", "No se pudo conectar con el servicio de transcripción.", {
      model: TRANSCRIPTION_MODEL.id,
    });
  } finally {
    clearTimeout(timer);
  }
}
