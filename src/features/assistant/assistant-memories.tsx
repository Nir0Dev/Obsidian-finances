"use client";

import { useState, useTransition } from "react";
import { Surface } from "@/components/surface";
import {
  forgetAllAssistantMemoriesAction,
  forgetAssistantConceptAction,
  forgetAssistantMemoryAction,
} from "./actions";
import type { AssistantMemorySummary } from "./memories";

type AssistantMemoriesProps = {
  memories: AssistantMemorySummary;
  onChange: (next: AssistantMemorySummary) => void;
  defaultOpen?: boolean;
};

export function AssistantMemories({ memories, onChange, defaultOpen = false }: AssistantMemoriesProps) {
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const totalCount =
    memories.categoryRules.length + memories.defaultAccounts.length + memories.concepts.length;

  function runMemoryAction(
    action: () => Promise<{ ok: boolean; error?: string; memories?: AssistantMemorySummary }>,
  ) {
    setError(null);
    startTransition(async () => {
      try {
        const res = await action();
        if (!res.ok) {
          setError(res.error ?? "No pudimos actualizar tus recuerdos.");
          return;
        }
        if (res.memories) onChange(res.memories);
        setConfirmClearAll(false);
      } catch {
        setError("Se perdió la conexión al actualizar tus recuerdos. Intentá nuevamente.");
      }
    });
  }

  return (
    <Surface className="p-5 sm:p-6">
      <details className="group" open={defaultOpen}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-base font-medium text-[var(--ink)]">
          <span>
            Lo que recuerdo
            {totalCount > 0 && (
              <span className="ml-2 rounded-full bg-[var(--line)] px-2 py-0.5 text-xs font-normal text-[var(--muted)]">
                {totalCount}
              </span>
            )}
          </span>
          <span className="text-xs font-normal text-[var(--muted)] group-open:hidden">Ver</span>
          <span className="hidden text-xs font-normal text-[var(--muted)] group-open:inline">Ocultar</span>
        </summary>

        <div className="mt-4 space-y-4 border-t border-[var(--line)] pt-4 text-sm">
          {totalCount === 0 ? (
            <p className="text-xs text-[var(--muted)]">
              Todavía no guardé preferencias. Cuando corrijas una categoría, definas una cuenta habitual o guardes un
              concepto, vas a poder verlos y borrarlos acá.
            </p>
          ) : (
            <>
              {memories.categoryRules.length > 0 && (
                <div>
                  <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">
                    Comercios
                  </h3>
                  <ul className="mt-2 space-y-2">
                    {memories.categoryRules.map((rule) => (
                      <li
                        key={rule.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line)] px-3 py-2"
                      >
                        <span className="text-xs text-[var(--ink)]">
                          «{rule.merchantLabel}» → <strong>{rule.categoryName}</strong>{" "}
                          <span className="text-[var(--muted)]">
                            ({rule.kind === "income" ? "ingreso" : "gasto"})
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => runMemoryAction(() => forgetAssistantMemoryAction(rule.id))}
                          disabled={isPending}
                          className="text-xs text-[var(--muted)] underline hover:text-[var(--ink)]"
                        >
                          Olvidar
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {memories.defaultAccounts.length > 0 && (
                <div>
                  <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">
                    Cuentas habituales
                  </h3>
                  <ul className="mt-2 space-y-2">
                    {memories.defaultAccounts.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line)] px-3 py-2"
                      >
                        <span className="text-xs text-[var(--ink)]">
                          {item.currencyCode === "USD" ? "Dólares (USD)" : "Pesos (ARS)"} →{" "}
                          <strong>{item.accountName}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => runMemoryAction(() => forgetAssistantMemoryAction(item.id))}
                          disabled={isPending}
                          className="text-xs text-[var(--muted)] underline hover:text-[var(--ink)]"
                        >
                          Olvidar
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {memories.concepts.length > 0 && (
                <div>
                  <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">
                    Conceptos
                  </h3>
                  <ul className="mt-2 space-y-2">
                    {memories.concepts.map((item) => {
                      const parts = [
                        item.includedCount > 0
                          ? `${item.includedCount} ${item.includedCount === 1 ? "incluido" : "incluidos"}`
                          : null,
                        item.excludedCount > 0
                          ? `${item.excludedCount} ${item.excludedCount === 1 ? "descartado" : "descartados"}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(", ");
                      return (
                        <li
                          key={item.conceptKey}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line)] px-3 py-2"
                        >
                          <span className="text-xs text-[var(--ink)]">
                            «{item.conceptLabel}»{" "}
                            <span className="text-[var(--muted)]">({parts})</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => runMemoryAction(() => forgetAssistantConceptAction(item.conceptKey))}
                            disabled={isPending}
                            className="text-xs text-[var(--muted)] underline hover:text-[var(--ink)]"
                          >
                            Olvidar
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
                {confirmClearAll ? (
                  <>
                    <span className="text-xs text-[var(--muted)]">¿Olvidar todos tus recuerdos?</span>
                    <button
                      type="button"
                      onClick={() => runMemoryAction(() => forgetAllAssistantMemoriesAction())}
                      disabled={isPending}
                      className="rounded-md border border-[var(--negative)]/40 px-3 py-1 text-xs font-medium text-[var(--negative)] hover:bg-[var(--negative)]/10"
                    >
                      Sí, olvidar todo
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      disabled={isPending}
                      className="rounded-md border border-[var(--line)] px-3 py-1 text-xs text-[var(--ink)]"
                    >
                      Cancelar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    disabled={isPending}
                    className="text-xs text-[var(--muted)] underline hover:text-[var(--ink)]"
                  >
                    Olvidar todo
                  </button>
                )}
              </div>
            </>
          )}

          {error && (
            <p role="alert" className="text-xs text-[var(--negative)]">
              {error}
            </p>
          )}
        </div>
      </details>
    </Surface>
  );
}
