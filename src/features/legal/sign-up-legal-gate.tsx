"use client";

import Link from "next/link";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Surface } from "@/components/surface";
import {
  LEGAL_BUNDLE_VERSION,
  LEGAL_CHECKBOX_LABELS,
  LEGAL_EFFECTIVE_DATE_LABEL,
} from "./config";

const SIGNUP_INTENT_KEY = "obsidian-legal-signup-intent";
const SIGNUP_INTENT_EVENT = "obsidian-legal-intent-change";

function isClerkSubFlowPath(pathname: string): boolean {
  // Never block Clerk OAuth / email verification / continuation sub-routes under /sign-up/*.
  return pathname !== "/sign-up" && pathname.startsWith("/sign-up/");
}

function readGateState(): "subflow" | "saved" | "locked" {
  try {
    if (isClerkSubFlowPath(window.location.pathname)) return "subflow";
    if (sessionStorage.getItem(SIGNUP_INTENT_KEY) === LEGAL_BUNDLE_VERSION) return "saved";
  } catch {
    // sessionStorage may be unavailable; keep the unchecked gate active.
  }
  return "locked";
}

function subscribeGateState(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener("popstate", notify);
  window.addEventListener(SIGNUP_INTENT_EVENT, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener("popstate", notify);
    window.removeEventListener(SIGNUP_INTENT_EVENT, notify);
  };
}

export function SignUpLegalGate({ children }: { children: ReactNode }) {
  const gateState = useSyncExternalStore(subscribeGateState, readGateState, () => "locked");
  const inSubFlow = gateState === "subflow";
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [manualUnlock, setManualUnlock] = useState(false);
  const [error, setError] = useState("");

  const unlocked = gateState !== "locked" || manualUnlock;

  function handleContinue(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ageConfirmed || !termsAccepted) {
      setError(
        "Marcá ambas casillas obligatorias antes de continuar con el registro.",
      );
      return;
    }
    setError("");
    try {
      sessionStorage.setItem(SIGNUP_INTENT_KEY, LEGAL_BUNDLE_VERSION);
      window.dispatchEvent(new Event(SIGNUP_INTENT_EVENT));
    } catch {
      // Ignore browser storage errors; the server records authoritative acceptance after auth.
    }
    setManualUnlock(true);
  }

  if (unlocked) {
    return (
      <div className="flex w-full flex-col items-center gap-4">
        {children}
        {!inSubFlow && (
          <p className="text-center text-xs leading-relaxed text-[var(--subtle)]">
            Versión legal {LEGAL_BUNDLE_VERSION} ({LEGAL_EFFECTIVE_DATE_LABEL}). Podés revisar los{" "}
            <Link href="/legal/terminos" className="text-[var(--action)] underline">
              Términos y condiciones
            </Link>{" "}
            y la{" "}
            <Link href="/legal/privacidad" className="text-[var(--action)] underline">
              Política de privacidad
            </Link>{" "}
            en cualquier momento.{" "}
            <button
              type="button"
              onClick={() => {
                try {
                  sessionStorage.removeItem(SIGNUP_INTENT_KEY);
                  window.dispatchEvent(new Event(SIGNUP_INTENT_EVENT));
                } catch {}
                setAgeConfirmed(false);
                setTermsAccepted(false);
                setManualUnlock(false);
              }}
              className="text-[var(--muted)] underline hover:text-[var(--ink)]"
            >
              Volver a las casillas
            </button>
          </p>
        )}
      </div>
    );
  }

  return (
    <Surface className="w-full p-5 sm:p-6">
      <div className="border-b border-[var(--line)] pb-4">
        <p className="eyebrow uppercase">Antes de crear tu cuenta</p>
        <h1 className="mt-1.5 text-xl text-[var(--ink)]">Confirmación legal y mayoría de edad</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
          Obsidian Finances es un servicio gratuito de finanzas personales para mayores de 18 años.
          No pedimos DNI ni fecha de nacimiento. Revisá la documentación antes de ingresar tus datos
          de registro.
        </p>
      </div>

      <form onSubmit={handleContinue} noValidate className="mt-4 space-y-4">
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-[var(--line)] bg-[var(--canvas)] p-3.5 text-sm leading-relaxed text-[var(--ink)]">
          <input
            type="checkbox"
            name="age_18_plus"
            checked={ageConfirmed}
            onChange={(event) => {
              setAgeConfirmed(event.target.checked);
              if (error) setError("");
            }}
            className="mt-1 size-4 shrink-0 accent-[var(--action)]"
          />
          <span>{LEGAL_CHECKBOX_LABELS.age18}</span>
        </label>

        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-[var(--line)] bg-[var(--canvas)] p-3.5 text-sm leading-relaxed text-[var(--ink)]">
          <input
            type="checkbox"
            name="terms_and_privacy"
            checked={termsAccepted}
            onChange={(event) => {
              setTermsAccepted(event.target.checked);
              if (error) setError("");
            }}
            className="mt-1 size-4 shrink-0 accent-[var(--action)]"
          />
          <span>
            {LEGAL_CHECKBOX_LABELS.termsAndPrivacyPrefix}
            <Link
              href="/legal/terminos"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--action)] underline"
            >
              {LEGAL_CHECKBOX_LABELS.termsLinkText}
            </Link>
            {LEGAL_CHECKBOX_LABELS.termsAndPrivacyMiddle}
            <Link
              href="/legal/privacidad"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--action)] underline"
            >
              {LEGAL_CHECKBOX_LABELS.privacyLinkText}
            </Link>
          </span>
        </label>

        <p className="text-xs leading-relaxed text-[var(--subtle)]">
          Las funciones opcionales (notificaciones push y asistente con IA en piloto cerrado) nunca
          se activan con este paso: se gestionan por separado dentro de la aplicación.
        </p>

        {error && (
          <p role="alert" className="text-sm text-[var(--negative)]">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={!ageConfirmed || !termsAccepted}
          className="button-primary w-full"
        >
          Continuar al registro
        </button>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3 text-xs text-[var(--muted)]">
          <Link href="/sign-in" className="hover:text-[var(--ink)] underline">
            ¿Ya tenés cuenta? Ingresar
          </Link>
          <Link href="/legal" className="hover:text-[var(--ink)] underline">
            Centro legal y derechos
          </Link>
        </div>
      </form>
    </Surface>
  );
}
