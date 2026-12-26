"use client";

import { useEffect, useRef, useState } from "react";
import { transcribeAssistantAudioAction } from "./actions";
import type { AssistantUsageSummary } from "./server";
import { MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS } from "./transcription";

type VoiceRecorderProps = {
  disabled: boolean;
  onTranscript: (text: string) => void;
  onError: (message: string | null) => void;
  onUsageUpdate?: (usage: AssistantUsageSummary) => void;
};

type RecorderState = "idle" | "requesting" | "recording" | "transcribing";

const PREFERRED_MIMES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/ogg",
] as const;

function pickSupportedMime(): string | null {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") return null;
  for (const mime of PREFERRED_MIMES) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return null;
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function AssistantVoiceRecorder({
  disabled,
  onTranscript,
  onError,
  onUsageUpdate,
}: VoiceRecorderProps) {
  const [state, setState] = useState<RecorderState>("idle");
  const [elapsed, setElapsed] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const mountedRef = useRef(true);
  const requestingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const peakLevelRef = useRef(0);
  const meterFrameRef = useRef<number | null>(null);

  function cleanupMedia() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (meterFrameRef.current !== null) {
      cancelAnimationFrame(meterFrameRef.current);
      meterFrameRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (recorderRef.current) {
      recorderRef.current.ondataavailable = null;
      recorderRef.current.onstop = null;
      if (recorderRef.current.state === "recording") {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore stop errors during teardown.
        }
      }
      recorderRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelledRef.current = true;
      cleanupMedia();
    };
  }, []);

  async function startRecording() {
    if (requestingRef.current || state !== "idle") return;
    onError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      onError("Tu navegador no admite grabación de audio. Podés seguir escribiendo normalmente.");
      return;
    }
    const mimeType = pickSupportedMime();
    if (!mimeType) {
      onError("Tu navegador no admite un formato de audio compatible. Podés seguir escribiendo normalmente.");
      return;
    }

    requestingRef.current = true;
    cancelledRef.current = false;
    setState("requesting");

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      requestingRef.current = false;
      if (mountedRef.current) setState("idle");
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        onError("No tenemos permiso para usar el micrófono. Habilitalo en el navegador o seguí escribiendo.");
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        onError("No encontramos ningún micrófono conectado. Podés seguir escribiendo normalmente.");
      } else {
        onError("No pudimos acceder al micrófono. Verificá que estés en HTTPS o localhost y seguí escribiendo.");
      }
      return;
    }

    requestingRef.current = false;
    // If unmounted or cancelled while permission prompt was open, stop all tracks immediately!
    if (!mountedRef.current || cancelledRef.current) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      if (mountedRef.current) setState("idle");
      return;
    }

    streamRef.current = stream;
    chunksRef.current = [];
    peakLevelRef.current = 0;
    setElapsed(0);

    // Track audio peak so pure silence is rejected locally without calling the server.
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        const sample = () => {
          analyser.getByteTimeDomainData(data);
          for (let i = 0; i < data.length; i++) {
            const dev = Math.abs(data[i] - 128);
            if (dev > peakLevelRef.current) peakLevelRef.current = dev;
          }
          meterFrameRef.current = requestAnimationFrame(sample);
        };
        meterFrameRef.current = requestAnimationFrame(sample);
      } else {
        peakLevelRef.current = 10;
      }
    } catch {
      peakLevelRef.current = 10;
    }

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 });
    } catch {
      cleanupMedia();
      if (mountedRef.current) {
        setState("idle");
        onError("No pudimos iniciar la grabación de audio en este navegador. Podés seguir escribiendo.");
      }
      return;
    }
    recorderRef.current = recorder;

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };

    recorder.onstop = async () => {
      if (!mountedRef.current) {
        chunksRef.current = [];
        cleanupMedia();
        return;
      }
      const wasCancelled = cancelledRef.current;
      const hadSound = peakLevelRef.current >= 3;
      const recordedMime = recorder.mimeType || mimeType;
      const blob = new Blob(chunksRef.current, { type: recordedMime });
      chunksRef.current = [];
      cleanupMedia();

      if (wasCancelled) {
        if (mountedRef.current) {
          setState("idle");
          setElapsed(0);
        }
        return;
      }
      if (blob.size === 0 || !hadSound) {
        if (mountedRef.current) {
          setState("idle");
          setElapsed(0);
          onError("No se escuchó voz en la grabación. Probá hablar más cerca del micrófono.");
        }
        return;
      }
      if (blob.size > MAX_AUDIO_BYTES) {
        if (mountedRef.current) {
          setState("idle");
          setElapsed(0);
          onError("El audio superó el tamaño máximo permitido (600 KB). Probá con un mensaje más corto.");
        }
        return;
      }

      if (!mountedRef.current) return;
      setState("transcribing");
      try {
        const formData = new FormData();
        formData.append("audio", blob, "mensaje-audio");
        const res = await transcribeAssistantAudioAction(formData);
        if (!mountedRef.current) return;
        if (res.usage && onUsageUpdate) onUsageUpdate(res.usage);
        if (!res.ok || !res.text) {
          onError(res.error ?? "No pudimos transcribir el audio. Podés escribir tu mensaje.");
        } else {
          onTranscript(res.text);
        }
      } catch {
        if (mountedRef.current) {
          onError("Se perdió la conexión al transcribir el audio. Intentá nuevamente.");
        }
      } finally {
        if (mountedRef.current) {
          setState("idle");
          setElapsed(0);
        }
      }
    };

    try {
      recorder.start(250);
    } catch {
      cleanupMedia();
      if (mountedRef.current) {
        setState("idle");
        onError("No pudimos comenzar a grabar. Probá nuevamente o seguí escribiendo.");
      }
      return;
    }
    setState("recording");

    const startedAt = Date.now();
    timerRef.current = setInterval(() => {
      const secs = Math.floor((Date.now() - startedAt) / 1000);
      setElapsed(secs);
      if (secs >= MAX_AUDIO_SECONDS && recorderRef.current?.state === "recording") {
        recorderRef.current.stop();
      }
    }, 250);
  }

  function handleCancel() {
    cancelledRef.current = true;
    if (recorderRef.current && recorderRef.current.state === "recording") {
      recorderRef.current.stop();
    } else {
      cleanupMedia();
      setState("idle");
      setElapsed(0);
    }
  }

  function handleDone() {
    cancelledRef.current = false;
    if (recorderRef.current && recorderRef.current.state === "recording") {
      recorderRef.current.stop();
    }
  }

  if (state === "requesting") {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-[var(--line)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--muted)]"
      >
        Pidiendo permiso…
      </span>
    );
  }

  if (state === "transcribing") {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-[var(--line)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--muted)]"
      >
        Transcribiendo…
      </span>
    );
  }

  if (state === "recording") {
    return (
      <div className="flex shrink-0 items-center gap-1.5">
        <span
          role="status"
          aria-live="off"
          data-assistant-recording="true"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--negative)]/40 bg-[var(--negative)]/10 px-2.5 text-xs font-semibold tabular-nums text-[var(--negative)]"
        >
          <span data-assistant-rec-dot="true" className="h-2 w-2 rounded-full bg-[var(--negative)]" aria-hidden="true" />
          {formatTimer(elapsed)} / 1:00
        </span>
        <button
          type="button"
          onClick={handleCancel}
          className="button-secondary min-h-11 px-3 py-2 text-xs"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={handleDone}
          className="button-primary min-h-11 px-3.5 py-2 text-xs"
        >
          Listo
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void startRecording()}
      disabled={disabled}
      aria-label="Grabar mensaje de voz"
      title="Grabar mensaje de voz"
      className="button-secondary !h-11 !min-h-11 !w-11 !min-w-11 shrink-0 !p-0"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-5 w-5"
      >
        <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" x2="12" y1="19" y2="22" />
      </svg>
    </button>
  );
}
