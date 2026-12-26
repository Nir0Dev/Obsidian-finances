import { centsToDecimal, decimalToCents } from "../../lib/money.ts";

export type Currency = "ARS" | "USD";

export type MovementCard = {
  type: "movement";
  transactionId: string;
  kind: "expense" | "income";
  amount: string;
  currency: Currency;
  accountId: string | null;
  accountName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  dateISO: string;
  note: string | null;
};

export type BalancesCard = {
  type: "balances";
  rows: { accountId: string; name: string; currency: Currency; balance: string }[];
};

export type AggregateCard = {
  type: "aggregate";
  measure: string;
  kind: string;
  groupBy: string;
  rows: { label: string | null; currency: Currency; value: string; count: number }[];
};

export type MovementsCard = {
  type: "movements";
  rows: {
    transactionId: string;
    kind: string;
    amount: string;
    currency: Currency;
    categoryName: string | null;
    accountName: string | null;
    dateISO: string;
    note: string | null;
  }[];
};

export type CreditCardsCard = {
  type: "credit_cards";
  rows: {
    name: string;
    currency: Currency;
    used: string;
    limit: string | null;
    available: string | null;
    closingDateISO: string | null;
    dueDateISO: string | null;
  }[];
};

export type FixedExpensesCard = {
  type: "fixed_expenses";
  rows: { name: string; currency: Currency; amount: string; dueDateISO: string; overdue: boolean }[];
};

export type GoalsCard = {
  type: "goals";
  rows: { name: string; currency: Currency; saved: string; target: string; percent: number }[];
};

/** Options for "which account?": only the message still waiting for an answer shows them. */
export type AccountChoiceCard = {
  type: "account_choice";
  rows: {
    accountId: string;
    name: string;
    currency: Currency;
    kind: string;
    icon: string | null;
    iconColor: string | null;
  }[];
};

export type AssistantCard =
  | MovementCard
  | BalancesCard
  | AggregateCard
  | MovementsCard
  | CreditCardsCard
  | FixedExpensesCard
  | GoalsCard
  | AccountChoiceCard;

const DECIMAL_RE = /^-?\d+\.\d{2}$/;
const NON_NEGATIVE_DECIMAL_RE = /^\d+\.\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isCurrency(value: unknown): value is Currency {
  return value === "ARS" || value === "USD";
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isDecimalString(value: unknown): value is string {
  return typeof value === "string" && DECIMAL_RE.test(value);
}

function isNonNegativeDecimalString(value: unknown): value is string {
  return typeof value === "string" && NON_NEGATIVE_DECIMAL_RE.test(value);
}

export function toCardDecimal(value: string | bigint): string {
  if (typeof value === "bigint") return centsToDecimal(value);
  return centsToDecimal(decimalToCents(value));
}

export function parseAssistantCard(value: unknown): AssistantCard | null {
  try {
    if (!isRecord(value) || typeof value.type !== "string") return null;

    switch (value.type) {
      case "movement": {
        if (
          !isNonEmptyString(value.transactionId) ||
          (value.kind !== "expense" && value.kind !== "income") ||
          !isNonNegativeDecimalString(value.amount) ||
          !isCurrency(value.currency) ||
          !isNullableString(value.accountId) ||
          !isNullableString(value.accountName) ||
          !isNullableString(value.categoryId) ||
          !isNullableString(value.categoryName) ||
          !isNonEmptyString(value.dateISO) ||
          !isNullableString(value.note)
        ) {
          return null;
        }
        return {
          type: "movement",
          transactionId: value.transactionId,
          kind: value.kind,
          amount: value.amount,
          currency: value.currency,
          accountId: value.accountId,
          accountName: value.accountName,
          categoryId: value.categoryId,
          categoryName: value.categoryName,
          dateISO: value.dateISO,
          note: value.note,
        };
      }

      case "balances": {
        if (!Array.isArray(value.rows)) return null;
        const rows: BalancesCard["rows"] = [];
        for (const item of value.rows) {
          if (
            !isRecord(item) ||
            !isNonEmptyString(item.accountId) ||
            !isNonEmptyString(item.name) ||
            !isCurrency(item.currency) ||
            !isDecimalString(item.balance)
          ) {
            return null;
          }
          rows.push({
            accountId: item.accountId,
            name: item.name,
            currency: item.currency,
            balance: item.balance,
          });
        }
        return { type: "balances", rows };
      }

      case "aggregate": {
        if (
          !isNonEmptyString(value.measure) ||
          !isNonEmptyString(value.kind) ||
          !isNonEmptyString(value.groupBy) ||
          !Array.isArray(value.rows)
        ) {
          return null;
        }
        const rows: AggregateCard["rows"] = [];
        for (const item of value.rows) {
          if (
            !isRecord(item) ||
            !isNullableString(item.label) ||
            !isCurrency(item.currency) ||
            !isDecimalString(item.value) ||
            typeof item.count !== "number" ||
            !Number.isInteger(item.count) ||
            item.count < 0
          ) {
            return null;
          }
          rows.push({
            label: item.label,
            currency: item.currency,
            value: item.value,
            count: item.count,
          });
        }
        return {
          type: "aggregate",
          measure: value.measure,
          kind: value.kind,
          groupBy: value.groupBy,
          rows,
        };
      }

      case "movements": {
        if (!Array.isArray(value.rows)) return null;
        const rows: MovementsCard["rows"] = [];
        for (const item of value.rows) {
          if (
            !isRecord(item) ||
            !isNonEmptyString(item.transactionId) ||
            !isNonEmptyString(item.kind) ||
            !isNonNegativeDecimalString(item.amount) ||
            !isCurrency(item.currency) ||
            !isNullableString(item.categoryName) ||
            !isNullableString(item.accountName) ||
            !isNonEmptyString(item.dateISO) ||
            !isNullableString(item.note)
          ) {
            return null;
          }
          rows.push({
            transactionId: item.transactionId,
            kind: item.kind,
            amount: item.amount,
            currency: item.currency,
            categoryName: item.categoryName,
            accountName: item.accountName,
            dateISO: item.dateISO,
            note: item.note,
          });
        }
        return { type: "movements", rows };
      }

      case "credit_cards": {
        if (!Array.isArray(value.rows)) return null;
        const rows: CreditCardsCard["rows"] = [];
        for (const item of value.rows) {
          if (
            !isRecord(item) ||
            !isNonEmptyString(item.name) ||
            !isCurrency(item.currency) ||
            !isNonNegativeDecimalString(item.used) ||
            (item.limit !== null && !isNonNegativeDecimalString(item.limit)) ||
            (item.available !== null && !isDecimalString(item.available)) ||
            !isNullableString(item.closingDateISO) ||
            !isNullableString(item.dueDateISO)
          ) {
            return null;
          }
          rows.push({
            name: item.name,
            currency: item.currency,
            used: item.used,
            limit: item.limit,
            available: item.available,
            closingDateISO: item.closingDateISO,
            dueDateISO: item.dueDateISO,
          });
        }
        return { type: "credit_cards", rows };
      }

      case "fixed_expenses": {
        if (!Array.isArray(value.rows)) return null;
        const rows: FixedExpensesCard["rows"] = [];
        for (const item of value.rows) {
          if (
            !isRecord(item) ||
            !isNonEmptyString(item.name) ||
            !isCurrency(item.currency) ||
            !isNonNegativeDecimalString(item.amount) ||
            !isNonEmptyString(item.dueDateISO) ||
            typeof item.overdue !== "boolean"
          ) {
            return null;
          }
          rows.push({
            name: item.name,
            currency: item.currency,
            amount: item.amount,
            dueDateISO: item.dueDateISO,
            overdue: item.overdue,
          });
        }
        return { type: "fixed_expenses", rows };
      }

      case "goals": {
        if (!Array.isArray(value.rows)) return null;
        const rows: GoalsCard["rows"] = [];
        for (const item of value.rows) {
          if (
            !isRecord(item) ||
            !isNonEmptyString(item.name) ||
            !isCurrency(item.currency) ||
            !isNonNegativeDecimalString(item.saved) ||
            !isNonNegativeDecimalString(item.target) ||
            typeof item.percent !== "number" ||
            !Number.isFinite(item.percent) ||
            item.percent < 0
          ) {
            return null;
          }
          rows.push({
            name: item.name,
            currency: item.currency,
            saved: item.saved,
            target: item.target,
            percent: item.percent,
          });
        }
        return { type: "goals", rows };
      }

      case "account_choice": {
        if (!Array.isArray(value.rows)) return null;
        const rows: AccountChoiceCard["rows"] = [];
        for (const item of value.rows) {
          if (
            !isRecord(item) ||
            !isNonEmptyString(item.accountId) ||
            !isNonEmptyString(item.name) ||
            !isCurrency(item.currency) ||
            !isNonEmptyString(item.kind) ||
            !isNullableString(item.icon) ||
            !isNullableString(item.iconColor)
          ) {
            return null;
          }
          rows.push({
            accountId: item.accountId,
            name: item.name,
            currency: item.currency,
            kind: item.kind,
            icon: item.icon,
            iconColor: item.iconColor,
          });
        }
        return { type: "account_choice", rows };
      }

      default:
        return null;
    }
  } catch {
    return null;
  }
}

export function parseAssistantCards(value: unknown): AssistantCard[] {
  if (!Array.isArray(value)) return [];
  const parsed: AssistantCard[] = [];
  for (const item of value) {
    const card = parseAssistantCard(item);
    if (card) parsed.push(card);
  }
  return parsed;
}
