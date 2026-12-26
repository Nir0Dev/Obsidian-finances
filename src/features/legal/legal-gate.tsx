"use client";

import { useClerk } from "@clerk/nextjs";
import Link from "next/link";
import { useActionState, useState } from "react";
import { Surface } from "@/components/surface";
import { disconnectPushDevice } from "@/features/pwa/push-device";
import { formatLegalTimestamp } from "./acceptance";
import { recordLegalAcceptanceAction, type LegalActionResult } from "./actions";
import {
  LEGAL_BUNDLE_VERSION,
  LEGAL_CHECKBOX_LABELS,
  LEGAL_EFFECTIVE_DATE_LABEL,
} from "./config";

const initialResult: LegalActionResult = { status: "idle", message: "" };

export function LegalAcceptanceGate({
  mode,
  isExistingAccount,
  previousVersion,
  previousAcceptedAt,
  privacyEmailDisplay,
}: {
  mode: "needs_initial" | "needs_reconsent";
  isExistingAccount: boolean;
  previousVersion: string | null;
  previousAcceptedAt: string | null;
  privacyEmailDisplay: string;
}) {
  const { signOut } = useClerk();
  const [result, action, pending] = useActionState(recordLegalAcceptanceAction, initialResult);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const isReconsent = mode === "needs_reconsent";
  const source = isReconsent ? "reconsent_gate" : isExistingAccount ? "onboarding_gate" : "sign_up";
  const previousDateLabel = formatLegalTimestamp(previousAcceptedAt);

  const heading = isReconsent
    ? "Actualizamos nuestros documentos legales"
    : isExistingAccount
      ? "Publicamos nuestros Términos y Política de privacidad"
      : "Confirmá los Términos y la Política de privacidad";

  const intro = isReconsent
    ? `Realizamos cambios sustanciales en los documentos legales (nueva versión ${LEGAL_BUNDLE_VERSION}, vigente desde el ${LEGAL_EFFECTIVE_DATE_LABEL}). Revisalos y confirmá tu aceptación para seguir usando tu espacio personal.`
    : isExistingAccount
      ? `Para usuarios existentes: incorporamos la documentación legal vigente (${LEGAL_BUNDLE_VERSION}, desde el ${LEGAL_EFFECTIVE_DATE_LABEL}). Revisá los Términos y condiciones y la Política de privacidad y confirmá las casillas obligatorias para continuar.`
      : `Para completar tu ingreso a Obsidian Finances, confirmá que tenés 18 años o más y aceptá los Términos y condiciones y la Política de privacidad vigentes (${LEGAL_BUNDLE_VERSION}). No pedimos DNI ni fecha de nacimiento.`;

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await disconnectPushDevice(true).catch(() => {});
      await signOut({ redirectUrl: "/legal" });
    } catch {
      setSigningOut(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl py-4 sm:py-8">
      <Surface className="p-6 sm:p-8">
        <p className="eyebrow uppercase">
          Documentación legal · Versión {LEGAL_BUNDLE_VERSION}
        </p>
        <h1 className="mt-2 text-2xl text-[var(--ink)]">{heading}</h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--muted)]">{intro}</p>

        {isReconsent && previousVersion && (
          <p className="mt-3 rounded-lg border border-[var(--line)] bg-[var(--canvas)] px-4 py-3 text-xs text-[var(--muted)]">
            Tu última aceptación registrada corresponde a la versión{" "}
            <strong className="font-mono text-[var(--ink)]">{previousVersion}</strong>
            {previousDateLabel ? ` (${previousDateLabel})` : ""}.
          </p>
        )}

        <form action={action} className="mt-6 space-y-4">
          <input type="hidden" name="version" value={LEGAL_BUNDLE_VERSION} />
          <input type="hidden" name="source" value={source} />

          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-[var(--line)] bg-[var(--canvas)] p-4 text-sm leading-relaxed text-[var(--ink)]">
            <input
              type="checkbox"
              name="age_18_plus"
              checked={ageConfirmed}
              onChange={(event) => setAgeConfirmed(event.target.checked)}
              disabled={pending}
              className="mt-1 size-4 shrink-0 accent-[var(--action)]"
            />
            <span>{LEGAL_CHECKBOX_LABELS.age18}</span>
          </label>

          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-[var(--line)] bg-[var(--canvas)] p-4 text-sm leading-relaxed text-[var(--ink)]">
            <input
              type="checkbox"
              name="terms_and_privacy"
              checked={termsAccepted}
              onChange={(event) => setTermsAccepted(event.target.checked)}
              disabled={pending}
              className="mt-1 size-4 shrink-0 accent-[var(--action)]"
            />
            <span>
              {LEGAL_CHECKBOX_LABELS.termsAndPrivacyPrefix}
              <Link href="/legal/terminos" className="text-[var(--action)] underline">
                {LEGAL_CHECKBOX_LABELS.termsLinkText}
              </Link>
              {LEGAL_CHECKBOX_LABELS.termsAndPrivacyMiddle}
              <Link href="/legal/privacidad" className="text-[var(--action)] underline">
                {LEGAL_CHECKBOX_LABELS.privacyLinkText}
              </Link>
            </span>
          </label>

          <p className="text-xs leading-relaxed text-[var(--subtle)]">
            Esta confirmación no activa notificaciones push ni funciones de inteligencia artificial.
            Esos permisos opcionales siempre se gestionan por separado.
          </p>

          {result.message && (
            <p
              role={result.status === "error" ? "alert" : "status"}
              className={`text-sm ${
                result.status === "error" ? "text-[var(--negative)]" : "text-[var(--positive)]"
              }`}
            >
              {result.message}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={pending || !ageConfirmed || !termsAccepted}
              className="button-primary"
            >
              {pending ? "Registrando aceptación…" : "Confirmar y continuar"}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={pending || signingOut}
              className="button-secondary"
            >
              {signingOut ? "Cerrando sesión…" : "Cerrar sesión"}
            </button>
          </div>
        </form>

        <div className="mt-6 border-t border-[var(--line)] pt-5 text-xs leading-relaxed text-[var(--muted)]">
          <p className="font-medium text-[var(--ink)]">
            ¿Preferís no aceptar o querés ejercer tus derechos sobre tus datos?
          </p>
          <p className="mt-1">
            Todos los documentos y canales de derechos siguen disponibles sin necesidad de aceptar.
            Podés consultar el{" "}
            <Link href="/legal" className="text-[var(--action)] underline">
              Centro legal y de privacidad
            </Link>
            , leer la{" "}
            <Link href="/legal/cookies" className="text-[var(--action)] underline">
              Política de cookies
            </Link>{" "}
            o solicitar el acceso integral o la supresión de tu cuenta escribiendo a{" "}
            <strong className="text-[var(--ink)]">{privacyEmailDisplay}</strong> (
            <Link href="/legal/privacidad#derechos" className="text-[var(--action)] underline">
              ver procedimiento y plazos de la Ley 25.326
            </Link>
            ).
          </p>
        </div>
      </Surface>
    </div>
  );
}
