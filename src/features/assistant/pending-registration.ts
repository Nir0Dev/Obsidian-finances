import type { Account } from "../accounts/accounts.ts";
import { decimalToCents } from "../../lib/money.ts";
import { extractAmountsFromText, type ParsedAmountCandidate } from "./amounts.ts";
import type { AccountChoiceCard } from "./cards.ts";
import { formatChatMoney } from "./replies.ts";
import { foldText, stripAccountNames } from "./resolve.ts";

/** Words that only accompany an answer such as "y fueron 3.000 pesos" or "pagué con naranja". */
const ANSWER_WORDS = new Set(
  ("y e o ah eh ok bueno perdon si no fue fueron eran era es son sale salio costo costaron pague pago pagado gaste gasto gastado " +
    "cobre ingreso ingresaron use usando con desde en de del por a al la el lo los las un una mi mis total importe monto exacto " +
    "exactos cuenta tarjeta billetera banco peso pesos ars dolar dolares usd centavo centavos").split(" "),
);

const QUESTION = /\?|¿|\b(cuant[oa]s?|cual(es)?|mostra\w*|mostre\w*|deshace\w*|borra\w*|corregi\w*|consulta\w*|saldos?)\b/;

export type PendingAnswer = {
  isQuestion: boolean;
  amounts: ParsedAmountCandidate[];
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
  const words = rest.split(/[^a-z0-9ñ]+/).filter(Boolean);
  const usd = /\b(usd|dolar|dolares)\b|u\$s|us\$|u\$d/.test(folded);
  const ars = /\b(ars|peso|pesos)\b/.test(folded);
  return {
    isQuestion: QUESTION.test(folded),
    amounts,
    isBare: words.every((word) => ANSWER_WORDS.has(word)),
    currency: usd === ars ? null : usd ? "USD" : "ARS",
  };
}

/** Question plus the tappable options, with the accounts in the movement's currency first. */
export function askForAccount(
  draft: { kind: "income" | "expense"; amount: string; currency?: "ARS" | "USD" | null },
  accounts: Account[],
  question = "¿Con qué cuenta lo registro?",
): { reply: string; cards: AccountChoiceCard[] } {
  const money = formatChatMoney(decimalToCents(draft.amount), draft.currency ?? "ARS");
  // Without a stated currency the symbol would be a guess: the account decides it.
  const amount = draft.currency ? money : money.replace(/^\$\s*/, "");
  const first = accounts.filter((a) => a.currency_code === draft.currency);
  const others = accounts.filter((a) => a.currency_code !== draft.currency);
  return {
    reply: `Tengo el ${draft.kind === "income" ? "ingreso" : "gasto"} de ${amount}. ${question}`,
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
