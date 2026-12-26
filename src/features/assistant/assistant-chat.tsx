"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { Surface } from "@/components/surface";
import {
  acceptAssistantConsentAction,
  correctAssistantMovementAction,
  sendAssistantMessageAction,
  undoAssistantTransactionAction,
} from "./actions";
import { AssistantCards } from "./assistant-cards";
import { AssistantComposer } from "./assistant-composer";
import { AssistantConsentList } from "./assistant-consent-copy";
import { AssistantMessageItem, type DisplayAssistantMessage } from "./assistant-message";
import { useAssistantMotion } from "./assistant-motion";
import { AssistantVoiceRecorder } from "./assistant-voice-recorder";
import { quickBoxDisplayReply, selectQuickBoxView } from "./quick-box";
import type {
  AssistantChatOptions,
  AssistantUsageSummary,
  StoredAssistantMessage,
} from "./server";

const SUGGESTIONS = [
  "¿Cuáles son mis saldos?",
  "¿Cuánto gasté este mes por categoría?",
  "¿Qué gastos fijos vencen pronto?",
  "¿Cómo van mis objetivos de ahorro?",
] as const;

const DAY_ISO_FORMAT = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const DAY_LABEL_FORMAT = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  weekday: "long",
  day: "numeric",
  month: "long",
});

function messageDayKey(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.valueOf())) return "";
  return DAY_ISO_FORMAT.format(date);
}

function formatDaySeparator(dayKey: string): string {
  const now = new Date();
  const todayKey = DAY_ISO_FORMAT.format(now);
  if (dayKey === todayKey) return "Hoy";
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  if (dayKey === DAY_ISO_FORMAT.format(yesterday)) return "Ayer";
  const parsed = new Date(`${dayKey}T12:00:00-03:00`);
  if (!Number.isFinite(parsed.valueOf())) return dayKey;
  const raw = DAY_LABEL_FORMAT.format(parsed);
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export type AssistantChatProps = {
  consented: boolean;
  initialMessages: StoredAssistantMessage[];
  initialUsage: AssistantUsageSummary;
  initialChatOptions?: AssistantChatOptions;
  variant?: "page" | "panel" | "mini";
  sessionStartIndex?: number;
  onRequestExpand?: () => void;
  onConsentAccepted?: () => void;
};

export function AssistantChat({
  consented,
  initialMessages,
  initialUsage,
  initialChatOptions,
  variant = "page",
  sessionStartIndex = 0,
  onRequestExpand,
  onConsentAccepted,
}: AssistantChatProps) {
  const router = useRouter();
  const [hasConsent, setHasConsent] = useState(consented);
  const [messages, setMessages] = useState<StoredAssistantMessage[]>(initialMessages);
  const [optimisticMsg, setOptimisticMsg] = useState<DisplayAssistantMessage | null>(null);
  const [usage, setUsage] = useState<AssistantUsageSummary>(initialUsage);
  const [chatOptions, setChatOptions] = useState<AssistantChatOptions | undefined>(initialChatOptions);
  const [input, setInput] = useState("");
  const [localTranscriptNotice, setLocalTranscriptNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  const [undoneIds, setUndoneIds] = useState<Set<string>>(() => {
    const deleted = new Set<string>();
    for (const m of initialMessages) {
      if (m.metadata?.deletedTransactionId) deleted.add(m.metadata.deletedTransactionId);
    }
    return deleted;
  });
  const [isPending, startTransition] = useTransition();

  // Sync external session updates (e.g. consent revoked in Settings or reloaded after accepting in panel).
  const [prevConsentedProp, setPrevConsentedProp] = useState(consented);
  const [prevInitialMessages, setPrevInitialMessages] = useState(initialMessages);
  const [prevInitialOptions, setPrevInitialOptions] = useState(initialChatOptions);
  if (prevConsentedProp !== consented) {
    setPrevConsentedProp(consented);
    setHasConsent(consented);
    if (!consented) {
      setMessages([]);
      setOptimisticMsg(null);
      setChatOptions(undefined);
      setInput("");
      setError(null);
    }
  }
  if (prevInitialMessages !== initialMessages) {
    setPrevInitialMessages(initialMessages);
    if (consented) setMessages(initialMessages);
  }
  if (prevInitialOptions !== initialChatOptions) {
    setPrevInitialOptions(initialChatOptions);
    if (consented) setChatOptions(initialChatOptions);
  }

  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const isNearBottomRef = useRef(true);
  const prevCountRef = useRef(initialMessages.length);
  const actionLockRef = useRef(false);
  const chosenAccountRef = useRef<{ requestId: string; accountId: string } | null>(null);

  useAssistantMotion(rootRef, variant, hasConsent);

  const displayMessages: DisplayAssistantMessage[] = optimisticMsg
    ? [...messages, optimisticMsg]
    : messages;

  const latestMovementCardMsgId = new Map<string, string>();
  for (const m of messages) {
    if (m.role !== "assistant") continue;
    for (const card of m.metadata?.cards ?? []) {
      if (card.type === "movement") {
        latestMovementCardMsgId.set(card.transactionId, m.id);
      }
    }
  }

  const lastMessage = messages.at(-1);
  const activePending =
    !optimisticMsg && lastMessage?.role === "assistant"
      ? lastMessage.metadata?.pendingAction
      : null;

  const choiceMessageId = activePending?.type === "complete_registration" ? lastMessage?.id : undefined;
  const handleChooseAccount = (choice: { accountId: string; name: string; currency: string }) =>
    sendText(`${choice.name} (${choice.currency})`, undefined, choice.accountId);

  function scrollToBottom(behavior: ScrollBehavior = "auto") {
    const list = listRef.current;
    if (!list) return;
    list.scrollTo({ top: list.scrollHeight, behavior });
    isNearBottomRef.current = true;
    setShowJumpToBottom(false);
  }

  function handleListScroll() {
    const list = listRef.current;
    if (!list) return;
    const distance = list.scrollHeight - list.scrollTop - list.clientHeight;
    const nearBottom = distance < 72;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) setShowJumpToBottom(false);
  }

  // The full chat always opens on the latest message: on mount, after accepting and when the quick box expands.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!hasConsent || variant === "mini" || !list) return;
    scrollToBottom("auto");
    // Stay there while the panel settles, the phone keyboard opens or the screen rotates.
    const observer = new ResizeObserver(() => {
      if (isNearBottomRef.current) list.scrollTop = list.scrollHeight;
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [hasConsent, variant]);

  // Smart scroll when messages or optimistic message change.
  useEffect(() => {
    const total = displayMessages.length;
    if (variant === "mini") {
      // In the quick box, always show the BEGINNING of a newly arrived reply!
      if (listRef.current) listRef.current.scrollTop = 0;
      prevCountRef.current = total;
      return;
    }
    if (total > prevCountRef.current || optimisticMsg?.optimisticStatus === "sending") {
      if (isNearBottomRef.current || optimisticMsg?.optimisticStatus === "sending") {
        scrollToBottom("auto");
      } else {
        setShowJumpToBottom(true);
      }
    }
    prevCountRef.current = total;
  }, [displayMessages.length, optimisticMsg?.optimisticStatus, variant]);

  function focusComposer() {
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }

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
        onConsentAccepted?.();
        router.refresh();
        focusComposer();
      } catch {
        setError("Se perdió la conexión al activar el asistente. Intentá nuevamente.");
      }
    });
  }

  function sendText(textToSend: string, retryRequestId?: string, accountId?: string) {
    const trimmed = textToSend.trim();
    if (!trimmed || isPending || actionLockRef.current) return;
    actionLockRef.current = true;

    const reqId = retryRequestId ?? crypto.randomUUID();
    // A retry must repeat the same choice.
    if (accountId) chosenAccountRef.current = { requestId: reqId, accountId };
    const chosenAccountId =
      chosenAccountRef.current?.requestId === reqId ? chosenAccountRef.current.accountId : undefined;
    const isRetryingOptimistic = Boolean(retryRequestId && optimisticMsg?.failedRequestId === retryRequestId);

    setError(null);
    setLocalTranscriptNotice(null);
    if (!isRetryingOptimistic && textToSend === input) {
      setInput("");
    }

    setOptimisticMsg({
      id: `optimistic-${reqId}`,
      role: "user",
      content: trimmed,
      created_at: new Date().toISOString(),
      metadata: {},
      optimisticStatus: "sending",
      failedRequestId: reqId,
    });

    startTransition(async () => {
      try {
        const res = await sendAssistantMessageAction(trimmed, reqId, chosenAccountId);
        if (!res.ok) {
          setError(res.error ?? "No pudimos enviar el mensaje.");
          if (res.usage) setUsage(res.usage);
          setOptimisticMsg((prev) =>
            prev && prev.failedRequestId === reqId
              ? { ...prev, optimisticStatus: "failed" }
              : prev,
          );
          return;
        }
        setOptimisticMsg(null);
        if (res.messages) {
          setMessages(res.messages);
          const deleted = new Set(undoneIds);
          for (const m of res.messages) {
            if (m.metadata?.deletedTransactionId) deleted.add(m.metadata.deletedTransactionId);
          }
          setUndoneIds(deleted);
        }
        if (res.usage) setUsage(res.usage);
        if (res.chatOptions) setChatOptions(res.chatOptions);
        router.refresh();
        focusComposer();
      } catch {
        setError("Se perdió la conexión. Podés reintentar sin duplicar movimientos.");
        setOptimisticMsg((prev) =>
          prev && prev.failedRequestId === reqId
            ? { ...prev, optimisticStatus: "failed" }
            : prev,
        );
      } finally {
        actionLockRef.current = false;
      }
    });
  }

  function handleUndo(transactionId: string) {
    if (isPending || actionLockRef.current) return;
    actionLockRef.current = true;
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
        if (res.chatOptions) setChatOptions(res.chatOptions);
        router.refresh();
        focusComposer();
      } catch {
        setError("Se perdió la conexión al deshacer el movimiento. Intentá nuevamente.");
      } finally {
        actionLockRef.current = false;
      }
    });
  }

  function handleCorrectMovement(correction: {
    transactionId: string;
    categoryId?: string;
    accountId?: string;
  }) {
    if (isPending || actionLockRef.current) return;
    actionLockRef.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const res = await correctAssistantMovementAction(correction);
        if (!res.ok) {
          setError(res.error ?? "No pudimos corregir el movimiento.");
          return;
        }
        if (res.messages) setMessages(res.messages);
        if (res.usage) setUsage(res.usage);
        if (res.chatOptions) setChatOptions(res.chatOptions);
        router.refresh();
        focusComposer();
      } catch {
        setError("Se perdió la conexión al corregir el movimiento. Intentá nuevamente.");
      } finally {
        actionLockRef.current = false;
      }
    });
  }

  if (!hasConsent) {
    if (variant === "mini") {
      return (
        <div className="flex flex-col gap-3 p-4">
          <p className="text-[13px] leading-relaxed text-[var(--muted)]">
            Para usar el asistente necesitás revisar y aceptar las condiciones de privacidad vigentes.
          </p>
          <button
            type="button"
            onClick={() => onRequestExpand?.()}
            className="button-primary min-h-11 w-full px-4 text-xs"
          >
            Revisar y activar
          </button>
        </div>
      );
    }
    return (
      <div className={variant === "panel" ? "assistant-scroll min-h-0 flex-1 overflow-y-auto p-4" : ""}>
        <Surface className={variant === "page" ? "mt-4 max-w-2xl p-5 sm:p-6" : "p-5"}>
          <h2 className="text-lg font-semibold text-[var(--ink)]">Activación y privacidad del asistente</h2>
          <p className="mt-2.5 text-sm leading-relaxed text-[var(--muted)]">
            El asistente interpreta tus mensajes para registrar gastos e ingresos y consultar tus saldos, movimientos,
            tarjetas, vencimientos y objetivos. Todos los totales y saldos se calculan con SQL en tu propia base.
          </p>
          <div className="mt-4">
            <AssistantConsentList />
          </div>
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
      </div>
    );
  }

  const usagePct = usage.budgetUsd > 0 ? (usage.costUsd / usage.budgetUsd) * 100 : 0;
  const showQuotaNotice = usage.exhausted || usagePct >= 80;
  const isMini = variant === "mini";

  const quickView = isMini
    ? selectQuickBoxView(messages, sessionStartIndex, optimisticMsg)
    : null;

  const containerClass =
    variant === "page"
      ? "flex h-[calc(100dvh-var(--dashboard-nav-height,92px)-10.5rem)] min-h-[340px] flex-col overflow-hidden rounded-[18px] border border-[var(--line)] bg-[var(--panel)] shadow-[0_4px_18px_rgb(0_0_0/.055)] lg:h-[calc(100dvh-8.5rem)]"
      : variant === "mini"
        ? "flex max-h-[min(60dvh,420px)] flex-col overflow-hidden bg-[var(--panel)]"
        : "flex h-full min-h-0 flex-col overflow-hidden bg-[var(--panel)]";

  return (
    <div ref={rootRef} className={containerClass}>
      {showQuotaNotice && (
        <div
          role="status"
          className={`flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2 text-xs ${
            usage.exhausted
              ? "bg-[var(--negative)]/12 text-[var(--ink)]"
              : "bg-[var(--accent-soft)] text-[var(--ink)]"
          }`}
        >
          <span>
            {usage.exhausted ? (
              <>
                Alcanzaste tu cupo mensual (USD {usage.budgetUsd.toFixed(2)}). Se renueva el{" "}
                <strong>{usage.resetDateLabel}</strong>.
              </>
            ) : (
              <>
                Llevás usado el {Math.min(99, Math.round(usagePct))}% de tu cupo mensual (USD{" "}
                {usage.costUsd.toFixed(2)} / USD {usage.budgetUsd.toFixed(2)}).
              </>
            )}
          </span>
          <Link
            href="/dashboard/settings#asistente"
            className="font-medium text-[var(--action)] underline"
          >
            Ver consumo
          </Link>
        </div>
      )}

      {isMini && quickView ? (
        <div
          ref={listRef}
          className="assistant-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-2.5"
        >
          {quickView.mode === "empty" && (
            <p data-assistant-intro="true" className="text-[13px] leading-snug text-[var(--muted)]">
              Hola, ¿qué anotamos?
            </p>
          )}

          {quickView.userMessage && !quickView.assistantMessage && (
            <div data-assistant-entry="user" data-assistant-sending={quickView.userMessage.optimisticStatus ? "true" : undefined} className="flex flex-col items-end gap-1">
              <div
                className={`max-w-[90%] rounded-xl px-3 py-1.5 text-xs leading-snug whitespace-pre-wrap ${
                  quickView.userMessage.optimisticStatus === "failed"
                    ? "border border-[var(--negative)]/60 bg-[var(--negative)]/15 text-[var(--ink)]"
                    : "bg-[var(--action)] text-[var(--action-ink)]"
                }`}
              >
                {quickView.userMessage.content}
              </div>
              {quickView.userMessage.optimisticStatus === "failed" && quickView.userMessage.failedRequestId && (
                <button
                  type="button"
                  onClick={() => sendText(quickView.userMessage!.content, quickView.userMessage!.failedRequestId!)}
                  disabled={isPending || usage.exhausted}
                  className="inline-flex min-h-9 items-center rounded-lg border border-[var(--line)] px-2.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--action)]"
                >
                  Reintentar
                </button>
              )}
            </div>
          )}

          {quickView.assistantMessage && (
            <div data-assistant-entry="assistant" className="flex flex-col gap-1">
              <p className="text-[13px] leading-snug whitespace-pre-wrap text-[var(--ink)]">
                {quickView.canTruncate && quickView.truncatedText
                  ? quickView.truncatedText
                  : quickBoxDisplayReply(quickView.assistantMessage)}
              </p>

              {quickView.assistantMessage.metadata?.cards &&
                quickView.assistantMessage.metadata.cards.length > 0 && (
                  <AssistantCards
                    cards={quickView.assistantMessage.metadata.cards}
                    messageId={quickView.assistantMessage.id}
                    compact
                    latestMovementCardMsgId={latestMovementCardMsgId}
                    chatOptions={chatOptions}
                    undoneIds={undoneIds}
                    disabled={isPending || usage.exhausted}
                    onCorrectMovement={handleCorrectMovement}
                    onUndoMovement={handleUndo}
                    choiceMessageId={choiceMessageId}
                    onChooseAccount={handleChooseAccount}
                    onCancelChoice={() => sendText("cancelar")}
                  />
                )}

              {quickView.canTruncate && onRequestExpand && (
                <button
                  type="button"
                  onClick={onRequestExpand}
                  className="self-start rounded-lg px-1 py-1 text-xs font-medium text-[var(--action)] underline hover:text-[var(--action-hover)]"
                >
                  Ver completo
                </button>
              )}
            </div>
          )}

          {optimisticMsg?.optimisticStatus === "sending" && (
            <div
              role="status"
              aria-live="polite"
              data-assistant-typing="true"
              className="mr-auto flex items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--canvas)] px-3 py-1.5 text-xs text-[var(--muted)]"
            >
              <span data-assistant-dot="true" className="h-1.5 w-1.5 rounded-full bg-[var(--action)]" aria-hidden="true" />
              <span data-assistant-dot="true" className="h-1.5 w-1.5 rounded-full bg-[var(--action)]" aria-hidden="true" />
              <span data-assistant-dot="true" className="h-1.5 w-1.5 rounded-full bg-[var(--action)]" aria-hidden="true" />
              <span className="ml-1">Escribiendo…</span>
            </div>
          )}
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={listRef}
            onScroll={handleListScroll}
            className="assistant-scroll flex flex-1 flex-col gap-3 overflow-y-auto px-3.5 py-4 sm:px-5"
          >
            {displayMessages.length === 0 ? (
              <div className="my-auto flex flex-col items-start gap-4 py-4">
                <div data-assistant-intro="true">
                  <p className="text-base font-semibold text-[var(--ink)]">
                    ¡Hola! ¿Qué querés registrar o consultar hoy?
                  </p>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    Podés escribir gastos o ingresos en tus palabras, o tocar una consulta rápida. El historial se borra
                    a las 24 horas.
                  </p>
                </div>
                <div className="grid w-full gap-2 sm:grid-cols-2">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      data-assistant-intro="true"
                      type="button"
                      disabled={isPending || usage.exhausted}
                      onClick={() => sendText(suggestion)}
                      className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--canvas)] px-3.5 py-2.5 text-left text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--action)] hover:bg-[var(--raised)] disabled:opacity-50"
                    >
                      <span>{suggestion}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              displayMessages.map((msg, index) => {
                const dayKey = messageDayKey(msg.created_at);
                const prevDayKey = index > 0 ? messageDayKey(displayMessages[index - 1].created_at) : null;
                const showSeparator = Boolean(dayKey && dayKey !== prevDayKey);

                return (
                  <div key={msg.id} data-assistant-entry={msg.role} data-assistant-sending={msg.optimisticStatus ? "true" : undefined} className="flex flex-col gap-3">
                    {showSeparator && (
                      <div className="flex items-center justify-center py-1">
                        <span
                          suppressHydrationWarning
                          className="rounded-full border border-[var(--line)] bg-[var(--canvas)] px-3 py-0.5 text-[11px] font-medium text-[var(--muted)]"
                        >
                          {formatDaySeparator(dayKey)}
                        </span>
                      </div>
                    )}
                    <AssistantMessageItem
                      message={msg}
                      latestMovementCardMsgId={latestMovementCardMsgId}
                      chatOptions={chatOptions}
                      undoneIds={undoneIds}
                      disabled={isPending || usage.exhausted}
                      onCorrectMovement={handleCorrectMovement}
                      onUndoMovement={handleUndo}
                      choiceMessageId={choiceMessageId}
                      onChooseAccount={handleChooseAccount}
                      onCancelChoice={() => sendText("cancelar")}
                      onRetryFailed={(text, reqId) => sendText(text, reqId)}
                    />
                  </div>
                );
              })
            )}

            {optimisticMsg?.optimisticStatus === "sending" && (
              <div
                role="status"
                aria-live="polite"
                data-assistant-typing="true"
                className="mr-auto flex items-center gap-1.5 rounded-2xl border border-[var(--line)] bg-[var(--canvas)] px-4 py-2.5 text-xs text-[var(--muted)]"
              >
                <span data-assistant-dot="true" className="h-1.5 w-1.5 rounded-full bg-[var(--action)]" aria-hidden="true" />
                <span data-assistant-dot="true" className="h-1.5 w-1.5 rounded-full bg-[var(--action)]" aria-hidden="true" />
                <span data-assistant-dot="true" className="h-1.5 w-1.5 rounded-full bg-[var(--action)]" aria-hidden="true" />
                <span className="ml-1">Escribiendo…</span>
              </div>
            )}
          </div>

          {showJumpToBottom && (
            <button
              type="button"
              onClick={() => scrollToBottom("smooth")}
              className="button-secondary absolute bottom-3 right-4 min-h-11 px-3.5 py-2 text-xs shadow-lg"
            >
              Ir al último
            </button>
          )}
        </div>
      )}

      {activePending &&
        (activePending.type === "confirm_concept_aggregate" ||
          activePending.type === "confirm_duplicate" ||
          activePending.type === "confirm_undo" ||
          activePending.type === "suggested_query" ||
          activePending.type === "offer_memory") && (
          <div data-assistant-options="true" className="flex flex-wrap gap-2 border-t border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 sm:px-4">
            <button
              type="button"
              onClick={() => sendText("sí")}
              disabled={isPending || usage.exhausted}
              className="button-primary min-h-11 px-4 py-2 text-xs"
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
                className="button-secondary min-h-11 px-4 py-2 text-xs"
              >
                Incluir todos
              </button>
            )}
            <button
              type="button"
              onClick={() => sendText("no")}
              disabled={isPending}
              className="button-secondary min-h-11 px-4 py-2 text-xs"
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
        <div
          role="alert"
          className="border-t border-[var(--line)] bg-[var(--negative)]/10 px-4 py-2 text-xs text-[var(--negative)]"
        >
          {error}
        </div>
      )}

      <AssistantComposer
        value={input}
        onChange={(next) => {
          setInput(next);
          if (!next.trim()) setLocalTranscriptNotice(null);
        }}
        onSubmit={() => sendText(input)}
        disabled={isPending || usage.exhausted}
        isPending={isPending}
        compact={isMini}
        inputRef={inputRef}
        transcriptNotice={localTranscriptNotice}
        voiceControl={
          <AssistantVoiceRecorder
            disabled={isPending || usage.exhausted}
            onTranscript={(text) => {
              setInput((prev) => {
                const base = prev.trimEnd();
                return base ? `${base} ${text}`.slice(0, 1000) : text.slice(0, 1000);
              });
              setLocalTranscriptNotice("Revisá el importe antes de enviar.");
              focusComposer();
            }}
            onError={(msg) => setError(msg)}
            onUsageUpdate={(nextUsage) => setUsage(nextUsage)}
          />
        }
      />
    </div>
  );
}
