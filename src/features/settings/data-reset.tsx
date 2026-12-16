"use client";

import { DialogSuccess } from "@/components/dialog-success";

import { useEffect, useActionState, useRef, useState } from "react";
import Link from "next/link";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import { resetFinanceAction, type ResetResult } from "./reset-actions";

const choices = {
  movements: { title: "Borrar mis movimientos", phrase: "BORRAR MOVIMIENTOS", detail: "Borra ingresos, gastos, transferencias y registros de importación. Tus cuentas conservan su saldo inicial. Esta acción es irreversible." },
  reset: { title: "Empezar de cero", phrase: "EMPEZAR DE CERO", detail: "Borra tus movimientos, gastos fijos, objetivos, cuentas, categorías y preferencias de métodos. Conservás tu usuario. Al volver a Ajustes se generarán las categorías predeterminadas. Esta acción es irreversible." },
  delete_account: { title: "Eliminar mi cuenta", phrase: "ELIMINAR MI CUENTA", detail: "Borra tus datos financieros y elimina tu usuario de Clerk. Perderás el acceso y tus datos de forma permanente. Para confirmar, necesitás haber iniciado sesión en los últimos 10 minutos." },
};
type Mode = keyof typeof choices;
const initial: ResetResult = { status: "idle", message: "" };

function Confirmation({ mode, cancel }: { mode: Mode; cancel: () => void }) {
  const [result, action, pending] = useActionState(resetFinanceAction, initial);
  const [phrase, setPhrase] = useState("");
  const choice = choices[mode];
  useEffect(() => {
    if (result.deleted) window.location.replace("/");
  }, [result.deleted]);
  if (result.deleted) return <p role="status">{result.message} <Link href="/" prefetch={false} className="underline">Volver al inicio</Link></p>;
  return <form action={action} className="space-y-4"><DialogSuccess state={result} />
    <p>{choice.detail}</p>
    <p>Exportá tu extracto antes de continuar si querés conservar los movimientos.</p>
    <input type="hidden" name="mode" value={mode} />
    <label className="block">Escribí {choice.phrase}
      <input name="confirmation" autoComplete="off" value={phrase} onChange={e => setPhrase(e.target.value)} disabled={pending}
        className="mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] p-3" />
    </label>
    <div className="flex flex-wrap gap-3">
      <button className="button-secondary text-[var(--negative)]" disabled={pending || phrase !== choice.phrase || result.status === "success"}>{pending ? "Procesando…" : choice.title}</button>
      <button type="button" className="button-secondary" disabled={pending} onClick={cancel}>Cerrar</button>
    </div>
    {result.message && <p role={result.status === "error" ? "alert" : "status"}>{result.message}</p>}
  </form>;
}

export function DataReset() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  return <section aria-labelledby="reset-data-title" className="mt-6 border-t border-[var(--line)] pt-6">
    <h3 id="reset-data-title" className="font-medium">Borrar datos y cuenta</h3>
    <div className="mt-3 flex flex-wrap gap-3">{(Object.keys(choices) as Mode[]).map(key =>
      <button key={key} className="button-secondary text-[var(--negative)]" onClick={() => { setMode(key); dialog.current?.showModal(); }}>{choices[key].title}</button>)}</div>
    <dialog ref={dialog} aria-labelledby="reset-confirm-title" onClose={() => setMode(null)} onClick={closeDialogOnBackdropClick}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[min(94vw,32rem)] overflow-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-6 text-[var(--ink)] backdrop:bg-black/70">
      <h2 id="reset-confirm-title" className="mb-4 text-xl">{mode ? choices[mode].title : "Confirmar"}</h2>
      {mode && <Confirmation key={mode} mode={mode} cancel={() => dialog.current?.close()} />}
    </dialog>
  </section>;
}
