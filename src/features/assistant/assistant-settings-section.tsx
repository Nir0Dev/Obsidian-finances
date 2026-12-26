"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Surface } from "@/components/surface";
import { revokeAssistantConsentAction } from "./actions";
import { AssistantConsentList } from "./assistant-consent-copy";
import { ASSISTANT_CONSENT_REVOKED_EVENT } from "./assistant-launcher";
import { AssistantMemories } from "./assistant-memories";
import type { AssistantMemorySummary } from "./memories";
import type { AssistantUsageSummary } from "./server";

type AssistantSettingsSectionProps = {
  hasCurrentConsent: boolean;
  consentedAt: string | null;
  consentVersion: string | null;
  usage: AssistantUsageSummary;
  initialMemories: AssistantMemorySummary;
};

const CONSENT_DATE_FORMAT = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatConsentDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (!Number.isFinite(date.valueOf())) return null;
  return CONSENT_DATE_FORMAT.format(date);
}

export function AssistantSettingsSection({
  hasCurrentConsent,
  consentedAt,
  consentVersion,
  usage,
  initialMemories,
}: AssistantSettingsSectionProps) {
  const router = useRouter();
  const [memories, setMemories] = useState<AssistantMemorySummary>(initialMemories);
  const [consented, setConsented] = useState(hasCurrentConsent);
  const [acceptedAt, setAcceptedAt] = useState(consentedAt);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const usagePct = Math.min(100, usage.budgetUsd > 0 ? (usage.costUsd / usage.budgetUsd) * 100 : 0);
  const formattedDate = formatConsentDate(acceptedAt);

  function handleRevokeConsent() {
    setError(null);
    setFeedback(null);
    startTransition(async () => {
      try {
        const res = await revokeAssistantConsentAction();
        if (!res.ok) {
          setError(res.error ?? "No pudimos retirar tu consentimiento.");
          return;
        }
        setConsented(false);
        setAcceptedAt(null);
        setConfirmRevoke(false);
        setMemories({ categoryRules: [], defaultAccounts: [], concepts: [] });
        setFeedback("Retiraste tu consentimiento y borramos tus mensajes, recuerdos y vectores del asistente.");
        window.dispatchEvent(new CustomEvent(ASSISTANT_CONSENT_REVOKED_EVENT));
        router.refresh();
      } catch {
        setError("Se perdió la conexión al retirar tu consentimiento. Intentá nuevamente.");
      }
    });
  }

  return (
    <section
      id="asistente"
      aria-labelledby="settings-assistant-title"
      className="mt-8 scroll-mt-24 border-t border-[var(--line)] pt-6"
    >
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="settings-assistant-title" className="text-lg font-medium text-[var(--ink)]">
            Asistente
          </h2>
          <p className="mt-2 text-sm text-[var(--muted)]">
            Administrá tus recuerdos, el consumo mensual y la privacidad del asistente financiero.
          </p>
        </div>
        <Link href="/dashboard/assistant" className="button-secondary">
          Ir al asistente
        </Link>
      </div>

      <div className="grid gap-5">
        <AssistantMemories memories={memories} onChange={setMemories} defaultOpen />

        <Surface className="p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-base font-medium text-[var(--ink)]">Consumo del mes</h3>
            <span className="text-sm font-semibold tabular-nums text-[var(--ink)]">
              USD {usage.costUsd.toFixed(4)} / USD {usage.budgetUsd.toFixed(2)}
            </span>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--raised)]">
            <div
              className={`h-full rounded-full transition-[width] duration-300 ${
                usage.exhausted ? "bg-[var(--negative)]" : "bg-[var(--action)]"
              }`}
              style={{ width: `${usagePct}%` }}
            />
          </div>
          <p className="mt-2.5 text-xs text-[var(--muted)]">
            Período {usage.month} · {usage.requestsCount}{" "}
            {usage.requestsCount === 1 ? "consulta" : "consultas"} · El cupo se renueva el{" "}
            <strong className="text-[var(--ink)]">{usage.resetDateLabel}</strong>.
          </p>
        </Surface>

        <Surface className="p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-base font-medium text-[var(--ink)]">Privacidad</h3>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                consented
                  ? "bg-[var(--positive)]/15 text-[var(--positive)]"
                  : "bg-[var(--raised)] text-[var(--muted)]"
              }`}
            >
              {consented ? "Consentimiento activo" : "Sin consentimiento activo"}
            </span>
          </div>

          <p className="mt-2 text-xs text-[var(--muted)]" suppressHydrationWarning>
            {consented && formattedDate
              ? `Aceptado el ${formattedDate} (versión ${consentVersion ?? "vigente"}).`
              : acceptedAt && formattedDate
                ? `Último consentimiento: ${formattedDate} (versión anterior ${consentVersion ?? "desconocida"}). Aceptá la versión actual desde el chat para volver a usarlo.`
                : "Todavía no activaste el asistente. Podés hacerlo cuando quieras desde el chat."}
          </p>

          <div className="mt-4">
            <AssistantConsentList />
          </div>

          {feedback && (
            <p role="status" className="mt-4 text-sm text-[var(--positive)]">
              {feedback}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-4 text-sm text-[var(--negative)]">
              {error}
            </p>
          )}

          {(consented || acceptedAt) && (
            <div className="mt-5 border-t border-[var(--line)] pt-4">
              {confirmRevoke ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-sm text-[var(--ink)]">
                    ¿Retirar tu consentimiento? Se borrarán tus mensajes, recuerdos y vectores del asistente sin tocar
                    tus movimientos.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleRevokeConsent}
                      disabled={isPending}
                      className="inline-flex min-h-11 items-center justify-center rounded-full border border-[var(--negative)]/60 bg-[var(--negative)]/15 px-5 text-sm font-semibold text-[var(--negative)] hover:bg-[var(--negative)]/25 disabled:opacity-50"
                    >
                      {isPending ? "Retirando…" : "Sí, retirar consentimiento"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRevoke(false)}
                      disabled={isPending}
                      className="button-secondary min-h-11"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmRevoke(true)}
                  disabled={isPending}
                  className="inline-flex min-h-11 items-center justify-center rounded-full border border-[var(--negative)]/40 px-5 text-sm font-semibold text-[var(--negative)] transition-colors hover:bg-[var(--negative)]/10 disabled:opacity-50"
                >
                  Retirar consentimiento
                </button>
              )}
            </div>
          )}
        </Surface>
      </div>
    </section>
  );
}
