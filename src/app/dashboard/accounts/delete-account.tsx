"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import type { AccountActionState } from "@/lib/accounts";
import { deleteAccountAction } from "./actions";

const initialState: AccountActionState = { status: "idle", message: "" };

export function DeleteAccount({ id }: { id: string }) {
  const [state, action] = useActionState(deleteAccountAction, initialState);

  return (
    <details className="group">
      <summary className="cursor-pointer text-xs text-[var(--negative)] hover:text-white">Eliminar cuenta</summary>
      <form action={action} className="mt-3 rounded-md border border-[var(--line)] bg-[var(--canvas)] p-4">
        <input type="hidden" name="id" value={id} />
        <p className="text-xs leading-5 text-[var(--muted)]">Esta acción no se puede deshacer. Si la cuenta tiene movimientos, Supabase impedirá eliminarla.</p>
        <DeleteButton />
        <p role="status" aria-live="polite" className="mt-2 text-xs text-[var(--negative)]">{state.message}</p>
      </form>
    </details>
  );
}

function DeleteButton() {
  const { pending } = useFormStatus();
  return <button className="mt-3 rounded-md border border-[var(--negative)]/40 px-3 py-2 text-xs text-[var(--negative)] transition hover:bg-[var(--negative)]/10 disabled:opacity-60" type="submit" disabled={pending}>{pending ? "Eliminando…" : "Confirmar eliminación"}</button>;
}
