import { decimalToCents } from "../../lib/money.ts";
import { extractAmountsFromText } from "./amounts.ts";
import type { AssistantCard } from "./cards.ts";
import type { PendingAssistantAction } from "./tools.ts";

export type QuickBoxMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  metadata?: {
    pendingAction?: PendingAssistantAction | null;
    cards?: AssistantCard[];
    createdTransactionId?: string;
    updatedTransactionId?: string;
    deletedTransactionId?: string;
  };
  optimisticStatus?: "sending" | "failed";
  failedRequestId?: string;
};

export type QuickBoxView = {
  mode: "empty" | "pending_only" | "exchange";
  userMessage: QuickBoxMessage | null;
  assistantMessage: QuickBoxMessage | null;
  canTruncate: boolean;
  truncatedText: string | null;
};

const TRUNCATE_MAX_CHARS = 220;
const TRUNCATE_MAX_LINES = 4;

const NOTICE_OR_WARNING_RE = /\b(?:aviso|error|no\s+pude|no\s+pudimos|alcanzaste|pausad[oa]|vencid[oa]|duplicad[oa])\b/i;

/**
 * Pure check for whether a quick-box assistant reply may be safely truncated with "Ver completo".
 * NEVER truncates questions, confirmations (pendingAction), monetary amounts, notices, or cards.
 */
export function canTruncateQuickReply(message: QuickBoxMessage | null | undefined): boolean {
  if (!message || message.role !== "assistant") return false;
  if (message.metadata?.pendingAction) return false;
  if (message.metadata?.cards && message.metadata.cards.length > 0) return false;

  const text = message.content.trim();
  if (!text) return false;

  // Never truncate questions or confirmations
  if (text.includes("?") || text.includes("¿")) return false;

  // Never truncate notices/warnings
  if (NOTICE_OR_WARNING_RE.test(text)) return false;

  // Never truncate any reply containing monetary amounts
  if (/\$|US\$|\b(?:ARS|USD|pesos?|d[oó]lar(?:es)?)\b/i.test(text)) return false;
  if (extractAmountsFromText(text).length > 0) return false;

  const lines = text.split("\n");
  return text.length > TRUNCATE_MAX_CHARS || lines.length > TRUNCATE_MAX_LINES;
}

const EXTRA_MOVEMENT_INFO_RE = /\b(?:aviso|error|no\s+pude|ya\s+estaba\s+registrad|cotizaci[oó]n|habitual|duplicad)\b/i;

/**
 * Returns the compact display text for an assistant message inside the quick box
 * WITHOUT altering stored text.
 * - If a single movement card already contains all details (no questions, warnings,
 *   multiline notices, or extra amounts like FX conversion), collapses to a short phrase.
 * - For other cards, omits `- ...` bullet lines already rendered in the card.
 * - Notices, questions, and amounts not in the card are always preserved in full.
 */
export function quickBoxDisplayReply(message: QuickBoxMessage | null | undefined): string {
  if (!message || message.role !== "assistant") return "";
  const content = message.content.trim();
  if (!content) return "";

  const cards = message.metadata?.cards ?? [];
  if (cards.length === 0) return content;

  if (cards.length === 1 && cards[0].type === "movement") {
    const card = cards[0];
    const hasPending = Boolean(message.metadata?.pendingAction);
    const hasQuestion = content.includes("?") || content.includes("¿");
    const hasNoticeOrExtra = EXTRA_MOVEMENT_INFO_RE.test(content) || content.includes("\n");
    if (!hasPending && !hasQuestion && !hasNoticeOrExtra) {
      let cardCents: bigint | null = null;
      try {
        cardCents = decimalToCents(card.amount);
      } catch {
        cardCents = null;
      }
      const amountsInText = extractAmountsFromText(content);
      const hasOtherAmount =
        cardCents !== null &&
        amountsInText.some((a) => a.cents !== cardCents || (a.currency !== null && a.currency !== card.currency));
      if (!hasOtherAmount) {
        const isUpdate =
          Boolean(message.metadata?.updatedTransactionId) || /^correg[ií]\b/i.test(content);
        return isUpdate ? "Listo, lo corregí." : "Listo, lo anoté.";
      }
    }
    return content;
  }

  // Other card types: remove `- ` bullet lines duplicated by the card, keeping all totals/notices/questions.
  const filtered = content.split("\n").filter((line) => !line.trimStart().startsWith("- "));
  const joined = filtered.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return joined || content;
}

export function truncateQuickReplyText(text: string): string {
  const lines = text.trim().split("\n");
  const clippedLines = lines.slice(0, TRUNCATE_MAX_LINES).join("\n");
  if (clippedLines.length <= TRUNCATE_MAX_CHARS) {
    return lines.length > TRUNCATE_MAX_LINES ? `${clippedLines.trimEnd()}…` : clippedLines;
  }
  return `${clippedLines.slice(0, TRUNCATE_MAX_CHARS).trimEnd()}…`;
}

/**
 * Selects what the quick box displays for the current opening:
 * - Clean on open (no history, no counter) unless there is an active pendingAction from before.
 * - If a pendingAction exists before any new turn in this opening, shows ONLY that pending question.
 * - Once the user interacts in this opening, shows ONLY the latest exchange (replacing the previous one).
 */
export function selectQuickBoxView(
  messages: readonly QuickBoxMessage[],
  sessionStartIndex: number,
  optimisticMsg: QuickBoxMessage | null,
): QuickBoxView {
  const safeStart = Math.max(0, Math.min(sessionStartIndex, messages.length));

  if (optimisticMsg) {
    return {
      mode: "exchange",
      userMessage: optimisticMsg,
      assistantMessage: null,
      canTruncate: false,
      truncatedText: null,
    };
  }

  const sessionMessages = messages.slice(safeStart);
  if (sessionMessages.length > 0) {
    const last = sessionMessages[sessionMessages.length - 1];
    if (last.role === "assistant") {
      const prev = sessionMessages.length >= 2 ? sessionMessages[sessionMessages.length - 2] : null;
      const userMessage = prev && prev.role === "user" ? prev : null;
      const truncatable = canTruncateQuickReply(last);
      return {
        mode: "exchange",
        userMessage,
        assistantMessage: last,
        canTruncate: truncatable,
        truncatedText: truncatable ? truncateQuickReplyText(last.content) : null,
      };
    }
    return {
      mode: "exchange",
      userMessage: last,
      assistantMessage: null,
      canTruncate: false,
      truncatedText: null,
    };
  }

  // Fresh open: check if the last historical message has an active pendingAction
  const lastOverall = messages.length > 0 ? messages[messages.length - 1] : null;
  if (lastOverall && lastOverall.role === "assistant" && lastOverall.metadata?.pendingAction) {
    return {
      mode: "pending_only",
      userMessage: null,
      assistantMessage: lastOverall,
      canTruncate: false,
      truncatedText: null,
    };
  }

  return {
    mode: "empty",
    userMessage: null,
    assistantMessage: null,
    canTruncate: false,
    truncatedText: null,
  };
}
