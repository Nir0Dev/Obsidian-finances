"use client";

import { AssistantCards } from "./assistant-cards";
import type { AssistantChatOptions, StoredAssistantMessage } from "./server";

export type DisplayAssistantMessage = StoredAssistantMessage & {
  optimisticStatus?: "sending" | "failed";
  failedRequestId?: string;
};

type AssistantMessageProps = {
  message: DisplayAssistantMessage;
  latestMovementCardMsgId?: Map<string, string>;
  chatOptions?: AssistantChatOptions;
  undoneIds: Set<string>;
  disabled: boolean;
  onCorrectMovement: (input: { transactionId: string; categoryId?: string; accountId?: string }) => void;
  onUndoMovement: (transactionId: string) => void;
  choiceMessageId?: string;
  onChooseAccount?: (choice: { accountId: string; name: string; currency: string }) => void;
  onCancelChoice?: () => void;
  onRetryFailed?: (text: string, requestId: string) => void;
};

const TIME_FORMAT = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.valueOf())) return "";
  return TIME_FORMAT.format(date);
}

/**
 * When a message has structured cards, omit bullet lines (`- ...`) that duplicate the rows
 * already shown inside the card, while keeping intro lines, totals, notices, and follow-up questions.
 */
function displayContentForCards(content: string, hasCards: boolean): string {
  if (!hasCards) return content;
  const lines = content.split("\n");
  const filtered = lines.filter((line) => !line.trimStart().startsWith("- "));
  const joined = filtered.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return joined || content;
}

export function AssistantMessageItem({
  message,
  latestMovementCardMsgId,
  chatOptions,
  undoneIds,
  disabled,
  onCorrectMovement,
  onUndoMovement,
  choiceMessageId,
  onChooseAccount,
  onCancelChoice,
  onRetryFailed,
}: AssistantMessageProps) {
  const isUser = message.role === "user";
  const cards = !isUser ? (message.metadata?.cards ?? []) : [];
  const hasCards = cards.length > 0;
  const hasMovementCard = cards.some((c) => c.type === "movement");
  const createdTxId = !isUser ? message.metadata?.createdTransactionId : undefined;
  const canShowStandaloneUndo = Boolean(createdTxId && !hasMovementCard && !undoneIds.has(createdTxId));
  const timeLabel = formatMessageTime(message.created_at);
  const visibleText = displayContentForCards(message.content, hasCards);

  return (
    <div
      className={`flex max-w-[92%] flex-col sm:max-w-[85%] ${isUser ? "ml-auto items-end" : "mr-auto items-start"}`}
    >
      <div
        className={`w-full rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
          isUser
            ? message.optimisticStatus === "failed"
              ? "border border-[var(--negative)]/60 bg-[var(--negative)]/15 text-[var(--ink)]"
              : "bg-[var(--action)] text-[var(--action-ink)]"
            : "border border-[var(--line)] bg-[var(--canvas)] text-[var(--ink)]"
        }`}
      >
        <p>{visibleText}</p>

        {hasCards && (
          <AssistantCards
            cards={cards}
            messageId={message.id}
            latestMovementCardMsgId={latestMovementCardMsgId}
            chatOptions={chatOptions}
            undoneIds={undoneIds}
            disabled={disabled}
            onCorrectMovement={onCorrectMovement}
            onUndoMovement={onUndoMovement}
            choiceMessageId={choiceMessageId}
            onChooseAccount={onChooseAccount}
            onCancelChoice={onCancelChoice}
          />
        )}

        {canShowStandaloneUndo && createdTxId && (
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => onUndoMovement(createdTxId)}
              disabled={disabled}
              className="inline-flex min-h-11 items-center rounded-xl border border-[var(--line)] px-3.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--action)]"
            >
              Deshacer
            </button>
          </div>
        )}
      </div>

      <div className="mt-1 flex items-center gap-2 px-1 text-[11px] text-[var(--subtle)]">
        {timeLabel && (
          <time dateTime={message.created_at} suppressHydrationWarning>
            {timeLabel}
          </time>
        )}
        {message.optimisticStatus === "sending" && <span>Enviando…</span>}
        {message.optimisticStatus === "failed" && message.failedRequestId && (
          <>
            <span className="text-[var(--negative)]">No se pudo enviar</span>
            {onRetryFailed && (
              <button
                type="button"
                onClick={() => onRetryFailed(message.content, message.failedRequestId!)}
                disabled={disabled}
                className="inline-flex min-h-8 items-center rounded-lg border border-[var(--line)] px-2.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--action)]"
              >
                Reintentar
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
