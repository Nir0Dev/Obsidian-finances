"use client";

import { DialogSuccess } from "@/components/dialog-success";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import type { AccountActionState } from "@/features/accounts/accounts";
import { deleteAccountAction } from "./actions";

const initialState: AccountActionState = {
  status: "idle",
  message: "",
};

export function DeleteAccount({ id }: { id: string }) {
  const [state, action] = useActionState(
    deleteAccountAction,
    initialState,
  );

  return (
    <form
      action={action}
      className="space-y-4 rounded-md border border-[var(--negative)]/40 bg-[var(--canvas)] p-4"
    ><DialogSuccess state={state} />
      <input type="hidden" name="id" value={id} />

      <p className="text-sm leading-6 text-[var(--muted)]">
        La cuenta se eliminará de forma permanente. Sus movimientos se conservarán con el método de pago vacío para que puedas reasignarlos. Las transferencias conservarán la otra cuenta.
      </p>

      <DeleteButton />

      <p
        role="status"
        aria-live="polite"
        className="text-xs text-[var(--negative)]"
      >
        {state.message}
      </p>
    </form>
  );
}

function DeleteButton() {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-md border border-[var(--negative)]/40 px-3 py-2 text-sm text-[var(--negative)] hover:bg-[var(--negative)]/10 disabled:opacity-60"
    >
      {pending ? "Eliminando…" : "Confirmar eliminación"}
    </button>
  );
}
