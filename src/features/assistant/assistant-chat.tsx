"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Surface } from "@/components/surface";
import {
  acceptAssistantConsentAction,
  revokeAssistantConsentAction,
  sendAssistantMessageAction,
  undoAssistantTransactionAction,
} from "./actions";
import { AssistantMemories } from "./assistant-memories";
import type { AssistantMemorySummary } from "./memories";
import type { AssistantUsageSummary, StoredAssistantMessage } from "./server";

type AssistantChatProps = {
  consented: boolean;
  initialMessages: StoredAssistantMessage[];
  initialUsage: AssistantUsageSummary;
  initialMemories: AssistantMemorySummary;
};

export function AssistantChat({
  consented,
  initialMessages,
  initialUsage,
  initialMemories,
}: AssistantChatProps) {
  const [hasConsent, setHasConsent] = useState(consented);
  const [messages, setMessages] = useState<StoredAssistantMessage[]>(initialMessages);
  const [usage, setUsage] = useState<AssistantUsageSummary>(initialUsage);
  const [memories, setMemories] = useState<AssistantMemorySummary>(initialMemories);
  const [input, setInput] = useState("");
  const [pendingRequest, setPendingRequest] = useState<{ text: string; requestId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [undoneIds, setUndoneIds] = useState<Set<string>>(() => {
    const deleted = new Set<string>();
    for (const m of initialMessages) {
      if (m.metadata?.deletedTransactionId) deleted.add(m.metadata.deletedTransactionId);
    }
    return deleted;
  });
  const [isPending, startTransition] = useTransition();

  const listRef = useRef<HTMLDivElement>(null);

  const lastMessage = messages.at(-1);
  const lastMessageId = lastMessage?.id;
  // Keep the newest message in view, both on load and after each reply.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [lastMessageId, hasConsent]);

  const activePending = lastMessage?.role === "assistant" ? lastMessage.metadata?.pendingAction : null;

  function handleAcceptConsent() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await acceptAssistantConsentAction();
        if (!res.ok) {
          setError(res.error ?? "No pudimos activar el asistente.");
          return;
        }
        setHasConsent(true);
      } catch {
        setError("Se perdió la conexión al activar el asistente. Intentá nuevamente.");
      }
    });
  }

  function handleRevokeConsent() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await revokeAssistantConsentAction();
        if (!res.ok) {
          setError(res.error ?? "No pudimos retirar tu consentimiento.");
          return;
        }
        setHasConsent(false);
        setMessages([]);
        setMemories({ categoryRules: [], defaultAccounts: [], concepts: [] });
      } catch {
        setError("Se perdió la conexión al retirar tu consentimiento. Intentá nuevamente.");
      }
    });
  }

  function sendText(textToSend: string) {
    const trimmed = textToSend.trim();
    if (!trimmed || isPending) return;
    // Reuse requestId ONLY when retrying the exact same text; any modified text gets a fresh UUID.
    const reqId = pendingRequest && pendingRequest.text === trimmed ? pendingRequest.requestId : crypto.randomUUID();
    setPendingRequest({ text: trimmed, requestId: reqId });
    setError(null);
    startTransition(async () => {
      try {
        const res = await sendAssistantMessageAction(trimmed, reqId);
        if (!res.ok) {
          setError(res.error ?? "No pudimos enviar el mensaje.");
          if (res.usage) setUsage(res.usage);
          return;
        }
        setInput("");
        setPendingRequest(null);
        if (res.messages) {
          setMessages(res.messages);
          const deleted = new Set(undoneIds);
          for (const m of res.messages) {
            if (m.metadata?.deletedTransactionId) deleted.add(m.metadata.deletedTransactionId);
          }
          setUndoneIds(deleted);
        }
        if (res.usage) setUsage(res.usage);
        if (res.memories) setMemories(res.memories);
      } catch {
        setError(
          "Se perdió la conexión al esperar la respuesta. Conservamos tu mensaje para que puedas reintentar sin duplicar movimientos.",
        );
      }
    });
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    sendText(input);
  }

  function handleUndo(transactionId: string) {
    if (isPending) return;
    setError(null);
    startTransition(async () => {
      try {
        const res = await undoAssistantTransactionAction(transactionId);
        if (!res.ok) {
          setError(res.error ?? "No pudimos deshacer el movimiento.");
          return;
        }
        setUndoneIds((prev) => new Set(prev).add(transactionId));
        if (res.messages) setMessages(res.messages);
        if (res.usage) setUsage(res.usage);
        if (res.memories) setMemories(res.memories);
      } catch {
        setError("Se perdió la conexión al deshacer el movimiento. Intentá nuevamente.");
      }
    });
  }

  if (!hasConsent) {
    return (
      <Surface className="mt-6 max-w-2xl p-6">
        <h2 className="text-lg font-medium text-[var(--ink)]">Activación y privacidad del asistente</h2>
        <p className="mt-3 text-sm leading-relaxed text-[var(--muted)]">
          El asistente interpreta tus mensajes en lenguaje natural para registrar gastos e ingresos y consultar tus
          saldos, movimientos, tarjetas, vencimientos y objetivos. Todos los totales y saldos se calculan con SQL en tu
          propia base.
        </p>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-[var(--muted)]">
          <li>
            <strong className="text-[var(--ink)]">Qué se envía a OpenRouter en cada mensaje:</strong> el texto que
            escribís, los nombres de tus cuentas y categorías, y los últimos mensajes de la conversación (hasta 6
            mensajes recientes, que pueden incluir importes mencionados en el chat). Si pedís interpretar tus datos o
            hace falta combinar varias consultas, el modelo también recibe un resumen de los resultados de SQL, con
            importes, monedas, cantidades y los filtros de la consulta.
            Para generar los vectores de búsqueda por significado, el texto que se envía a OpenRouter se limita a las
            notas y categorías de los movimientos y los nombres de los objetivos y gastos fijos.
          </li>
          <li>
            <strong className="text-[var(--ink)]">Proveedores con retención cero (ZDR):</strong> CoreWeave, DeepInfra,
            Groq, Parasail, Together y Fireworks, con política de no recolección de datos y sin usar el servicio directo
            de DeepSeek.
          </li>
          <li>
            <strong className="text-[var(--ink)]">Retención:</strong> el historial del chat se borra automáticamente a
            las 24 horas. Lo que guardes en «Lo que recuerdo» (comercios, cuentas habituales y conceptos) se conserva
            hasta que lo borres o retires tu consentimiento, y se aplica solo en el código de la app sin enviarse a la
            IA.
          </li>
          <li>
            <strong className="text-[var(--ink)]">Revocación:</strong> podés retirar tu consentimiento en cualquier
            momento desde esta misma pantalla; al hacerlo se eliminan tus mensajes, recuerdos y vectores del asistente
            sin tocar tus movimientos.
          </li>
        </ul>
        {error && (
          <p role="alert" className="mt-4 text-sm text-[var(--negative)]">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={handleAcceptConsent}
          disabled={isPending}
          className="button-primary mt-5 min-h-11 px-5"
        >
          {isPending ? "Activando…" : "Aceptar y activar asistente"}
        </button>
      </Surface>
    );
  }

  const usagePct = Math.min(100, usage.budgetUsd > 0 ? (usage.costUsd / usage.budgetUsd) * 100 : 0);

  return (
    <div className="mt-6 grid gap-4">
      <Surface className="flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
            <span>Consumo del mes ({usage.month})</span>
            <span className="tabular-nums text-[var(--ink)]">
              USD {usage.costUsd.toFixed(4)} / USD {usage.budgetUsd.toFixed(2)}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--line)]">
            <div
              className="h-full rounded-full bg-[var(--action)] transition-all"
              style={{ width: `${usagePct}%` }}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={handleRevokeConsent}
          disabled={isPending}
          className="text-xs text-[var(--muted)] underline hover:text-[var(--ink)]"
        >
          Retirar consentimiento
        </button>
      </Surface>

      {usage.exhausted && (
        <Surface className="border border-[var(--negative)]/40 p-4">
          <p role="status" className="text-sm text-[var(--ink)]">
            El asistente está pausado porque alcanzaste tu cupo mensual de USD {usage.budgetUsd.toFixed(2)}. Se vuelve a
            habilitar el <strong>{usage.resetDateLabel}</strong>.
          </p>
        </Surface>
      )}

      <Surface className="flex min-h-[420px] flex-col justify-between p-4 sm:p-6">
        <div ref={listRef} className="flex flex-col gap-3 overflow-y-auto pr-1" style={{ maxHeight: "55vh" }}>
          {messages.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">
              Probá escribiendo algo como «Gasté 5000 en café con Mercado Pago», «¿Cuánto gasté en Comida este mes?» o
              «Decime mis saldos».
            </p>
          ) : (
            messages.map((msg) => {
              const createdTxId = msg.role === "assistant" ? msg.metadata?.createdTransactionId : undefined;
              const canUndo = Boolean(createdTxId && !undoneIds.has(createdTxId));
              return (
                <div
                  key={msg.id}
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-sm whitespace-pre-wrap ${
                    msg.role === "user"
                      ? "ml-auto bg-[var(--action)] text-[var(--action-ink)]"
                      : "mr-auto border border-[var(--line)] bg-[var(--canvas)] text-[var(--ink)]"
                  }`}
                >
                  <p>{msg.content}</p>
                  {canUndo && createdTxId && (
                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleUndo(createdTxId)}
                        disabled={isPending}
                        className="rounded-md border border-[var(--line)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:border-[var(--action)]"
                      >
                        Deshacer
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {activePending &&
          (activePending.type === "confirm_concept_aggregate" ||
            activePending.type === "confirm_duplicate" ||
            activePending.type === "confirm_undo" ||
            activePending.type === "suggested_query" ||
            activePending.type === "offer_memory") && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => sendText("sí")}
              disabled={isPending || usage.exhausted}
              className="button-primary min-h-9 px-4 text-xs"
            >
              {activePending.type === "suggested_query"
                ? "Sí, mostrame"
                : activePending.type === "offer_memory"
                  ? "Sí, recordalo"
                  : "Confirmar"}
            </button>
            {activePending.type === "confirm_concept_aggregate" && Boolean(activePending.doubtfulIds?.length) && (
              <button
                type="button"
                onClick={() => sendText("incluir todos")}
                disabled={isPending || usage.exhausted}
                className="rounded-lg border border-[var(--line)] px-4 py-2 text-xs text-[var(--ink)]"
              >
                Incluir todos
              </button>
            )}
            <button
              type="button"
              onClick={() => sendText("no")}
              disabled={isPending}
              className="rounded-lg border border-[var(--line)] px-4 py-2 text-xs text-[var(--ink)]"
            >
              {activePending.type === "suggested_query"
                ? "No, gracias"
                : activePending.type === "offer_memory"
                  ? "No"
                  : "Cancelar"}
            </button>
          </div>
        )}

        {error && (
          <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--negative)]">
            <span>{error}</span>
            {pendingRequest && (
              <button
                type="button"
                onClick={() => sendText(pendingRequest.text)}
                disabled={isPending || usage.exhausted}
                className="rounded-md border border-[var(--line)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:border-[var(--action)]"
              >
                Reintentar
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 flex gap-2 border-t border-[var(--line)] pt-4">
          <label htmlFor="assistant-input" className="sr-only">
            Mensaje para el asistente
          </label>
          <input
            id="assistant-input"
            type="text"
            value={input}
            onChange={(e) => {
              const next = e.target.value;
              setInput(next);
              if (pendingRequest && next.trim() !== pendingRequest.text) {
                setPendingRequest(null);
              }
            }}
            placeholder="Escribí un movimiento o consulta…"
            disabled={isPending || usage.exhausted}
            maxLength={1000}
            className="min-h-11 flex-1 rounded-lg border border-[var(--line)] bg-[var(--canvas)] px-3.5 text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--action)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={isPending || usage.exhausted || !input.trim()}
            className="button-primary min-h-11 px-5"
          >
            {isPending ? "Enviando…" : "Enviar"}
          </button>
        </form>
      </Surface>

      <AssistantMemories memories={memories} onChange={setMemories} />
    </div>
  );
}
