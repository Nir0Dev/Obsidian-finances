"use client";

import { useEffect, useRef, type FormEvent } from "react";
import { DialogSuccess } from "./dialog-success";

export const positiveAmountPattern = String.raw`\s*(?:[1-9][0-9]{0,17}(?:[.,][0-9]{1,2})?|0[.,](?:0[1-9]|[1-9][0-9]?))\s*`;
export const positiveAmountHelp = "Ingresá un importe mayor que cero, con hasta 18 enteros y dos decimales, sin separadores de miles.";

export function markInvalidControl(event: FormEvent<HTMLFormElement>) {
  const control = event.target;
  if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
    control.setAttribute("aria-invalid", "true");
  }
}

export function clearValidControl(event: FormEvent<HTMLFormElement>) {
  const control = event.target;
  if ((control instanceof HTMLInputElement || control instanceof HTMLSelectElement) && control.validity.valid) {
    control.removeAttribute("aria-invalid");
  }
}

export function FormFeedback({ id, state, closeOnSuccess = true }: {
  id: string;
  closeOnSuccess?: boolean;
  state: { status: "idle" | "success" | "error"; message: string };
}) {
  const summary = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.status === "error") summary.current?.focus();
  }, [state]);

  return <>{closeOnSuccess && <DialogSuccess state={state} />}<p id={id} ref={summary} tabIndex={-1} role="status" className={`text-sm ${state.status === "error" ? "text-[var(--negative)]" : "text-[var(--positive)]"}`}>{state.message}</p></>;
}
