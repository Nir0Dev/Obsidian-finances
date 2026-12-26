import type { Account } from "../accounts/accounts.ts";
import { decimalToCents } from "../../lib/money.ts";
import { extractAmountsFromText, readRemainingBalance, type ParsedAmountCandidate } from "./amounts.ts";
import type { AccountChoiceCard } from "./cards.ts";
import { formatChatMoney } from "./replies.ts";
import { foldText, stripAccountNames } from "./resolve.ts";

/** Words that only accompany an answer such as "y fueron 3.000 pesos" or "pagué con naranja". */
const ANSWER_WORDS = new Set(
  ("y e o ah eh ok bueno perdon si no fue fueron eran era es son sale salio costo costaron pague pago pagado gaste gasto gastado " +
    "cobre ingreso ingresaron use usando con desde en de del por a al la el lo los las un una mi mis total importe monto exacto " +
    "exactos me quedo quedaron queda quedan saldo cuenta tarjeta billetera banco peso pesos ars dolar dolares usd centavo centavos").split(" "),
);

const QUESTION = /\?|¿|\b(cuant[oa]s?|cual(es)?|mostra\w*|mostre\w*|deshace\w*|borra\w*|corregi\w*|consulta\w*|saldos?)\b/;

/** Whether the user's own words say income or expense; null when they do not, or say both. */
export function readStatedKind(text: string, isAnswer = false): "income" | "expense" | null {
  const folded = foldText(text).replace(/\bno\s+(?:(?:es|era|fue)\s+)?(?:un\s+)?(?:gasto|ingreso)\b/g, " ");
  const income = isAnswer
    ? /\b(?:ingresos?|ingresaron|cobre|me (?:pagaron|depositaron|transfirieron))\b/
    : /\bingreso\s+(?:de|por)\s+(?:\$|u\$s|us\$|usd|\d)|\b(?:es|fue|registra|anota|agrega|carga)\s+un\s+ingreso\b|\b(?:ingresaron|cobre|me (?:pagaron|depositaron|transfirieron))\b/;
  const expense = /\b(?:gast(?:o|e|os|amos)|pague|pagamos|compre|compramos)\b/;
  const isIncome = income.test(folded);
  return isIncome === expense.test(folded) ? null : isIncome ? "income" : "expense";
}

export type PendingAnswer = {
  isQuestion: boolean;
  amounts: ParsedAmountCandidate[];
  /** The figure is what was left in the account, as in "me quedaron 4.500". */
  isRemaining: boolean;
  /** The message holds nothing besides an amount, an account and connecting words. */
  isBare: boolean;
  /** Currency named anywhere in the answer, as in "ARQ (USD)". */
  currency: "ARS" | "USD" | null;
};

/** Reads an answer to "which account?" or "how much?" without asking the model. */
export function readPendingAnswer(text: string, accounts: Account[]): PendingAnswer {
  const folded = foldText(text);
  // Account names go first: the digits of "Visa 1234" are not an amount.
  let rest = stripAccountNames(folded, accounts);
  const amounts = extractAmountsFromText(rest);
  for (const amount of amounts) rest = rest.replace(amount.raw, " ");
  const isRemaining = amounts.length === 1 && readRemainingBalance(folded) !== null;
  const words = rest.split(/[^a-z0-9ñ]+/).filter(Boolean);
  const usd = /\b(usd|dolar|dolares)\b|u\$s|us\$|u\$d/.test(folded);
  const ars = /\b(ars|peso|pesos)\b/.test(folded);
  return {
    isQuestion: QUESTION.test(isRemaining ? folded.replace(/\bsaldo\b/g, " ") : folded),
    amounts,
    isRemaining,
    isBare: words.every((word) => ANSWER_WORDS.has(word)),
    currency: usd === ars ? null : usd ? "USD" : "ARS",
  };
}

/** Question plus the tappable options, with the accounts in the movement's currency first. */
export function askForAccount(
  draft: { kind: "income" | "expense"; amount: string; currency?: "ARS" | "USD" | null; isRemaining?: boolean },
  accounts: Account[],
  question = "¿Con qué cuenta lo registro?",
): { reply: string; cards: AccountChoiceCard[] } {
  const money = formatChatMoney(decimalToCents(draft.amount), draft.currency ?? "ARS");
  // Without a stated currency the symbol would be a guess: the account decides it.
  const amount = draft.currency ? money : money.replace(/^\$\s*/, "");
  const first = accounts.filter((a) => a.currency_code === draft.currency);
  const others = accounts.filter((a) => a.currency_code !== draft.currency);
  return {
    reply: draft.isRemaining
      ? `Te quedaron ${amount}. ¿En qué cuenta?`
      : `Tengo el ${draft.kind === "income" ? "ingreso" : "gasto"} de ${amount}. ${question}`,
    cards: [
      {
        type: "account_choice",
        rows: [...first, ...others].map((a) => ({
          accountId: a.id,
          name: a.name,
          currency: a.currency_code,
          kind: a.kind,
          icon: a.icon ?? null,
          iconColor: a.icon_color ?? null,
        })),
      },
    ],
  };
}
