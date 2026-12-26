"use client";

import { DialogSuccess } from "@/components/dialog-success";
import { Surface } from "@/components/surface";
import { useEffect, useActionState, useRef, useState } from "react";
import Link from "next/link";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import { disconnectPushDevice } from "@/features/pwa/push-device";
import { resetFinanceAction, type ResetResult } from "./reset-actions";

const choices = {
  movements: {
    title: "Borrar mis movimientos",
    shortDesc: "Elimina ingresos, gastos y transferencias. Tus cuentas conservan su saldo inicial.",
    detail: "Borra ingresos, gastos, transferencias y registros de importación. Tus cuentas conservan su saldo inicial. Esta acción es irreversible.",
    backupNotice: "Antes de borrar, te recomendamos descargar una copia de tus movimientos.",
    backupLabel: "Descargar solo movimientos (Excel)",
    backupHref: "/dashboard/settings/data/export?solo=movimientos",
    confirmLabel: "Sí, borrar mis movimientos",
    requireText: false,
  },
  reset: {
    title: "Empezar de cero",
    shortDesc: "Borra todos tus datos financieros pero conserva tu usuario para arrancar limpio.",
    detail: "Borra tus movimientos, gastos fijos, objetivos, cuentas, categorías y métodos personalizados. Conservás tu usuario. Esta acción es irreversible.",
    backupNotice: "Antes de empezar de cero, guardá un respaldo de tus cuentas, tarjetas, categorías y movimientos.",
    backupLabel: "Descargar respaldo financiero (Excel)",
    backupHref: "/dashboard/settings/data/export",
    confirmLabel: "Sí, empezar de cero",
    requireText: false,
  },
  delete_account: {
    title: "Eliminar mi cuenta",
    shortDesc: "Elimina de forma permanente tus datos en Obsidian Finances y tu usuario de Clerk.",
    detail: "Borra tus datos financieros, perfil, alertas, suscripciones push, registros del asistente y constancias legales en Obsidian Finances, y elimina tu usuario de Clerk de forma permanente. Para confirmar, necesitás haber iniciado sesión en los últimos 10 minutos.",
    backupNotice: "Guardá tu respaldo financiero antes de eliminar la cuenta (cuentas, tarjetas, categorías y movimientos). Para solicitar acceso integral a todos tus datos (Ley 25.326), consultá Legal y privacidad.",
    backupLabel: "Descargar respaldo financiero (Excel)",
    backupHref: "/dashboard/settings/data/export",
    confirmLabel: "Eliminar mi cuenta",
    requireText: true,
  },
} as const;

type Mode = keyof typeof choices;
const initial: ResetResult = { status: "idle", message: "" };

function Confirmation({ mode, cancel }: { mode: Mode; cancel: () => void }) {
  const [result, action, pending] = useActionState(resetFinanceAction, initial);
  const [phrase, setPhrase] = useState("");
  const choice = choices[mode];

  useEffect(() => {
    if (!result.deleted) return;
    let active = true;
    void disconnectPushDevice(false)
      .catch(() => {})
      .finally(() => {
        if (active) window.location.replace("/");
      });
    return () => {
      active = false;
    };
  }, [result.deleted]);

  if (result.deleted) {
    return (
      <p role="status" className="text-sm">
        {result.message}{" "}
        <Link href="/" prefetch={false} className="underline">Volver al inicio</Link>
      </p>
    );
  }

  const canSubmit = choice.requireText ? phrase === "CONFIRMAR" : true;

  return (
    <form action={action} className="space-y-4">
      <DialogSuccess state={result} />
      <p className="text-sm leading-6 text-[var(--muted)]">{choice.detail}</p>

      <div className="space-y-2 rounded-lg border border-[var(--line)] bg-[var(--canvas)] p-3.5 text-sm">
        <p className="text-[var(--ink)]">{choice.backupNotice}</p>
        <a href={choice.backupHref} className="button-secondary inline-flex">
          {choice.backupLabel}
        </a>
      </div>

      <input type="hidden" name="mode" value={mode} />
      {choice.requireText ? (
        <label className="block text-sm">
          Escribí <strong className="text-white">CONFIRMAR</strong> para eliminar tu cuenta
          <input
            name="confirmation"
            autoComplete="off"
            placeholder="CONFIRMAR"
            value={phrase}
            onChange={e => setPhrase(e.target.value)}
            disabled={pending}
            className="mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] p-3 text-sm text-white"
          />
        </label>
      ) : (
        <input type="hidden" name="confirmed" value="yes" />
      )}

      <div className="flex flex-wrap gap-3 pt-1">
        <button
          type="submit"
          className="rounded-md border border-[var(--negative)]/50 bg-[var(--negative)]/15 px-4 py-2.5 text-sm font-medium text-[var(--negative)] transition hover:bg-[var(--negative)]/25 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={pending || !canSubmit || result.status === "success"}
        >
          {pending ? "Procesando…" : choice.confirmLabel}
        </button>
        <button type="button" className="button-secondary" disabled={pending} onClick={cancel}>
          Cancelar
        </button>
      </div>
      {result.message && (
        <p role={result.status === "error" ? "alert" : "status"} className={`text-sm ${result.status === "error" ? "text-[var(--negative)]" : "text-[var(--positive)]"}`}>
          {result.message}
        </p>
      )}
    </form>
  );
}

export function DataReset() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<Mode | null>(null);

  return (
    <section aria-labelledby="reset-data-title" className="mt-8 border-t border-[var(--line)] pt-6">
      <div>
        <h2 id="reset-data-title" className="text-lg font-medium text-[var(--ink)]">
          Borrar datos y cuenta
        </h2>
        <p className="mt-2 text-sm text-[var(--muted)]">
          Acciones irreversibles sobre tu historial y tu cuenta. Te recomendamos descargar tus datos antes de continuar.
        </p>
      </div>

      <Surface className="mt-5 border-[var(--negative)]/30">
        <ul role="list" className="divide-y divide-[var(--line)]">
          {(Object.keys(choices) as Mode[]).map(key => {
            const item = choices[key];
            return (
              <li key={key} className="flex flex-wrap items-center justify-between gap-4 p-5 sm:px-6">
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-medium text-[var(--ink)]">{item.title}</h3>
                  <p className="mt-1 text-sm text-[var(--muted)]">{item.shortDesc}</p>
                </div>
                <button
                  type="button"
                  className="shrink-0 rounded-md border border-[var(--negative)]/40 px-4 py-2.5 text-sm font-medium text-[var(--negative)] transition hover:bg-[var(--negative)]/10"
                  onClick={() => {
                    setMode(key);
                    dialog.current?.showModal();
                  }}
                >
                  {item.title}
                </button>
              </li>
            );
          })}
        </ul>
      </Surface>

      <dialog
        ref={dialog}
        aria-labelledby="reset-confirm-title"
        onClose={() => setMode(null)}
        onClick={closeDialogOnBackdropClick}
        className="fixed inset-0 m-auto max-h-[90dvh] w-[min(94vw,34rem)] overflow-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-5 text-[var(--ink)] shadow-2xl backdrop:bg-black/70 sm:p-7"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id="reset-confirm-title" className="text-xl font-medium text-white">
            {mode ? choices[mode].title : "Confirmar"}
          </h2>
          <button
            type="button"
            aria-label="Cerrar ventana"
            onClick={() => dialog.current?.close()}
            className="rounded-md px-2 py-1 text-xl text-[var(--muted)] hover:bg-white/[0.05] hover:text-white"
          >
            ×
          </button>
        </div>
        {mode && <Confirmation key={mode} mode={mode} cancel={() => dialog.current?.close()} />}
      </dialog>
    </section>
  );
}
