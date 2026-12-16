"use client";

import { DialogSuccess } from "@/components/dialog-success";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import type { AccountActionState } from "@/features/accounts/accounts";
import { clearAccountMovementsAction } from "./actions";

const initialState: AccountActionState = {
  status: "idle",
  message: "",
};

export function ClearAccount({
  id,
  name,
  openingBalance,
  movementCount,
}: {
  id: string;
  name: string;
  openingBalance: string;
  movementCount: number;
}) {
  const [step, setStep] = useState<"review" | "confirm">("review");
  const [confirmation, setConfirmation] = useState("");
  const [state, action] = useActionState(
    clearAccountMovementsAction,
    initialState,
  );

  if (step === "review") {
    return (
      <div className="space-y-4 text-sm">
        <h3 className="font-medium text-white">Antes de vaciar {name}</h3>
        <p className="text-[var(--muted)]">
          Se borrarán {movementCount} movimientos vinculados a esta cuenta,
          incluidas las transferencias entrantes y salientes. Las otras cuentas
          conservarán sus movimientos propios, pero sus saldos pueden cambiar
          al desaparecer una transferencia compartida.
        </p>
        <p className="text-[var(--muted)]">
          La cuenta conservará su nombre, tipo, moneda y saldo inicial
          ({openingBalance}). Obsidian todavía no ofrece restaurar estos
          movimientos desde una copia.
        </p>
        <button
          type="button"
          onClick={() => setStep("confirm")}
          className="button-primary"
        >
          Entiendo, continuar
        </button>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4 text-sm"><DialogSuccess state={state} />
      <input type="hidden" name="id" value={id} />

      <h3 className="font-medium text-white">¿Vaciar {name}?</h3>
      <p className="text-[var(--muted)]">
        Esta eliminación no se puede deshacer desde la aplicación.
        Escribí VACIAR para confirmar.
      </p>

      <label className="block text-xs text-[var(--muted)]">
        Confirmación
        <input
          name="confirmation"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          autoComplete="off"
          className="mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white"
        />
      </label>

      <div className="flex flex-wrap gap-3">
        <ConfirmButton enabled={confirmation === "VACIAR"} />
        <button
          type="button"
          onClick={() => {
            setConfirmation("");
            setStep("review");
          }}
          className="text-xs text-[var(--muted)] hover:text-white"
        >
          Volver
        </button>
      </div>

      <p
        role="status"
        aria-live="polite"
        className={`text-xs ${
          state.status === "success"
            ? "text-[var(--positive)]"
            : "text-[var(--negative)]"
        }`}
      >
        {state.message}
      </p>
    </form>
  );
}

function ConfirmButton({ enabled }: { enabled: boolean }) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending || !enabled}
      className="button-primary disabled:opacity-50"
    >
      {pending ? "Vaciando…" : "Vaciar movimientos"}
    </button>
  );
}