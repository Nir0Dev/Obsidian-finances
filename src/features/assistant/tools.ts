import { askForAccount, readStatedKind } from "./pending-registration.ts";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listOwnAccounts, type Account } from "../accounts/accounts.ts";
import { listOwnCategories, type Category } from "../categories/categories.ts";
import { cardUsage } from "../credit-cards/domain.ts";
import { listCreditCardData } from "../credit-cards/repository.ts";
import { convertCents, dollarTypes } from "../exchange/exchange.ts";
import {
  convertMovementAmount,
  createOwnTransaction,
  deleteOwnTransaction,
  spendableBalance,
  TransactionDataError,
  transactionErrorMessage,
  updateOwnTransaction,
  type ConversionQuote,
} from "../movements/transactions/transactions.ts";
import {
  buildMovementHistory,
  filterMovementHistory,
  listMovementHistory,
} from "../movements/transactions/movement-history.ts";
import { dashboardMonth } from "../overview/dashboard-month.ts";
import { listFixedExpenses, listGoals, localDay } from "../planning/planning.ts";
import { centsToDecimal, decimalToCents } from "../../lib/money.ts";
import { extractAmountsFromText, readRemainingBalance, verifyModelAmount } from "./amounts.ts";
import {
  toCardDecimal,
  type AggregateCard,
  type AssistantCard,
  type BalancesCard,
  type CreditCardsCard,
  type FixedExpensesCard,
  type GoalsCard,
  type MovementCard,
  type MovementsCard,
} from "./cards.ts";
import { formatPgVector, syncUserEmbeddings } from "./embeddings.ts";
import {
  listAssistantMemories,
  normalizeMemoryKey,
  normalizeMemoryLabel,
  saveCategoryRuleMemory,
  saveConceptChoiceMemories,
  saveDefaultAccountMemory,
  type AssistantMemory,
  type CategoryRuleMemory,
  type ConceptChoiceMemory,
  type DefaultAccountMemory,
} from "./memories.ts";
import type { OpenRouterClient, ToolDefinition } from "./openrouter.ts";
import {
  formatAggregateReply,
  formatChatMoney,
  type AggregateFilters,
  type AggregateReplyOptions,
  formatBalancesReply,
  formatCardsReply,
  formatConceptConfirmationReply,
  formatFixedExpensesReply,
  formatGoalsReply,
  formatSearchMovementsReply,
  formatTransactionCreatedReply,
  formatTransactionDeletedReply,
  formatTransactionUpdatedReply,
  type AggregateRow,
  type BalanceRow,
  type CardSummaryItem,
  type MovementSummaryItem,
} from "./replies.ts";
import {
  containsWholePhrase,
  currencyOfNamedAccount,
  findPotentialDuplicate,
  foldText,
  isWithin24Hours,
  mentionsUnmatchedAccount,
  parseStrictDateISO,
  resolveAccount,
  resolveCategory,
} from "./resolve.ts";

export const SEMANTIC_SEARCH_MAX = 50;
export const CONCEPT_CONFIRM_MAX = 100;
export const SEMANTIC_MIN_SIMILARITY = 0.50;
// Below this, unrelated notes score as high as related ones, so the user decides.
export const SEMANTIC_CLEAR_SIMILARITY = 0.56;

export const ALLOWED_MEASURES = ["suma", "promedio", "cantidad", "maximo", "minimo"] as const;
export const ALLOWED_GROUP_BY = ["ninguno", "dia", "mes", "categoria", "cuenta"] as const;
export const ALLOWED_KINDS = ["expense", "income"] as const;
export const ALLOWED_CURRENCIES = ["ARS", "USD"] as const;

export type AllowedMeasure = (typeof ALLOWED_MEASURES)[number];
export type AllowedGroupBy = (typeof ALLOWED_GROUP_BY)[number];

export type AssistantOperationRecord = {
  request_id: string;
  transaction_id: string;
  created_at: string;
};

type SuggestedQuery = {
  mode: "by_category" | "previous_month";
  kind: "expense" | "income";
  from: string | null;
  to: string | null;
  categoryIds: string[];
  accountIds: string[];
  currency: "ARS" | "USD" | null;
};

export type OfferMemoryPayload =
  | {
      kind: "category_rule";
      merchantLabel: string;
      txKind: "expense" | "income";
      categoryId: string;
      categoryName: string;
    }
  | {
      kind: "concept_choice";
      conceptLabel: string;
      choices: Array<{ transactionId: string; included: boolean }>;
    };

export type PendingAssistantAction =
  | { type: "suggested_query"; actionId: string; query: SuggestedQuery }
  | { type: "offer_memory"; actionId: string; memory: OfferMemoryPayload }
  | {
      type: "complete_registration";
      actionId: string;
      draft: {
        kind: "income" | "expense";
        amount: string;
        currency?: "ARS" | "USD" | null;
        categoryHint?: string | null;
        dateISO: string;
        note: string | null;
        originalUserText: string;
        /** Account already settled when only the amount, the kind or another account can fix the movement. */
        accountId?: string;
        /** `amount` is what was left in the account, not what was spent. */
        isRemaining?: boolean;
      };
      candidateAccountIds: string[];
    }
  | {
      /** The movement was understood but its amount is missing. */
      type: "complete_amount";
      actionId: string;
      args: { tipo: "income" | "expense"; categoria?: string; cuenta?: string; moneda?: string; fecha?: string; nota?: string };
      originalUserText: string;
    }
  | {
      type: "confirm_duplicate";
      actionId: string;
      draft: {
        kind: "income" | "expense";
        amount: string;
        accountId: string;
        accountName: string;
        categoryId: string;
        categoryName: string;
        dateISO: string;
        note: string | null;
        currency: "ARS" | "USD";
      };
    }
  | {
      type: "confirm_concept_aggregate";
      actionId: string;
      concept: string;
      transactionIds: string[];
      doubtfulIds?: string[];
      measure: AllowedMeasure;
      kind: "expense" | "income";
      groupBy: AllowedGroupBy;
      from: string | null;
      to: string | null;
      currency: "ARS" | "USD" | null;
      periodLabel: string | null;
      appliedFilters?: AggregateFilters | string[];
    }
  | {
      type: "confirm_undo";
      actionId: string;
      transactionId: string;
      kind: string;
      amount: string;
      currency: string;
      accountName: string | null;
      note: string | null;
      dateISO: string;
    };

export type ToolExecutionContext = {
  client: SupabaseClient;
  userId: string;
  requestId: string;
  now: Date;
  userTexts: string[];
  recentUserTexts?: string[];
  memories?: AssistantMemory[];
  aiClient?: OpenRouterClient;
  resolveQuote?: () => Promise<ConversionQuote | null>;
  recordOperation?: (transactionId: string) => Promise<void>;
  findOperation?: (transactionId?: string) => Promise<AssistantOperationRecord | null>;
  lastToolCalled?: string | null;
  syncEmbeddings?: boolean;
};

export type ToolExecutionResult = {
  reply: string;
  dataText: string;
  cards?: AssistantCard[];
  isEmpty?: boolean;
  verificationText?: string;
  aggregate?: { key: string; rows: AggregateRow[]; options: AggregateReplyOptions };
  createdTransactionId?: string;
  updatedTransactionId?: string;
  deletedTransactionId?: string;
  pendingAction?: PendingAssistantAction | null;
  suggestedQuery?: { query: SuggestedQuery; question: string };
  embeddingTokens?: number;
  embeddingCostUsd?: number;
  didMutate?: boolean;
  didChangeMemories?: boolean;
};

export const ASSISTANT_TOOLS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "consultar_saldos",
      description:
        "Consulta los saldos actuales de todas las cuentas del usuario o de una cuenta específica. Usala para preguntas como 'cuánta plata tengo', 'mi saldo', 'saldo de Mercado Pago'.",
      parameters: {
        type: "object",
        properties: {
          cuenta: {
            type: "string",
            description: "Nombre opcional de la cuenta a consultar.",
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "calcular",
      description:
        "Calcula sumas, promedios, cantidades, máximos o mínimos sobre ingresos o gastos usando SQL exacto. Usala SIEMPRE para totales, promedios, máximos, mínimos o comparaciones por mes, categoría, cuenta o moneda. Si el usuario pide por un concepto que no es una categoría exacta (ej. 'salidas con amigos'), pasalo en 'concepto'.",
      parameters: {
        type: "object",
        properties: {
          medida: {
            type: "string",
            enum: ["suma", "promedio", "cantidad", "maximo", "minimo"],
          },
          tipo: {
            type: "string",
            enum: ["expense", "income"],
          },
          mes: {
            type: "string",
            description: "Mes en formato YYYY-MM (ej. '2026-11').",
          },
          desde: {
            type: "string",
            description: "Fecha inicio YYYY-MM-DD (inclusive).",
          },
          hasta: {
            type: "string",
            description: "Fecha fin YYYY-MM-DD (inclusive).",
          },
          categorias: {
            type: "array",
            items: { type: "string" },
            description: "Lista de nombres exactos de categorías existentes.",
          },
          cuentas: {
            type: "array",
            items: { type: "string" },
            description: "Lista de nombres de cuentas existentes.",
          },
          moneda: {
            type: "string",
            enum: ["ARS", "USD"],
          },
          texto_nota: {
            type: "string",
            description: "Texto exacto a buscar en la nota del movimiento.",
          },
          concepto: {
            type: "string",
            description: "Concepto semántico cuando no corresponde a una categoría exacta (ej. 'salidas con amigos').",
          },
          agrupar_por: {
            type: "string",
            enum: ["ninguno", "dia", "mes", "categoria", "cuenta"],
          },
        },
        required: ["medida", "tipo"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "buscar_movimientos",
      description:
        "Busca y lista movimientos (sin sumar) filtrando por texto/concepto, tipo, mes, fechas, categoría o cuenta.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Texto o concepto a buscar." },
          tipo: { type: "string", enum: ["expense", "income", "transfer"] },
          mes: { type: "string", description: "Mes YYYY-MM." },
          desde: { type: "string", description: "Fecha inicio YYYY-MM-DD." },
          hasta: { type: "string", description: "Fecha fin YYYY-MM-DD." },
          categoria: { type: "string" },
          cuenta: { type: "string" },
          limite: { type: "integer", minimum: 1, maximum: 50 },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "consultar_tarjetas",
      description: "Consulta deuda actual, límite, disponible y próximo vencimiento de las tarjetas de crédito.",
      parameters: {
        type: "object",
        properties: {
          cuenta: { type: "string", description: "Nombre opcional de la tarjeta." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "consultar_vencimientos",
      description: "Consulta gastos fijos, próximos vencimientos y vencidos.",
      parameters: {
        type: "object",
        properties: {
          solo_pendientes: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "consultar_objetivos",
      description: "Consulta el avance de los objetivos de ahorro, opcionalmente filtrando por nombre o concepto.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Nombre o concepto del objetivo (ej. 'viaje')." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "registrar_movimiento",
      description:
        "Registra un gasto o ingreso en una cuenta existente. Usala cuando el usuario informa un gasto o ingreso realizado (ej. 'gasté 5000 en café con Mercado Pago', 'cobré 200 mil en Banco Galicia'). NO la uses para cuotas ni pagos de gastos fijos.",
      parameters: {
        type: "object",
        properties: {
          tipo: { type: "string", enum: ["expense", "income"] },
          importe: { type: "string", description: "Importe numérico exacto mencionado por el usuario, sin símbolo de moneda. Pasá 0 si no lo dijo o si solo dijo cuánto le quedó en la cuenta." },
          cuenta: { type: "string", description: "Nombre de la cuenta solo si el usuario la mencionó explícitamente." },
          categoria: { type: "string", description: "Nombre de una categoría existente del usuario." },
          moneda: { type: "string", enum: ["ARS", "USD"] },
          fecha: { type: "string", description: "Fecha YYYY-MM-DD si el usuario mencionó una fecha (si no, omitir para usar hoy)." },
          nota: { type: "string", description: "Descripción breve del movimiento, sin importes ni saldos." },
        },
        required: ["tipo", "importe"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "corregir_movimiento",
      description:
        "Corrige un movimiento creado por el asistente en las últimas 24 horas (gasto o ingreso, importe, moneda, cuenta, categoría, fecha o nota).",
      parameters: {
        type: "object",
        properties: {
          transaction_id: { type: "string", description: "UUID opcional del movimiento. Si se omite, usa el último creado por el asistente." },
          tipo: { type: "string", enum: ["expense", "income"], description: "Solo si el usuario aclara que era un gasto o un ingreso." },
          importe: { type: "string" },
          moneda: { type: "string", enum: ["ARS", "USD"] },
          cuenta: { type: "string" },
          categoria: { type: "string" },
          fecha: { type: "string" },
          nota: { type: "string" },
          comercio: {
            type: "string",
            description: "Nombre del comercio o lugar si el usuario cambió la categoría (solo si aparece en la nota o mensajes recientes).",
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "recordar_cuenta_habitual",
      description:
        "Guarda una cuenta existente como cuenta habitual del usuario para su moneda cuando el usuario lo pide explícitamente (ej. 'usá siempre Mercado Pago', 'mi cuenta habitual en dólares es Billetera Dólar').",
      parameters: {
        type: "object",
        properties: {
          cuenta: {
            type: "string",
            description: "Nombre de la cuenta que mencionó el usuario en el mensaje actual.",
          },
        },
        required: ["cuenta"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "deshacer_movimiento",
      description: "Elimina/deshace un movimiento creado por el asistente en las últimas 24 horas.",
      parameters: {
        type: "object",
        properties: {
          transaction_id: { type: "string", description: "UUID opcional del movimiento a deshacer." },
        },
        additionalProperties: false,
      },
    },
  },
];

function nextDayISO(dateISO: string): string {
  const d = new Date(`${dateISO}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function isValidCalendarISO(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const parsed = new Date(`${iso}T12:00:00Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === iso;
}

type StrictRangeResult =
  | { ok: true; from: string | null; to: string | null; label: string | null }
  | { ok: false; error: string };

function buildStrictDateRange(
  mes: unknown,
  desde: unknown,
  hasta: unknown,
  now: Date,
): StrictRangeResult {
  if (mes !== undefined && mes !== null && String(mes).trim() !== "") {
    const rawMes = String(mes).trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(rawMes)) {
      return { ok: false, error: `El mes «${rawMes}» no es válido. Usá el formato AAAA-MM (por ejemplo, 2026-12).` };
    }
    const m = dashboardMonth(rawMes, now);
    return { ok: true, from: m.from, to: m.to, label: m.label };
  }

  let fromISO: string | null = null;
  let toISO: string | null = null;

  if (desde !== undefined && desde !== null && String(desde).trim() !== "") {
    const rawDesde = String(desde).trim();
    if (!isValidCalendarISO(rawDesde)) {
      return { ok: false, error: `La fecha inicial «${rawDesde}» no es válida.` };
    }
    fromISO = rawDesde;
  }
  if (hasta !== undefined && hasta !== null && String(hasta).trim() !== "") {
    const rawHasta = String(hasta).trim();
    if (!isValidCalendarISO(rawHasta)) {
      return { ok: false, error: `La fecha final «${rawHasta}» no es válida.` };
    }
    toISO = rawHasta;
  }
  if (fromISO && toISO && fromISO > toISO) {
    return { ok: false, error: `El rango de fechas (${fromISO} a ${toISO}) es inválido: la fecha inicial es posterior a la final.` };
  }
  if (fromISO || toISO) {
    const from = fromISO ? `${fromISO}T00:00:00-03:00` : null;
    const to = toISO ? `${nextDayISO(toISO)}T00:00:00-03:00` : null;
    const label = fromISO && toISO ? `${fromISO} a ${toISO}` : fromISO ? `desde ${fromISO}` : `hasta ${toISO}`;
    return { ok: true, from, to, label };
  }
  return { ok: true, from: null, to: null, label: null };
}

function matchAllByName<T extends { id: string; name: string }>(
  items: T[],
  names: string[],
): { matched: T[]; missing: string[] } {
  const matched: T[] = [];
  const missing: string[] = [];
  for (const raw of names) {
    const folded = foldText(raw);
    if (!folded) continue;
    const exact = items.find((i) => foldText(i.name) === folded);
    if (exact) {
      if (!matched.some((m) => m.id === exact.id)) matched.push(exact);
      continue;
    }
    const partial = items.filter((i) => foldText(i.name).includes(folded) || folded.includes(foldText(i.name)));
    if (partial.length === 0) {
      missing.push(raw.trim());
    } else {
      for (const p of partial) {
        if (!matched.some((m) => m.id === p.id)) matched.push(p);
      }
    }
  }
  return { matched, missing };
}

type AggregateRequest = {
  measure: AllowedMeasure;
  kind: "expense" | "income";
  groupBy: AllowedGroupBy;
  from: string | null;
  to: string | null;
  categoryIds?: string[] | null;
  accountIds?: string[] | null;
  currency?: "ARS" | "USD" | null;
  noteQuery?: string | null;
  transactionIds?: string[] | null;
  periodLabel?: string | null;
  conceptLabel?: string | null;
  confirmedCount?: number | null;
  appliedFilters?: AggregateFilters | string[];
};

function formatBuenosAiresDay(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}

function buildAggregateCards(
  rows: AggregateRow[],
  params: { measure: string; kind: string; groupBy: string },
): AssistantCard[] | undefined {
  const cardRows: AggregateCard["rows"] = rows
    .filter((r) => r.currency_code === "ARS" || r.currency_code === "USD")
    .map((r) => ({
      label: r.group_label || r.group_key || null,
      currency: r.currency_code as "ARS" | "USD",
      value: toCardDecimal(r.value),
      count: Number(r.movement_count ?? 0),
    }));
  if (cardRows.length === 0) return undefined;
  return [{
    type: "aggregate",
    measure: params.measure,
    kind: params.kind,
    groupBy: params.groupBy,
    rows: cardRows,
  }];
}

function buildMovementsCards(items: MovementSummaryItem[]): AssistantCard[] | undefined {
  const cardRows: MovementsCard["rows"] = items
    .filter((item) => item.currency_code === "ARS" || item.currency_code === "USD")
    .map((item) => ({
      transactionId: item.id,
      kind: item.kind,
      amount: toCardDecimal(item.amount),
      currency: item.currency_code as "ARS" | "USD",
      categoryName: item.category_name,
      accountName: item.account_name,
      dateISO: formatBuenosAiresDay(item.occurred_at),
      note: item.note,
    }));
  return cardRows.length > 0 ? [{ type: "movements", rows: cardRows }] : undefined;
}

export async function runConfirmedAggregate(
  ctx: ToolExecutionContext,
  params: AggregateRequest,
): Promise<ToolExecutionResult> {
  const { data, error } = await ctx.client.rpc("assistant_aggregate", {
    p_measure: params.measure,
    p_kind: params.kind,
    p_from: params.from,
    p_to: params.to,
    p_category_ids: params.categoryIds && params.categoryIds.length > 0 ? params.categoryIds : null,
    p_account_ids: params.accountIds && params.accountIds.length > 0 ? params.accountIds : null,
    p_currency: params.currency ?? null,
    p_note_query: params.noteQuery ?? null,
    p_transaction_ids: params.transactionIds && params.transactionIds.length > 0 ? params.transactionIds : null,
    p_group_by: params.groupBy,
  });

  if (error) {
    return {
      reply: "No pude hacer el cálculo en este momento. Probá de nuevo en un rato.",
      dataText: "",
    };
  }

  const rows = ((data ?? []) as AggregateRow[]).map((r) => ({
    ...r,
    movement_count: Number(r.movement_count ?? 0),
    value: String(r.value ?? "0.00"),
  }));

  const options: AggregateReplyOptions = {
    measure: params.measure,
    kind: params.kind,
    groupBy: params.groupBy,
    from: params.from,
    to: params.to,
    now: ctx.now,
    requestId: ctx.requestId,
    periodLabel: params.periodLabel,
    conceptLabel: params.conceptLabel,
    confirmedCount: params.confirmedCount,
    appliedFilters: params.appliedFilters,
  };
  const reply = formatAggregateReply(rows, options);
  const key = JSON.stringify([
    params.measure, params.kind, params.groupBy, params.from, params.to,
    params.categoryIds?.slice().sort() ?? [], params.accountIds?.slice().sort() ?? [],
    params.noteQuery ?? null, params.transactionIds?.slice().sort() ?? [], params.conceptLabel ?? null,
  ]);
  const verificationText = formatAggregateReply(
    rows.map((row) => ({ ...row, group_key: null, group_label: null })),
    { measure: options.measure, kind: options.kind, groupBy: options.groupBy },
  );
  const cards = buildAggregateCards(rows, { measure: params.measure, kind: params.kind, groupBy: params.groupBy });
  return {
    reply, dataText: reply, ...(cards ? { cards } : {}), isEmpty: rows.length === 0, verificationText, aggregate: { key, rows, options },
    suggestedQuery: rows.length ? suggestAggregate(ctx.now, params) : undefined,
  };
}

function suggestAggregate(now: Date, params: AggregateRequest): ToolExecutionResult["suggestedQuery"] {
  if (params.measure !== "suma" || params.groupBy !== "ninguno" || params.noteQuery || params.conceptLabel || params.transactionIds?.length) return;
  const categoryIds = params.categoryIds ?? [];
  const current = dashboardMonth(undefined, now);
  const hasCurrentCategory = categoryIds.length === 1 && params.from === current.from && params.to === current.to;
  if (categoryIds.length > 0 && !hasCurrentCategory) return;
  return {
    query: {
      mode: hasCurrentCategory ? "previous_month" : "by_category",
      kind: params.kind,
      from: params.from,
      to: params.to,
      categoryIds,
      accountIds: params.accountIds ?? [],
      currency: params.currency ?? null,
    },
    question: hasCurrentCategory ? "¿Lo comparo con el mes pasado?" : "¿Querés que te lo separe por categoría?",
  };
}

function validSuggestionIds(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 50 && value.every((id) =>
    typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id));
}

function validSuggestionDate(date: unknown): date is string | null {
  return date === null || typeof date === "string" && /^\d{4}-\d{2}-\d{2}T00:00:00-03:00$/.test(date) &&
    isValidCalendarISO(date.slice(0, 10));
}

/** Pending message metadata can be supplied by an authenticated client. Only these read-only shapes are accepted. */
export async function runSuggestedQuery(ctx: ToolExecutionContext, query: SuggestedQuery | null | undefined): Promise<ToolExecutionResult> {
  if (!query || !ALLOWED_KINDS.includes(query.kind) ||
      !validSuggestionIds(query.categoryIds) || !validSuggestionIds(query.accountIds) ||
      !validSuggestionDate(query.from) || !validSuggestionDate(query.to) ||
      (query.currency !== null && !ALLOWED_CURRENCIES.includes(query.currency)) ||
      (query.from && query.to && query.from >= query.to) ||
      !((query.mode === "by_category" && !query.categoryIds.length) ||
        (query.mode === "previous_month" && query.categoryIds.length === 1 && query.from && query.to))) {
    return { reply: "Esa sugerencia ya no está disponible. Podés escribirme la consulta de nuevo.", dataText: "" };
  }
  const [accounts, categories] = await Promise.all([
    listOwnAccounts(ctx.client, ctx.userId),
    listOwnCategories(ctx.client, ctx.userId),
  ]);
  const names = (ids: string[], items: Array<{ id: string; name: string }>) =>
    ids.flatMap((id) => items.filter((item) => item.id === id).map((item) => item.name));
  const accountNames = names(query.accountIds, accounts);
  const categoryNames = names(query.categoryIds, categories.filter((category) => category.kind === query.kind));
  if (accountNames.length !== query.accountIds.length || categoryNames.length !== query.categoryIds.length) {
    return { reply: "La cuenta o categoría de esa sugerencia ya no está disponible.", dataText: "" };
  }
  const params: AggregateRequest = {
    measure: "suma",
    kind: query.kind,
    groupBy: query.mode === "by_category" ? "categoria" : "ninguno",
    from: query.from,
    to: query.to,
    categoryIds: query.categoryIds,
    accountIds: query.accountIds,
    currency: query.currency,
    appliedFilters: { categories: categoryNames, accounts: accountNames, currency: query.currency },
  };
  if (query.mode === "by_category") return runConfirmedAggregate(ctx, params);

  const month = query.from!.slice(0, 7);
  const original = dashboardMonth(month, ctx.now);
  if (original.from !== query.from || original.to !== query.to) {
    return { reply: "Esa comparación ya no está disponible. Podés escribirme la consulta de nuevo.", dataText: "" };
  }
  const previous = new Date(month + "-01T00:00:00Z");
  previous.setUTCMonth(previous.getUTCMonth() - 1);
  const range = dashboardMonth(previous.toISOString().slice(0, 7), ctx.now);
  const [base, earlier] = await Promise.all([
    runConfirmedAggregate(ctx, params),
    runConfirmedAggregate(ctx, { ...params, from: range.from, to: range.to }),
  ]);
  const cards = [...(base.cards ?? []), ...(earlier.cards ?? [])];
  return { reply: [base.reply, earlier.reply].join("\n"), dataText: "", ...(cards.length > 0 ? { cards } : {}) };
}

type HybridSearchRow = {
  source_type: "transaction" | "goal" | "fixed_expense";
  source_id: string;
  content_text: string;
  similarity: number;
  lexical_match: boolean;
  score: number;
};

/** Splits results into clear matches and doubtful ones; with no clear match, the best guesses are all we have. */
export function splitConceptMatches<T extends { similarity: number; lexical_match: boolean }>(
  rows: T[],
  hasRememberedClear = false,
) {
  const isClear = (row: T) => row.lexical_match || Number(row.similarity) >= SEMANTIC_CLEAR_SIMILARITY;
  const clear = rows.filter(isClear);
  if (clear.length || hasRememberedClear) {
    return { clear, doubtful: rows.filter((row) => !isClear(row)) };
  }
  return { clear: rows, doubtful: [] };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Re-validates every field of an `offer_memory` pending action on the server before writing.
 * Pending metadata in assistant_messages can be written by an authenticated client, so never trust it blindly.
 */
export async function confirmOfferMemory(
  ctx: ToolExecutionContext,
  memory: OfferMemoryPayload | null | undefined,
): Promise<ToolExecutionResult> {
  if (!memory || typeof memory !== "object") {
    return { reply: "Ese recuerdo ya no está disponible.", dataText: "" };
  }

  if (memory.kind === "category_rule") {
    const merchantKey = normalizeMemoryKey(memory.merchantLabel);
    const merchantLabel = normalizeMemoryLabel(memory.merchantLabel);
    if (
      !merchantKey ||
      !merchantLabel ||
      !ALLOWED_KINDS.includes(memory.txKind) ||
      typeof memory.categoryId !== "string" ||
      !UUID_RE.test(memory.categoryId)
    ) {
      return { reply: "Ese recuerdo ya no es válido.", dataText: "" };
    }
    const categories = await listOwnCategories(ctx.client, ctx.userId);
    const category = categories.find((c) => c.id === memory.categoryId && c.kind === memory.txKind);
    if (!category) {
      return { reply: "Esa categoría ya no está disponible para guardar el recuerdo.", dataText: "" };
    }
    const saved = await saveCategoryRuleMemory(ctx.client, ctx.userId, {
      merchantLabel,
      kind: memory.txKind,
      categoryId: category.id,
    });
    if (!saved.ok) {
      return { reply: saved.error, dataText: "" };
    }
    const reply = `Listo, lo recuerdo: «${merchantLabel}» va en ${category.name}.`;
    return { reply, dataText: reply, didChangeMemories: true };
  }

  if (memory.kind === "concept_choice") {
    const conceptKey = normalizeMemoryKey(memory.conceptLabel);
    const conceptLabel = normalizeMemoryLabel(memory.conceptLabel);
    if (!conceptKey || !conceptLabel || !Array.isArray(memory.choices) || memory.choices.length === 0 || memory.choices.length > 100) {
      return { reply: "Esa selección ya no está disponible.", dataText: "" };
    }
    const validPairs = memory.choices.filter(
      (c): c is { transactionId: string; included: boolean } =>
        Boolean(c) && typeof c.transactionId === "string" && UUID_RE.test(c.transactionId) && typeof c.included === "boolean",
    );
    if (validPairs.length === 0) {
      return { reply: "Esa selección ya no está disponible.", dataText: "" };
    }
    const txIds = [...new Set(validPairs.map((c) => c.transactionId))];
    const { data: ownedRows, error: ownedErr } = await ctx.client
      .from("transactions")
      .select("id")
      .eq("user_id", ctx.userId)
      .in("id", txIds);
    if (ownedErr) {
      return { reply: "No pude verificar los movimientos para guardar tu selección.", dataText: "" };
    }
    const ownedSet = new Set(((ownedRows ?? []) as Array<{ id: string }>).map((r) => r.id));
    const verifiedChoices = validPairs.filter((c) => ownedSet.has(c.transactionId));
    if (verifiedChoices.length === 0) {
      return { reply: "Esos movimientos ya no están disponibles para recordar.", dataText: "" };
    }
    const saved = await saveConceptChoiceMemories(ctx.client, ctx.userId, {
      conceptLabel,
      choices: verifiedChoices,
    });
    if (!saved.ok) {
      return { reply: saved.error, dataText: "" };
    }
    const reply = `Listo, guardé tu selección para «${conceptLabel}».`;
    return { reply, dataText: reply, didChangeMemories: true };
  }

  return { reply: "Ese recuerdo ya no está disponible.", dataText: "" };
}

async function runSemanticOrLexicalSearch(
  ctx: ToolExecutionContext,
  params: {
    query: string;
    sourceType: "transaction" | "goal" | "fixed_expense";
    kind?: "expense" | "income" | null;
    from?: string | null;
    to?: string | null;
    accountId?: string | null;
    limit?: number;
  },
): Promise<{
  rows: HybridSearchRow[];
  fallbackLexical: boolean;
  unindexedCount: number;
  embeddingTokens: number;
  embeddingCostUsd: number;
}> {
  let vectorParam: string | null = null;
  let fallbackLexical = false;
  let unindexedCount = 0;
  let embeddingTokens = 0;
  let embeddingCostUsd = 0;

  if (ctx.aiClient) {
    try {
      if (ctx.syncEmbeddings !== false) {
        const synced = await syncUserEmbeddings({
          client: ctx.client,
          userId: ctx.userId,
          aiClient: ctx.aiClient,
        });
        embeddingTokens += synced.tokensUsed;
        embeddingCostUsd += synced.costUsd;
        unindexedCount = synced.unindexedCount;
      }
      const queryEmb = await ctx.aiClient.embed([params.query]);
      embeddingTokens += queryEmb.usage.totalTokens;
      embeddingCostUsd += queryEmb.usage.costUsd;
      vectorParam = formatPgVector(queryEmb.vectors[0]);
    } catch {
      fallbackLexical = true;
    }
  } else {
    fallbackLexical = true;
  }

  const { data, error } = await ctx.client.rpc("assistant_search", {
    p_query_text: params.query,
    p_query_embedding: vectorParam,
    p_source_type: params.sourceType,
    p_kind: params.kind ?? null,
    p_from: params.from ?? null,
    p_to: params.to ?? null,
    p_account_id: params.accountId ?? null,
    p_min_similarity: SEMANTIC_MIN_SIMILARITY,
    p_limit: params.limit ?? SEMANTIC_SEARCH_MAX + 1,
  });

  if (error) {
    return { rows: [], fallbackLexical: true, unindexedCount, embeddingTokens, embeddingCostUsd };
  }

  return {
    rows: (data ?? []) as HybridSearchRow[],
    fallbackLexical,
    unindexedCount,
    embeddingTokens,
    embeddingCostUsd,
  };
}

export async function finalizeRegistration(
  ctx: ToolExecutionContext,
  draft: {
    kind: "income" | "expense";
    amount: string;
    account: Account;
    usedDefaultAccount?: boolean;
    category: Category;
    dateISO: string;
    note: string | null;
    currency?: "ARS" | "USD";
    /** Same account name in the other currency, used when this one cannot cover the expense. */
    sibling?: Account;
  },
  skipDuplicateCheck = false,
): Promise<ToolExecutionResult> {
  const inputCurrency = draft.currency ?? draft.account.currency_code;
  let effectiveAmount = draft.amount;
  let resolvedQuote: ConversionQuote | null = null;
  let conversionInfo: {
    originalAmount: string;
    originalCurrency: string;
    rate: string;
    dollarType: string;
  } | null = null;

  // If cross-currency (e.g. USD expense into ARS account), resolve quote ONCE so duplicate check,
  // createOwnTransaction, and reply all use the exact same converted amount and quote!
  if (inputCurrency !== draft.account.currency_code) {
    resolvedQuote = ctx.resolveQuote ? await ctx.resolveQuote() : null;
    try {
      const converted = convertMovementAmount(
        draft.amount,
        inputCurrency,
        draft.account.currency_code,
        resolvedQuote,
      );
      effectiveAmount = converted.amount;
      if (resolvedQuote) {
        conversionInfo = {
          originalAmount: draft.amount,
          originalCurrency: inputCurrency,
          rate: resolvedQuote.rate,
          dollarType: dollarTypes[resolvedQuote.type] ?? resolvedQuote.type,
        };
      }
    } catch (error) {
      const msg = transactionErrorMessage(error);
      return { reply: msg, dataText: msg, pendingAction: null };
    }
  }

  if (!skipDuplicateCheck) {
    const dup = await findPotentialDuplicate(ctx.client, ctx.userId, {
      kind: draft.kind,
      amount: effectiveAmount,
      accountId: draft.account.id,
      dateISO: draft.dateISO,
    });
    if (dup) {
      const noteInfo = dup.note ? ` («${dup.note}»)` : "";
      const reply = `Ya existe un movimiento igual hoy en ${draft.account.name} por ${formatChatMoney(decimalToCents(effectiveAmount), draft.account.currency_code)}${noteInfo}. ¿Querés registrarlo igual? Respondé «sí» para guardar o «no» para cancelar.`;
      return {
        reply,
        dataText: reply,
        pendingAction: {
          type: "confirm_duplicate",
          actionId: randomUUID(),
          draft: {
            kind: draft.kind,
            amount: draft.amount,
            accountId: draft.account.id,
            accountName: draft.account.name,
            categoryId: draft.category.id,
            categoryName: draft.category.name,
            dateISO: draft.dateISO,
            note: draft.note,
            currency: inputCurrency,
          },
        },
      };
    }
  }

  try {
    const createdId = await createOwnTransaction(
      ctx.client,
      ctx.userId,
      {
        id: ctx.requestId,
        kind: draft.kind,
        amount: draft.amount,
        account_id: draft.account.id,
        category_id: draft.category.id,
        note: draft.note,
        occurred_at: `${draft.dateISO}T12:00:00-03:00`,
        currency_code: inputCurrency,
      },
      resolvedQuote ? async () => resolvedQuote : ctx.resolveQuote,
    );
    const txId = createdId || ctx.requestId;
    let operationWarning: string | null = null;
    if (ctx.recordOperation) {
      try {
        await ctx.recordOperation(txId);
      } catch {
        operationWarning =
          "Aviso: el movimiento se guardó correctamente, pero no se pudo registrar el historial del asistente, así que no vas a poder deshacerlo ni corregirlo desde este chat.";
      }
    }
    const reply = formatTransactionCreatedReply({
      now: ctx.now,
      requestId: ctx.requestId,
      kind: draft.kind,
      amount: effectiveAmount,
      currency: draft.account.currency_code,
      accountName: draft.account.name,
      usedDefaultAccount: draft.usedDefaultAccount,
      categoryName: draft.category.name,
      dateISO: draft.dateISO,
      note: draft.note,
      conversion: conversionInfo,
      operationWarning,
    });
    const movementCard: MovementCard = {
      type: "movement",
      transactionId: txId,
      kind: draft.kind,
      amount: toCardDecimal(effectiveAmount),
      currency: draft.account.currency_code as "ARS" | "USD",
      accountId: draft.account.id,
      accountName: draft.account.name,
      categoryId: draft.category.id,
      categoryName: draft.category.name,
      dateISO: draft.dateISO,
      note: draft.note,
    };
    return { reply, dataText: reply, cards: [movementCard], createdTransactionId: txId, didMutate: true, pendingAction: null };
  } catch (error) {
    if (error instanceof TransactionDataError && error.code === "23505") {
      const reply = formatTransactionCreatedReply({
        now: ctx.now,
        requestId: ctx.requestId,
        kind: draft.kind,
        amount: effectiveAmount,
        currency: draft.account.currency_code,
        accountName: draft.account.name,
        usedDefaultAccount: draft.usedDefaultAccount,
        categoryName: draft.category.name,
        dateISO: draft.dateISO,
        note: draft.note,
        conversion: conversionInfo,
        alreadySaved: true,
      });
      const movementCard: MovementCard = {
        type: "movement",
        transactionId: ctx.requestId,
        kind: draft.kind,
        amount: toCardDecimal(effectiveAmount),
        currency: draft.account.currency_code as "ARS" | "USD",
        accountId: draft.account.id,
        accountName: draft.account.name,
        categoryId: draft.category.id,
        categoryName: draft.category.name,
        dateISO: draft.dateISO,
        note: draft.note,
      };
      return { reply, dataText: reply, cards: [movementCard], createdTransactionId: ctx.requestId, pendingAction: null };
    }
    if (error instanceof TransactionDataError && error.code === "insufficient_balance") {
      if (draft.sibling) {
        return finalizeRegistration(ctx, { ...draft, account: draft.sibling, sibling: undefined, currency: inputCurrency });
      }
      return insufficientBalanceResult(ctx, draft, effectiveAmount, conversionInfo);
    }
    const msg = transactionErrorMessage(error);
    return { reply: msg, dataText: msg, pendingAction: null };
  }
}

type RegistrationDraft = Parameters<typeof finalizeRegistration>[1];

/** Explains why the balance is not enough and keeps the movement, so the next message only fixes what failed. */
async function insufficientBalanceResult(
  ctx: ToolExecutionContext,
  draft: RegistrationDraft,
  amount: string,
  conversion: { originalAmount: string; originalCurrency: string; rate: string; dollarType: string } | null,
): Promise<ToolExecutionResult> {
  const { account } = draft;
  const [balance, accounts, balances] = await Promise.all([
    spendableBalance(ctx.client, ctx.userId, account.id).catch(() => null),
    listOwnAccounts(ctx.client, ctx.userId),
    ctx.client.rpc("assistant_balances"),
  ]);
  const needed = decimalToCents(amount);
  const balanceOf = new Map(((balances.data ?? []) as BalanceRow[]).map((row) => [row.account_id, row.balance]));
  const enough = accounts.filter(
    (a) =>
      a.id !== account.id &&
      a.currency_code === account.currency_code &&
      (a.kind === "credit" || (balanceOf.has(a.id) && decimalToCents(String(balanceOf.get(a.id))) >= needed)),
  );
  const has = balance === null ? "" : `, que tiene ${formatChatMoney(balance, account.currency_code)}`;
  const money = formatChatMoney(needed, account.currency_code);
  let reply: string;
  let cards: AssistantCard[] | undefined;
  if (conversion) {
    const original = formatChatMoney(decimalToCents(conversion.originalAmount), conversion.originalCurrency);
    const unit = account.currency_code === "USD" ? "Cuántos dólares" : "Cuántos pesos";
    reply = `${original} son ${money} con el dólar ${conversion.dollarType} a ${formatChatMoney(decimalToCents(Number(conversion.rate).toFixed(2)), "ARS")}, y eso supera el saldo de ${account.name}${has}. ¿${unit} te descontó, o cuánto te quedó?`;
  } else {
    reply = `El gasto de ${money} supera el saldo de ${account.name}${has}. ${enough.length ? "¿Lo registro en otra cuenta?" : "¿Me confirmás el importe?"}`;
    if (enough.length) cards = askForAccount({ kind: draft.kind, amount, currency: account.currency_code }, enough).cards;
  }
  return {
    reply,
    dataText: reply,
    ...(cards ? { cards } : {}),
    pendingAction: {
      type: "complete_registration",
      actionId: randomUUID(),
      draft: {
        kind: draft.kind,
        amount: draft.amount,
        currency: draft.currency ?? account.currency_code,
        categoryHint: draft.category.name,
        dateISO: draft.dateISO,
        note: draft.note,
        originalUserText: "",
        accountId: account.id,
      },
      candidateAccountIds: accounts.map((a) => a.id),
    },
  };
}

/** Registers a movement known only by the balance it left: the code subtracts, never the model. */
export async function registerFromRemaining(
  ctx: ToolExecutionContext,
  draft: Omit<RegistrationDraft, "amount" | "currency">,
  remaining: { decimal: string; currency: "ARS" | "USD" | null },
): Promise<ToolExecutionResult> {
  const { account, kind } = draft;
  const label = kind === "income" ? "ingreso" : "gasto";
  const show = (cents: bigint) => formatChatMoney(cents, account.currency_code);
  const askAmount = (reason: string): ToolExecutionResult => {
    const reply = `${reason} ¿De cuánto fue el ${label}?`;
    return {
      reply,
      dataText: reply,
      pendingAction: {
        type: "complete_registration",
        actionId: randomUUID(),
        draft: {
          kind,
          amount: remaining.decimal,
          currency: remaining.currency,
          categoryHint: draft.category.name,
          dateISO: draft.dateISO,
          note: draft.note,
          originalUserText: "",
          accountId: account.id,
          isRemaining: true,
        },
        candidateAccountIds: [account.id],
      },
    };
  };

  let balance: bigint | null;
  try {
    balance = await spendableBalance(ctx.client, ctx.userId, account.id);
  } catch (error) {
    const msg = transactionErrorMessage(error);
    return { reply: msg, dataText: msg, pendingAction: null };
  }
  if (balance === null) return askAmount(`En ${account.name} no puedo calcularlo por el saldo, porque es de crédito.`);

  const said = decimalToCents(remaining.decimal);
  const fits = (left: bigint) => (kind === "expense" ? left < balance : left > balance);
  let left = said;
  let how = "";
  // Without a stated currency it is the account's, unless only pesos can explain a dollar account.
  const inPesos =
    remaining.currency === null && account.currency_code === "USD" && kind === "expense" && !fits(said);
  const currency = inPesos ? "ARS" : (remaining.currency ?? account.currency_code);
  if (currency !== account.currency_code) {
    const quote = ctx.resolveQuote ? await ctx.resolveQuote() : null;
    if (!quote) {
      const msg = transactionErrorMessage(new TransactionDataError("quote_unavailable"));
      return askAmount(msg);
    }
    left = convertCents(said, currency, account.currency_code, quote.rate);
    how = ` (${formatChatMoney(said, currency)} con el dólar ${dollarTypes[quote.type] ?? quote.type} a ${formatChatMoney(decimalToCents(Number(quote.rate).toFixed(2)), "ARS")})`;
  }
  if (!fits(left)) {
    return askAmount(`En ${account.name} figuran ${show(balance)}, así que con un ${label} no pueden quedar ${show(left)}.`);
  }

  const amount = kind === "expense" ? balance - left : left - balance;
  const result = await finalizeRegistration(ctx, {
    ...draft,
    amount: centsToDecimal(amount),
    currency: account.currency_code,
  });
  const reply = `${result.reply}\nLo calculé así: tenías ${show(balance)} y te quedaron ${show(left)}${how}.`;
  return { ...result, reply, dataText: reply };
}

/** Account meant by "esa cuenta": the last one the user named, or the one of the last registered movement. */
async function accountFromContext(ctx: ToolExecutionContext, accounts: Account[]): Promise<Account | null> {
  const operation = ctx.findOperation ? await ctx.findOperation() : null;
  let used: Account | undefined;
  if (operation) {
    const { data } = await ctx.client
      .from("transactions")
      .select("account_id")
      .eq("user_id", ctx.userId)
      .eq("id", operation.transaction_id)
      .maybeSingle();
    used = accounts.find((a) => a.id === (data as { account_id?: string } | null)?.account_id);
  }
  for (const text of [...(ctx.recentUserTexts ?? [])].reverse()) {
    const currencies = new Set(extractAmountsFromText(text).map((c) => c.currency));
    const named = resolveAccount([text], accounts, null, currencies.size === 1 ? [...currencies][0] : null);
    if (named.status === "resolved") return named.account;
    if (named.status === "ambiguous") return named.candidates.find((a) => a.id === used?.id) ?? null;
  }
  return used ?? null;
}

const SAME_ACCOUNT = /\b(?:esa|esta|la misma|misma)\s+(?:cuenta|billetera|tarjeta)\b|\b(?:con|desde|en)\s+la\s+misma\b/;

export async function finalizeUndo(
  ctx: ToolExecutionContext,
  target: {
    transactionId: string;
    kind: string;
    amount: string;
    currency: string;
    accountName: string | null;
    note: string | null;
  },
): Promise<ToolExecutionResult> {
  try {
    await deleteOwnTransaction(ctx.client, ctx.userId, target.transactionId);
    const reply = formatTransactionDeletedReply({
      kind: target.kind,
      amount: target.amount,
      currency: target.currency,
      accountName: target.accountName,
      note: target.note,
    });
    return { reply, dataText: reply, deletedTransactionId: target.transactionId, didMutate: true, pendingAction: null };
  } catch (error) {
    const msg = transactionErrorMessage(error);
    return { reply: msg, dataText: msg, pendingAction: null };
  }
}

function movementVerificationText(items: MovementSummaryItem[], now: Date): string {
  return formatSearchMovementsReply(items.map((item) => ({
    ...item, category_name: null, account_name: null, note: null,
  })), { now });
}

function cardWords(value: string): string[] {
  return (foldText(value).match(/[a-z0-9]+/g) ?? []).filter((word) =>
    !["tarjeta", "tarjetas", "de", "del", "la", "el", "mi", "las", "los"].includes(word));
}

export async function executeAssistantTool(
  ctx: ToolExecutionContext,
  toolName: string,
  rawArgs: Record<string, unknown>,
): Promise<ToolExecutionResult> {
  switch (toolName) {
    case "consultar_saldos": {
      const { data, error } = await ctx.client.rpc("assistant_balances");
      if (error) {
        return { reply: "No pude consultar tus saldos en este momento.", dataText: "" };
      }
      let rows = (data ?? []) as BalanceRow[];
      const accountFilter = typeof rawArgs.cuenta === "string" && rawArgs.cuenta.trim() ? rawArgs.cuenta.trim() : null;
      if (accountFilter) {
        const folded = foldText(accountFilter);
        rows = rows.filter((r) => foldText(r.name).includes(folded) || folded.includes(foldText(r.name)));
      }
      const reply = formatBalancesReply(rows, accountFilter, ctx.requestId);
      const verificationText = formatBalancesReply(
        rows.map((row) => ({ ...row, name: "Cuenta" })), accountFilter ? "Cuenta" : null,
      );
      const balanceRows: BalancesCard["rows"] = rows
        .filter((r) => r.currency_code === "ARS" || r.currency_code === "USD")
        .map((r) => ({
          accountId: r.account_id,
          name: r.name,
          currency: r.currency_code as "ARS" | "USD",
          balance: toCardDecimal(r.balance),
        }));
      const cards: AssistantCard[] | undefined = balanceRows.length > 0 ? [{ type: "balances", rows: balanceRows }] : undefined;
      return { reply, dataText: reply, ...(cards ? { cards } : {}), isEmpty: rows.length === 0, verificationText };
    }

    case "calcular": {
      const measure = rawArgs.medida as AllowedMeasure;
      const kind = rawArgs.tipo as "expense" | "income";
      const groupBy = (rawArgs.agrupar_por ?? "ninguno") as AllowedGroupBy;
      if (!ALLOWED_MEASURES.includes(measure) || !ALLOWED_KINDS.includes(kind) || !ALLOWED_GROUP_BY.includes(groupBy)) {
        const msg = "No puedo calcular con esos parámetros. Probá pidiendo suma, promedio, cantidad, máximo o mínimo de gastos o ingresos.";
        return { reply: msg, dataText: msg };
      }

      if (rawArgs.moneda !== undefined && rawArgs.moneda !== null && String(rawArgs.moneda).trim() !== "") {
        if (rawArgs.moneda !== "ARS" && rawArgs.moneda !== "USD") {
          const msg = `La moneda «${String(rawArgs.moneda)}» no es válida. Solo admito ARS o USD.`;
          return { reply: msg, dataText: msg };
        }
      }
      const currency = rawArgs.moneda === "ARS" || rawArgs.moneda === "USD" ? rawArgs.moneda : null;

      const range = buildStrictDateRange(rawArgs.mes, rawArgs.desde, rawArgs.hasta, ctx.now);
      if (!range.ok) {
        return { reply: range.error, dataText: range.error };
      }

      const [accounts, categories] = await Promise.all([
        listOwnAccounts(ctx.client, ctx.userId),
        listOwnCategories(ctx.client, ctx.userId),
      ]);

      const rawCats = Array.isArray(rawArgs.categorias)
        ? rawArgs.categorias.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
        : [];
      const rawAccs = Array.isArray(rawArgs.cuentas)
        ? rawArgs.cuentas.filter((a): a is string => typeof a === "string" && a.trim().length > 0)
        : [];

      const catMatch = matchAllByName(
        categories.filter((c) => c.kind === kind),
        rawCats,
      );
      if (catMatch.missing.length > 0) {
        const msg = `No encontré ${catMatch.missing.length === 1 ? "la categoría" : "las categorías"} «${catMatch.missing.join(", ")}». No calculé el total para evitar un resultado incorrecto.`;
        return { reply: msg, dataText: msg };
      }

      const accMatch = matchAllByName(accounts, rawAccs);
      if (accMatch.missing.length > 0) {
        const msg = `No encontré ${accMatch.missing.length === 1 ? "la cuenta" : "las cuentas"} «${accMatch.missing.join(", ")}». No calculé el total para evitar un resultado incorrecto.`;
        return { reply: msg, dataText: msg };
      }

      const appliedFilters: AggregateFilters = {
        categories: catMatch.matched.map((c) => c.name),
        accounts: accMatch.matched.map((a) => a.name),
        currency,
      };

      const concept = typeof rawArgs.concepto === "string" && rawArgs.concepto.trim() ? rawArgs.concepto.trim() : null;
      if (concept) {
        // If no categories were specified and concept matches an exact category name -> pure SQL without embeddings!
        const exactCat =
          catMatch.matched.length === 0
            ? categories.find((c) => c.kind === kind && foldText(c.name) === foldText(concept))
            : undefined;
        if (exactCat) {
          return runConfirmedAggregate(ctx, {
            measure,
            kind,
            groupBy,
            from: range.from,
            to: range.to,
            categoryIds: [exactCat.id],
            accountIds: accMatch.matched.map((a) => a.id),
            currency,
            periodLabel: range.label,
            appliedFilters: { ...appliedFilters, categories: [exactCat.name] },
          });
        }

        const memories = ctx.memories ?? (await listAssistantMemories(ctx.client, ctx.userId));
        const conceptKey = normalizeMemoryKey(concept);
        const conceptMemories = conceptKey
          ? memories.filter(
              (m): m is ConceptChoiceMemory => m.memory_type === "concept_choice" && m.concept_key === conceptKey,
            )
          : [];
        const rememberedIncludedIds = new Set(conceptMemories.filter((m) => m.included).map((m) => m.transaction_id));
        const rememberedExcludedIds = new Set(conceptMemories.filter((m) => !m.included).map((m) => m.transaction_id));

        const search = await runSemanticOrLexicalSearch(ctx, {
          query: concept,
          sourceType: "transaction",
          kind,
          from: range.from,
          to: range.to,
          accountId: accMatch.matched.length === 1 ? accMatch.matched[0].id : null,
          limit: SEMANTIC_SEARCH_MAX + 1,
        });

        if (search.rows.length > SEMANTIC_SEARCH_MAX) {
          const msg = `Encontré más de ${SEMANTIC_SEARCH_MAX} movimientos para «${concept}». Acotá por fecha o categoría para poder calcular el total exacto.`;
          return {
            reply: msg,
            dataText: msg,
            embeddingTokens: search.embeddingTokens,
            embeddingCostUsd: search.embeddingCostUsd,
          };
        }

        const candidateIds = [...new Set([...search.rows.map((r) => r.source_id), ...rememberedIncludedIds])];
        if (candidateIds.length === 0) {
          const msg = `No encontré movimientos relacionados con «${concept}»${range.label ? ` en ${range.label}` : ""}.`;
          return {
            reply: msg,
            dataText: msg,
            isEmpty: true,
            embeddingTokens: search.embeddingTokens,
            embeddingCostUsd: search.embeddingCostUsd,
          };
        }

        const { data: txRows, error: txError } = await ctx.client
          .from("transactions")
          .select("id,kind,category_id,account_id,note,currency_code,amount::text,occurred_at")
          .eq("user_id", ctx.userId)
          .in("id", candidateIds);
        if (txError) {
          return {
            reply: "No pude consultar esos movimientos en este momento. Probá de nuevo.",
            dataText: "",
            embeddingTokens: search.embeddingTokens,
            embeddingCostUsd: search.embeddingCostUsd,
          };
        }

        const allowedCatIds = catMatch.matched.length > 0 ? new Set(catMatch.matched.map((c) => c.id)) : null;
        const allowedAccIds = accMatch.matched.length > 0 ? new Set(accMatch.matched.map((a) => a.id)) : null;
        const fromMs = range.from ? Date.parse(range.from) : null;
        const toMs = range.to ? Date.parse(range.to) : null;

        const filteredTx = ((txRows ?? []) as Array<{
          id: string;
          kind?: string;
          category_id: string | null;
          account_id: string | null;
          note: string | null;
          currency_code: string;
          amount: string;
          occurred_at: string;
        }>).filter((t) => {
          if (t.kind && t.kind !== kind) return false;
          const occMs = Date.parse(t.occurred_at);
          if (fromMs !== null && Number.isFinite(occMs) && occMs < fromMs) return false;
          if (toMs !== null && Number.isFinite(occMs) && occMs >= toMs) return false;
          return (
            (!currency || t.currency_code === currency) &&
            (!allowedCatIds || (t.category_id !== null && allowedCatIds.has(t.category_id))) &&
            (!allowedAccIds || (t.account_id !== null && allowedAccIds.has(t.account_id)))
          );
        });

        if (filteredTx.length === 0) {
          const msg = `No encontré movimientos para «${concept}» con los filtros indicados.`;
          return {
            reply: msg,
            dataText: msg,
            isEmpty: true,
            embeddingTokens: search.embeddingTokens,
            embeddingCostUsd: search.embeddingCostUsd,
          };
        }

        const catNameById = new Map(categories.map((c) => [c.id, c.name]));
        const txById = new Map(filteredTx.map((t) => [t.id, t]));
        const rememberedClearIds = filteredTx
          .filter((t) => rememberedIncludedIds.has(t.id))
          .map((t) => t.id);
        const excludedByMemoryCount = filteredTx.filter((t) => rememberedExcludedIds.has(t.id)).length;
        const unrememberedRows = search.rows.filter(
          (row) =>
            txById.has(row.source_id) &&
            !rememberedIncludedIds.has(row.source_id) &&
            !rememberedExcludedIds.has(row.source_id),
        );
        const { clear: newClearRows, doubtful: newDoubtfulRows } = splitConceptMatches(
          unrememberedRows,
          rememberedClearIds.length > 0,
        );
        const clearIds = [...new Set([...rememberedClearIds, ...newClearRows.map((row) => row.source_id)])];
        const doubtfulIds = [...new Set(newDoubtfulRows.map((row) => row.source_id))].filter(
          (id) => !clearIds.includes(id),
        );

        if (clearIds.length === 0 && doubtfulIds.length === 0) {
          const msg =
            excludedByMemoryCount > 0
              ? `No encontré movimientos para «${concept}» (${excludedByMemoryCount === 1 ? "dejé afuera 1 movimiento" : `dejé afuera ${excludedByMemoryCount} movimientos`} que ya habías descartado).`
              : `No encontré movimientos para «${concept}» con los filtros indicados.`;
          return {
            reply: msg,
            dataText: msg,
            isEmpty: true,
            embeddingTokens: search.embeddingTokens,
            embeddingCostUsd: search.embeddingCostUsd,
          };
        }

        if (clearIds.length > CONCEPT_CONFIRM_MAX) {
          const msg = `Encontré más de ${CONCEPT_CONFIRM_MAX} movimientos para «${concept}». Acotá por fecha o categoría para poder calcular el total exacto.`;
          return {
            reply: msg,
            dataText: msg,
            embeddingTokens: search.embeddingTokens,
            embeddingCostUsd: search.embeddingCostUsd,
          };
        }

        const toItems = (txIds: string[]) =>
          txIds
            .map((txId) => txById.get(txId)!)
            .sort((x, y) => new Date(y.occurred_at).getTime() - new Date(x.occurred_at).getTime())
            .map((t) => ({
              amount: t.amount,
              currency_code: t.currency_code,
              category: (t.category_id && catNameById.get(t.category_id)) || "Sin categoría",
              note: t.note,
              occurred_at: new Date(t.occurred_at).toISOString(),
            }));

        let reply = formatConceptConfirmationReply({
          concept,
          clear: toItems(clearIds),
          doubtful: toItems(doubtfulIds),
          excludedByMemoryCount,
          now: ctx.now,
        });
        if (search.unindexedCount > 0) {
          reply += `\nAviso: ${search.unindexedCount} elementos quedaron sin indexar en esta consulta.`;
        }
        return {
          reply,
          dataText: "",
          pendingAction: {
            type: "confirm_concept_aggregate",
            actionId: randomUUID(),
            concept,
            transactionIds: clearIds,
            doubtfulIds,
            measure,
            kind,
            groupBy,
            from: range.from,
            to: range.to,
            currency,
            periodLabel: range.label,
            appliedFilters,
          },
          embeddingTokens: search.embeddingTokens,
          embeddingCostUsd: search.embeddingCostUsd,
        };
      }

      const noteQuery = typeof rawArgs.texto_nota === "string" && rawArgs.texto_nota.trim() ? rawArgs.texto_nota.trim() : null;
      appliedFilters.note = noteQuery;

      return runConfirmedAggregate(ctx, {
        measure,
        kind,
        groupBy,
        from: range.from,
        to: range.to,
        categoryIds: catMatch.matched.map((c) => c.id),
        accountIds: accMatch.matched.map((a) => a.id),
        currency,
        noteQuery,
        periodLabel: range.label,
        appliedFilters,
      });
    }

    case "buscar_movimientos": {
      const query = typeof rawArgs.query === "string" && rawArgs.query.trim() ? rawArgs.query.trim() : "";
      const range = buildStrictDateRange(rawArgs.mes, rawArgs.desde, rawArgs.hasta, ctx.now);
      if (!range.ok) {
        return { reply: range.error, dataText: range.error };
      }
      const limit = Math.min(50, Math.max(1, Number(rawArgs.limite ?? 15) || 15));
      const [accounts, categories] = await Promise.all([
        listOwnAccounts(ctx.client, ctx.userId),
        listOwnCategories(ctx.client, ctx.userId),
      ]);
      const accNames = new Map(accounts.map((a) => [a.id, a.name]));
      const catNames = new Map(categories.map((c) => [c.id, c.name]));

      let accountMatch: Account | undefined;
      if (typeof rawArgs.cuenta === "string" && rawArgs.cuenta.trim()) {
        const res = matchAllByName(accounts, [rawArgs.cuenta.trim()]);
        if (res.missing.length > 0) {
          const msg = `No encontré la cuenta «${rawArgs.cuenta.trim()}».`;
          return { reply: msg, dataText: msg };
        }
        accountMatch = res.matched[0];
      }

      let categoryMatch: Category | undefined;
      if (typeof rawArgs.categoria === "string" && rawArgs.categoria.trim()) {
        const res = matchAllByName(categories, [rawArgs.categoria.trim()]);
        if (res.missing.length > 0) {
          const msg = `No encontré la categoría «${rawArgs.categoria.trim()}».`;
          return { reply: msg, dataText: msg };
        }
        categoryMatch = res.matched[0];
      }

      if (query && rawArgs.tipo !== "transfer") {
        const search = await runSemanticOrLexicalSearch(ctx, {
          query,
          sourceType: "transaction",
          kind: rawArgs.tipo === "expense" || rawArgs.tipo === "income" ? rawArgs.tipo : null,
          from: range.from,
          to: range.to,
          accountId: accountMatch?.id ?? null,
          limit,
        });

        if (search.rows.length > 0) {
          const ids = search.rows.map((r) => r.source_id);
          const { data: txRows } = await ctx.client
            .from("transactions")
            .select("id,kind,amount::text,currency_code,account_id,category_id,note,occurred_at")
            .eq("user_id", ctx.userId)
            .in("id", ids);

          const byId = new Map(
            ((txRows ?? []) as Array<{
              id: string;
              kind: string;
              amount: string;
              currency_code: string;
              account_id: string | null;
              category_id: string | null;
              note: string | null;
              occurred_at: string;
            }>).map((t) => [t.id, t]),
          );

          const ordered: MovementSummaryItem[] = [];
          for (const row of search.rows) {
            const tx = byId.get(row.source_id);
            if (!tx) continue;
            if (categoryMatch && tx.category_id !== categoryMatch.id) continue;
            ordered.push({
              id: tx.id,
              kind: tx.kind,
              amount: tx.amount,
              currency_code: tx.currency_code,
              category_name: tx.category_id ? (catNames.get(tx.category_id) ?? null) : null,
              account_name: tx.account_id ? (accNames.get(tx.account_id) ?? null) : null,
              note: tx.note,
              occurred_at: tx.occurred_at,
            });
          }

          let reply = formatSearchMovementsReply(ordered, {
            now: ctx.now,
            query,
            fallbackLexical: search.fallbackLexical,
          });
          if (search.unindexedCount > 0) {
            reply += `\nAviso: ${search.unindexedCount} elementos quedaron sin indexar en esta búsqueda.`;
          }
          const cards = buildMovementsCards(ordered);
          return {
            reply,
            dataText: formatSearchMovementsReply(ordered.map((item) => ({ ...item, note: null })), { now: ctx.now }),
            ...(cards ? { cards } : {}),
            isEmpty: ordered.length === 0,
            verificationText: movementVerificationText(ordered, ctx.now),
            embeddingTokens: search.embeddingTokens,
            embeddingCostUsd: search.embeddingCostUsd,
          };
        }
      }

      const [rows, receipts] = await listMovementHistory(ctx.client, ctx.userId);
      const history = buildMovementHistory(rows, receipts, categories);
      const filtered = filterMovementHistory(
        history,
        {
          query,
          month: typeof rawArgs.mes === "string" && /^\d{4}-\d{2}$/.test(rawArgs.mes) ? rawArgs.mes : "",
          kind:
            rawArgs.tipo === "income" || rawArgs.tipo === "expense" || rawArgs.tipo === "transfer"
              ? rawArgs.tipo
              : "",
          category: categoryMatch?.id ?? "",
          method: accountMatch?.id ?? "",
        },
        accounts,
        categories,
      ).filter((item) => {
        if (range.from && Date.parse(item.data.occurred_at) < Date.parse(range.from)) return false;
        if (range.to && Date.parse(item.data.occurred_at) >= Date.parse(range.to)) return false;
        return true;
      });

      const summaries: MovementSummaryItem[] = filtered.slice(0, limit).map((item) => {
        if (item.type === "transaction") {
          return {
            id: item.data.id,
            kind: item.data.kind,
            amount: item.data.amount,
            currency_code: item.data.currency_code,
            category_name: catNames.get(item.data.category_id) ?? null,
            account_name: item.data.account_id ? (accNames.get(item.data.account_id) ?? null) : null,
            note: item.data.note,
            occurred_at: item.data.occurred_at,
          };
        }
        const first = item.rows[0];
        return {
          id: item.data.id,
          kind: "transfer",
          amount: first.amount,
          currency_code: first.currency_code,
          category_name: "Traspaso",
          account_name: first.account_id ? (accNames.get(first.account_id) ?? null) : null,
          note: first.note,
          occurred_at: item.data.occurred_at,
        };
      });

      const reply = formatSearchMovementsReply(summaries, { query: query || null, now: ctx.now });
      const cards = buildMovementsCards(summaries);
      return {
        reply,
        dataText: formatSearchMovementsReply(summaries.map((item) => ({ ...item, note: null })), { now: ctx.now }),
        ...(cards ? { cards } : {}),
        isEmpty: summaries.length === 0,
        verificationText: movementVerificationText(summaries, ctx.now),
      };
    }

    case "consultar_tarjetas": {
      const [balRes, cardData] = await Promise.all([
        ctx.client.rpc("assistant_balances"),
        listCreditCardData(ctx.client, ctx.userId),
      ]);
      if (balRes.error) {
        return { reply: "No pude consultar tus tarjetas en este momento.", dataText: "" };
      }
      const balances = (balRes.data ?? []) as BalanceRow[];
      const balanceById = new Map(balances.map((b) => [b.account_id, b]));
      const rawFilter = typeof rawArgs.cuenta === "string" && rawArgs.cuenta.trim() ? rawArgs.cuenta.trim() : null;
      const accountFilter = rawFilter ? cardWords(rawFilter).join(" ") : "";
      const message = cardWords(ctx.userTexts.at(-1) ?? "");
      const candidateCards = cardData.configs.filter((cfg) => balanceById.has(cfg.account_id));
      const matchingCards = candidateCards.filter((cfg) => {
        const name = balanceById.get(cfg.account_id)?.name ?? "";
        const nameWords = cardWords(name);
        const bankWords = cardWords(cfg.bank ?? "");
        return accountFilter
          ? [nameWords.join(" "), bankWords.join(" ")].some((alias) =>
              alias && ((" " + alias + " ").includes(" " + accountFilter + " ") || (" " + accountFilter + " ").includes(" " + alias + " ")))
          : [nameWords, bankWords].some((words) => words.length && words.every((word) => message.includes(word))) ||
            nameWords.some((word) => word.length > 2 && !["credito", "visa", "mastercard", "master", "amex"].includes(word) && message.includes(word));
      });
      const filteredCards = accountFilter || matchingCards.length ? matchingCards : candidateCards;

      const items: CardSummaryItem[] = [];
      const creditCardRows: CreditCardsCard["rows"] = [];
      for (const cfg of filteredCards) {
        const balRow = balanceById.get(cfg.account_id);
        if (!balRow) continue;
        const balanceCents = decimalToCents(balRow.balance);
        const debtCents = balanceCents < 0n ? -balanceCents : 0n;
        const limitCents = cfg.credit_limit ? decimalToCents(cfg.credit_limit) : null;
        const usage = cardUsage({
          debtCents: Number(debtCents),
          limitCents: limitCents !== null ? Number(limitCents) : null,
        });
        const latestStatement = cardData.statements.find((s) => s.account_id === cfg.account_id);
        items.push({
          name: balRow.name,
          currency_code: cfg.currency_code,
          debtCents: BigInt(usage.debtCents),
          limitCents: usage.limitCents !== null ? BigInt(usage.limitCents) : null,
          availableCents: usage.availableCents !== null ? BigInt(usage.availableCents) : null,
          usedPercent: usage.usedPercent,
          nextDueDate: latestStatement?.due_date ?? null,
        });
        creditCardRows.push({
          name: balRow.name,
          currency: cfg.currency_code,
          used: toCardDecimal(BigInt(usage.debtCents)),
          limit: usage.limitCents !== null ? toCardDecimal(BigInt(usage.limitCents)) : null,
          available: usage.availableCents !== null ? toCardDecimal(BigInt(usage.availableCents)) : null,
          closingDateISO: latestStatement?.closing_date ?? null,
          dueDateISO: latestStatement?.due_date ?? null,
        });
      }
      if (accountFilter && items.length === 0) {
        const msg = `No encontré ninguna tarjeta de crédito que coincida con «${rawFilter}».`;
        return { reply: msg, dataText: msg, isEmpty: true };
      }
      const reply = formatCardsReply(items, ctx.now);
      const verificationText = formatCardsReply(items.map((item) => ({ ...item, name: "Tarjeta" })), ctx.now);
      const cards: AssistantCard[] | undefined = creditCardRows.length > 0 ? [{ type: "credit_cards", rows: creditCardRows }] : undefined;
      return { reply, dataText: reply, ...(cards ? { cards } : {}), isEmpty: items.length === 0, verificationText };
    }

    case "consultar_vencimientos": {
      const today = localDay(ctx.now);
      const expenses = await listFixedExpenses(ctx.client, ctx.userId, today);
      const onlyPending = Boolean(rawArgs.solo_pendientes);
      const filtered = onlyPending ? expenses.filter((e) => !e.paidAt) : expenses;
      if (onlyPending && expenses.length && !filtered.length) {
        const reply = "No te quedan gastos fijos pendientes de pago este mes.";
        return { reply, dataText: reply, isEmpty: true };
      }
      const items = filtered.map((e) => ({
        name: e.name,
        amount: e.amount,
        currency_code: e.currency_code,
        due: e.due,
        overdueCount: e.overdue.length,
        paidThisMonth: Boolean(e.paidAt),
      }));
      const reply = formatFixedExpensesReply(items, ctx.now);
      const verificationText = formatFixedExpensesReply(items.map((item) => ({ ...item, name: "Gasto fijo" })), ctx.now);
      const fixedRows: FixedExpensesCard["rows"] = filtered
        .filter((e) => e.currency_code === "ARS" || e.currency_code === "USD")
        .map((e) => ({
          name: e.name,
          currency: e.currency_code as "ARS" | "USD",
          amount: toCardDecimal(e.amount),
          dueDateISO: e.due,
          overdue: !e.paidAt && e.overdue.length > 0,
        }));
      const cards: AssistantCard[] | undefined = fixedRows.length > 0 ? [{ type: "fixed_expenses", rows: fixedRows }] : undefined;
      return { reply, dataText: reply, ...(cards ? { cards } : {}), isEmpty: filtered.length === 0, verificationText };
    }

    case "consultar_objetivos": {
      const query = typeof rawArgs.query === "string" && rawArgs.query.trim() ? rawArgs.query.trim() : null;
      const goals = await listGoals(ctx.client, ctx.userId);
      let selected = goals;
      let embeddingTokens = 0;
      let embeddingCostUsd = 0;

      if (query && goals.length > 0) {
        const direct = goals.filter((g) => foldText(g.name).includes(foldText(query)));
        if (direct.length > 0) {
          selected = direct;
        } else {
          const search = await runSemanticOrLexicalSearch(ctx, {
            query,
            sourceType: "goal",
            limit: 10,
          });
          embeddingTokens = search.embeddingTokens;
          embeddingCostUsd = search.embeddingCostUsd;
          const ids = new Set(search.rows.map((r) => r.source_id));
          selected = goals.filter((g) => ids.has(g.id));
        }
      }

      const reply = formatGoalsReply(selected, query, ctx.now);
      const verificationText = formatGoalsReply(selected.map((goal) => ({ ...goal, name: "Objetivo" })), null, ctx.now);
      const goalRows: GoalsCard["rows"] = selected
        .filter((g) => g.currency_code === "ARS" || g.currency_code === "USD")
        .map((g) => {
          const savedCents = decimalToCents(g.saved);
          const targetCents = decimalToCents(g.amount);
          const percent = targetCents > 0n ? Number((savedCents * 1000n) / targetCents) / 10 : 0;
          return {
            name: g.name,
            currency: g.currency_code as "ARS" | "USD",
            saved: toCardDecimal(savedCents),
            target: toCardDecimal(targetCents),
            percent,
          };
        });
      const cards: AssistantCard[] | undefined = goalRows.length > 0 ? [{ type: "goals", rows: goalRows }] : undefined;
      return { reply, dataText: reply, ...(cards ? { cards } : {}), isEmpty: selected.length === 0, verificationText, embeddingTokens, embeddingCostUsd };
    }

    case "registrar_movimiento": {
      // What the user wrote wins over the model: "Ingreso de 43.85 dólares" is never an expense.
      const kind = readStatedKind(ctx.userTexts[ctx.userTexts.length - 1] ?? "") ?? rawArgs.tipo;
      if (kind !== "expense" && kind !== "income") {
        const msg = "Decime si se trata de un gasto o un ingreso.";
        return { reply: msg, dataText: msg };
      }

      // Item 3: Never silently save only one movement if the user message has multiple distinct amounts!
      const currentText = ctx.userTexts[ctx.userTexts.length - 1] ?? "";
      // "gasté 5000 y me quedaron 20000": only the first one is the movement.
      const remaining = readRemainingBalance(currentText);
      const extracted = extractAmountsFromText(remaining?.rest ?? currentText);
      const distinctCents = new Set(extracted.map((c) => c.cents));
      if (distinctCents.size > 1) {
        const msg = "Detecté más de un importe en tu mensaje. Enviame los movimientos de a uno para registrarlos sin errores.";
        return { reply: msg, dataText: msg };
      }

      // Item 2: Amount MUST come from the CURRENT message only.
      const amountCheck = remaining
        ? {
            ok: true as const,
            decimal: extracted[0]?.decimal ?? remaining.decimal,
            currency: extracted.length ? extracted[0].currency : remaining.currency,
          }
        : verifyModelAmount([currentText], rawArgs.importe as string | number);
      const onlyRemaining = remaining !== null && extracted.length === 0;
      if (!amountCheck.ok) {
        // Keep what is already known, so the next message only needs the amount.
        const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 240) : undefined);
        const day = parseStrictDateISO(text(rawArgs.fecha) ?? null, ctx.now);
        const msg = amountCheck.candidates.length > 0
          ? "No me quedó claro el importe exacto. ¿Me confirmás de cuánto fue el movimiento?"
          : kind === "income" ? "¿De cuánto fue el ingreso?" : "¿De cuánto fue el gasto?";
        return {
          reply: msg,
          dataText: msg,
          pendingAction: {
            type: "complete_amount",
            actionId: randomUUID(),
            args: {
              tipo: kind,
              categoria: text(rawArgs.categoria),
              cuenta: text(rawArgs.cuenta),
              moneda: text(rawArgs.moneda),
              fecha: day.ok ? day.dateISO : text(rawArgs.fecha),
              nota: text(rawArgs.nota),
            },
            originalUserText: currentText,
          },
        };
      }

      const dateCheck = parseStrictDateISO(typeof rawArgs.fecha === "string" ? rawArgs.fecha : null, ctx.now);
      if (!dateCheck.ok) {
        const msg = `La fecha «${dateCheck.raw}» no es válida. Indicá una fecha real (por ejemplo, hoy, ayer o AAAA-MM-DD).`;
        return { reply: msg, dataText: msg };
      }

      const [accounts, categories, memories] = await Promise.all([
        listOwnAccounts(ctx.client, ctx.userId),
        listOwnCategories(ctx.client, ctx.userId),
        ctx.memories ? Promise.resolve(ctx.memories) : listAssistantMemories(ctx.client, ctx.userId),
      ]);
      const categoryRules = memories.filter((m): m is CategoryRuleMemory => m.memory_type === "category_rule");
      const defaultAccounts = memories.filter((m): m is DefaultAccountMemory => m.memory_type === "default_account");

      const detectedCurrency =
        amountCheck.currency ??
        (!onlyRemaining && (rawArgs.moneda === "ARS" || rawArgs.moneda === "USD") ? rawArgs.moneda : null);

      const note =
        typeof rawArgs.nota === "string" && rawArgs.nota.trim()
          ? rawArgs.nota.trim().slice(0, 240)
          : null;

      // Item 2 & 13: Account MUST be explicitly mentioned in the CURRENT message only.
      const accountRes = resolveAccount(
        [currentText],
        accounts,
        typeof rawArgs.cuenta === "string" ? rawArgs.cuenta : null,
        detectedCurrency,
      );

      let chosenAccount: Account | null = accountRes.status === "resolved" ? accountRes.account : null;
      let usedDefaultAccount = false;
      const sameAccount = accountRes.status === "missing" && SAME_ACCOUNT.test(foldText(currentText));
      if (sameAccount) chosenAccount = await accountFromContext(ctx, accounts);

      if (accountRes.status === "missing" && !sameAccount) {
        // Guard: if the user explicitly mentioned an account that doesn't exist (e.g. "con Ualá"),
        // NEVER replace it with the default account — ask as usual.
        const namedUnknownAccount =
          (typeof rawArgs.cuenta === "string" && rawArgs.cuenta.trim().length > 0) ||
          mentionsUnmatchedAccount(currentText);
        if (!namedUnknownAccount) {
          const targetCurrency = detectedCurrency ?? "ARS";
          const defaultMem = defaultAccounts.find((m) => m.currency_code === targetCurrency);
          const defaultAcc = defaultMem
            ? accounts.find((a) => a.id === defaultMem.account_id && a.currency_code === targetCurrency)
            : undefined;
          if (defaultAcc) {
            chosenAccount = defaultAcc;
            usedDefaultAccount = true;
          }
        }
      }

      if (!chosenAccount && accountRes.status === "missing") {
        if (accounts.length === 0) {
          const msg = "Todavía no tenés cuentas creadas. Creá una cuenta en Patrimonio antes de registrar movimientos.";
          return { reply: msg, dataText: msg };
        }
        const ask = askForAccount(
          { kind, amount: amountCheck.decimal, currency: detectedCurrency, isRemaining: onlyRemaining },
          accounts,
        );
        return {
          reply: ask.reply,
          cards: ask.cards,
          dataText: ask.reply,
          pendingAction: {
            type: "complete_registration",
            actionId: randomUUID(),
            draft: {
              kind,
              amount: amountCheck.decimal,
              currency: detectedCurrency,
              categoryHint: typeof rawArgs.categoria === "string" ? rawArgs.categoria : null,
              dateISO: dateCheck.dateISO,
              note,
              originalUserText: currentText,
              ...(onlyRemaining ? { isRemaining: true } : {}),
            },
            candidateAccountIds: accounts.map((a) => a.id),
          },
        };
      }

      if (!chosenAccount && accountRes.status === "ambiguous") {
        const ask = askForAccount(
          { kind, amount: amountCheck.decimal, currency: detectedCurrency, isRemaining: onlyRemaining },
          accountRes.candidates,
          "¿Con cuál de estas cuentas lo registro?",
        );
        return {
          reply: ask.reply,
          cards: ask.cards,
          dataText: ask.reply,
          pendingAction: {
            type: "complete_registration",
            actionId: randomUUID(),
            draft: {
              kind,
              amount: amountCheck.decimal,
              currency: detectedCurrency,
              categoryHint: typeof rawArgs.categoria === "string" ? rawArgs.categoria : null,
              dateISO: dateCheck.dateISO,
              note,
              originalUserText: currentText,
              ...(onlyRemaining ? { isRemaining: true } : {}),
            },
            candidateAccountIds: accountRes.candidates.map((a) => a.id),
          },
        };
      }

      const categoryRes = resolveCategory(
        kind,
        categories,
        typeof rawArgs.categoria === "string" ? rawArgs.categoria : null,
        note ?? currentText,
        null,
        categoryRules,
        currentText,
      );
      if (categoryRes.status === "missing") {
        const msg = "No encontré una categoría válida para ese movimiento. Creá o indicá una categoría existente.";
        return { reply: msg, dataText: msg };
      }

      if (onlyRemaining) {
        return registerFromRemaining(
          ctx,
          { kind, account: chosenAccount!, usedDefaultAccount, category: categoryRes.category, dateISO: dateCheck.dateISO, note },
          remaining,
        );
      }

      // "72104 pesos en ARQ" with ARQ in both currencies: if the one in pesos is empty, pay from the one in dollars.
      const twins = accounts.filter((a) => a.id !== chosenAccount!.id && foldText(a.name) === foldText(chosenAccount!.name));
      const sibling =
        twins.length === 1 && twins[0].currency_code !== chosenAccount!.currency_code &&
        !currencyOfNamedAccount(foldText(currentText), [chosenAccount!])
          ? twins[0]
          : undefined;

      return finalizeRegistration(ctx, {
        kind,
        amount: amountCheck.decimal,
        account: chosenAccount!,
        usedDefaultAccount,
        category: categoryRes.category,
        dateISO: dateCheck.dateISO,
        note,
        currency: detectedCurrency ?? chosenAccount!.currency_code,
        sibling,
      });
    }

    case "corregir_movimiento": {
      const currentText = ctx.userTexts[ctx.userTexts.length - 1] ?? "";
      const requestedId = typeof rawArgs.transaction_id === "string" && rawArgs.transaction_id.trim() ? rawArgs.transaction_id.trim() : undefined;
      const op = ctx.findOperation ? await ctx.findOperation(requestedId) : null;
      if (!op) {
        const msg = "Solo puedo corregir movimientos creados por el asistente en las últimas 24 horas.";
        return { reply: msg, dataText: msg };
      }
      if (!isWithin24Hours(op.created_at, ctx.now)) {
        const msg = "Pasaron más de 24 horas desde que se registró ese movimiento. Corregilo desde la pantalla de Movimientos.";
        return { reply: msg, dataText: msg };
      }

      const { data: existing, error: fetchErr } = await ctx.client
        .from("transactions")
        .select("id,kind,amount::text,currency_code,account_id,category_id,note,occurred_at")
        .eq("user_id", ctx.userId)
        .eq("id", op.transaction_id)
        .maybeSingle();

      if (fetchErr || !existing) {
        const msg = "No encontré ese movimiento para corregir.";
        return { reply: msg, dataText: msg };
      }

      const tx = existing as {
        id: string;
        kind: "income" | "expense";
        amount: string;
        currency_code: "ARS" | "USD";
        account_id: string;
        category_id: string;
        note: string | null;
        occurred_at: string;
      };

      const [accounts, categories] = await Promise.all([
        listOwnAccounts(ctx.client, ctx.userId),
        listOwnCategories(ctx.client, ctx.userId),
      ]);

      let nextAmount = tx.amount;
      let nextCurrency: "ARS" | "USD" | null = null;
      if (rawArgs.importe !== undefined && rawArgs.importe !== null && String(rawArgs.importe).trim() !== "") {
        const amountCheck = verifyModelAmount([currentText], rawArgs.importe as string | number);
        if (!amountCheck.ok) {
          const msg = "No me quedó claro el nuevo importe. ¿Me lo confirmás?";
          return { reply: msg, dataText: msg };
        }
        nextAmount = amountCheck.decimal;
        nextCurrency =
          amountCheck.currency ??
          (rawArgs.moneda === "ARS" || rawArgs.moneda === "USD" ? rawArgs.moneda : null);
      }

      // Item 1: If account was explicitly requested to change and doesn't exist, refuse instead of silently ignoring!
      let nextAccount = accounts.find((a) => a.id === tx.account_id);
      if (typeof rawArgs.cuenta === "string" && rawArgs.cuenta.trim()) {
        const requestedAcc = rawArgs.cuenta.trim();
        const accRes = resolveAccount([currentText], accounts, requestedAcc, tx.currency_code);
        if (accRes.status === "missing") {
          const msg = `No encontré la cuenta «${requestedAcc}». No modifiqué el movimiento.`;
          return { reply: msg, dataText: msg };
        }
        if (accRes.status === "ambiguous") {
          const opts = accRes.candidates.map((a) => `${a.name} (${a.currency_code})`).join(", ");
          const msg = `¿A cuál de estas cuentas lo cambio: ${opts}?`;
          return { reply: msg, dataText: msg };
        }
        nextAccount = accRes.account;
      }
      if (!nextAccount) {
        const msg = "No encontré la cuenta asociada al movimiento.";
        return { reply: msg, dataText: msg };
      }

      // The app never changes a movement's currency on update; explain it instead of failing with a generic error.
      if (nextAccount.currency_code !== tx.currency_code) {
        const msg = `No puedo pasar un movimiento en ${tx.currency_code} a ${nextAccount.name}, que está en otra moneda (${nextAccount.currency_code}). Deshacelo y registralo de nuevo con esa cuenta.`;
        return { reply: msg, dataText: msg };
      }

      // Point 3: If the corrected amount is in another currency than the account, convert with resolveQuote.
      let conversionInfo: {
        originalAmount: string;
        originalCurrency: string;
        rate: string;
        dollarType: string;
      } | null = null;
      if (nextCurrency && nextCurrency !== nextAccount.currency_code) {
        const resolvedQuote = ctx.resolveQuote ? await ctx.resolveQuote() : null;
        try {
          const converted = convertMovementAmount(
            nextAmount,
            nextCurrency,
            nextAccount.currency_code,
            resolvedQuote,
          );
          if (resolvedQuote) {
            conversionInfo = {
              originalAmount: nextAmount,
              originalCurrency: nextCurrency,
              rate: resolvedQuote.rate,
              dollarType: dollarTypes[resolvedQuote.type] ?? resolvedQuote.type,
            };
          }
          nextAmount = converted.amount;
        } catch (error) {
          const msg = transactionErrorMessage(error);
          return { reply: msg, dataText: msg };
        }
      }

      // Item 1: If category was explicitly requested to change and doesn't exist, refuse instead of silently ignoring!
      const nextKind = rawArgs.tipo === "income" || rawArgs.tipo === "expense" ? rawArgs.tipo : tx.kind;
      let nextCategory = categories.find((c) => c.id === tx.category_id);
      if (nextKind !== tx.kind) {
        // An expense category cannot hold an income: pick the best one of the new kind.
        const byKind = resolveCategory(nextKind, categories, null, tx.note);
        nextCategory = byKind.status === "resolved" ? byKind.category : undefined;
      }
      if (typeof rawArgs.categoria === "string" && rawArgs.categoria.trim()) {
        const requestedCat = rawArgs.categoria.trim();
        const catMatch = matchAllByName(
          categories.filter((c) => c.kind === nextKind),
          [requestedCat],
        );
        if (catMatch.missing.length > 0) {
          const msg = `No encontré la categoría «${requestedCat}» para ese tipo de movimiento. No modifiqué el movimiento.`;
          return { reply: msg, dataText: msg };
        }
        nextCategory = catMatch.matched[0];
      }
      if (!nextCategory) {
        const msg = "No encontré la categoría del movimiento.";
        return { reply: msg, dataText: msg };
      }

      // Item 1: Strict date validation on correction!
      let nextDateISO = tx.occurred_at.slice(0, 10);
      if (typeof rawArgs.fecha === "string" && rawArgs.fecha.trim()) {
        const dRes = parseStrictDateISO(rawArgs.fecha, ctx.now);
        if (!dRes.ok) {
          const msg = `La fecha «${dRes.raw}» no es válida. No modifiqué el movimiento.`;
          return { reply: msg, dataText: msg };
        }
        nextDateISO = dRes.dateISO;
      }

      const previousCategoryId = tx.category_id;
      const nextNote =
        typeof rawArgs.nota === "string" ? rawArgs.nota.trim().slice(0, 240) || null : tx.note;

      try {
        await updateOwnTransaction(ctx.client, ctx.userId, tx.id, {
          kind: nextKind,
          amount: nextAmount,
          account_id: nextAccount.id,
          category_id: nextCategory.id,
          note: nextNote,
          occurred_at: `${nextDateISO}T12:00:00-03:00`,
          currency_code: nextAccount.currency_code,
        });
        let reply = formatTransactionUpdatedReply({
          now: ctx.now,
          kind: nextKind,
          amount: nextAmount,
          currency: nextAccount.currency_code,
          accountName: nextAccount.name,
          categoryName: nextCategory.name,
          dateISO: nextDateISO,
          note: nextNote,
          conversion: conversionInfo,
        });

        let pendingAction: PendingAssistantAction | null = null;
        if (nextCategory.id !== previousCategoryId && typeof rawArgs.comercio === "string") {
          const merchantKey = normalizeMemoryKey(rawArgs.comercio);
          const merchantLabel = normalizeMemoryLabel(rawArgs.comercio);
          if (merchantKey && merchantLabel) {
            const isCategoryOrAccount =
              categories.some((c) => foldText(c.name) === merchantKey) ||
              accounts.some((a) => foldText(a.name) === merchantKey);
            const sources = [nextNote, tx.note, currentText, ...(ctx.recentUserTexts ?? [])]
              .filter((s): s is string => Boolean(s && s.trim()))
              .map(foldText);
            const appearsAsWholeWord = sources.some((s) => containsWholePhrase(s, merchantKey));
            if (!isCategoryOrAccount && appearsAsWholeWord) {
              reply += `\n¿Querés que recuerde que «${merchantLabel}» va en ${nextCategory.name}?`;
              pendingAction = {
                type: "offer_memory",
                actionId: randomUUID(),
                memory: {
                  kind: "category_rule",
                  merchantLabel,
                  txKind: nextKind,
                  categoryId: nextCategory.id,
                  categoryName: nextCategory.name,
                },
              };
            }
          }
        }

        const movementCard: MovementCard = {
          type: "movement",
          transactionId: tx.id,
          kind: nextKind,
          amount: toCardDecimal(nextAmount),
          currency: nextAccount.currency_code as "ARS" | "USD",
          accountId: nextAccount.id,
          accountName: nextAccount.name,
          categoryId: nextCategory.id,
          categoryName: nextCategory.name,
          dateISO: nextDateISO,
          note: nextNote,
        };
        return { reply, dataText: reply, cards: [movementCard], updatedTransactionId: tx.id, didMutate: true, pendingAction };
      } catch (error) {
        const msg = transactionErrorMessage(error);
        return { reply: msg, dataText: msg };
      }
    }

    case "deshacer_movimiento": {
      const requestedId = typeof rawArgs.transaction_id === "string" && rawArgs.transaction_id.trim() ? rawArgs.transaction_id.trim() : undefined;
      const op = ctx.findOperation ? await ctx.findOperation(requestedId) : null;
      if (!op) {
        const msg = "Solo puedo deshacer movimientos creados por el asistente en las últimas 24 horas.";
        return { reply: msg, dataText: msg };
      }
      if (!isWithin24Hours(op.created_at, ctx.now)) {
        const msg = "Pasaron más de 24 horas desde que se registró ese movimiento. Eliminalo desde la pantalla de Movimientos.";
        return { reply: msg, dataText: msg };
      }

      // Fetch movement details BEFORE deleting so we can name amount, account, and note!
      const [txRes, accounts] = await Promise.all([
        ctx.client
          .from("transactions")
          .select("id,kind,amount::text,currency_code,account_id,note,occurred_at")
          .eq("user_id", ctx.userId)
          .eq("id", op.transaction_id)
          .maybeSingle(),
        listOwnAccounts(ctx.client, ctx.userId),
      ]);

      const tx = txRes.data as {
        id: string;
        kind: string;
        amount: string;
        currency_code: string;
        account_id: string | null;
        note: string | null;
        occurred_at: string;
      } | null;

      if (!tx) {
        const msg = "No encontré ese movimiento (puede que ya haya sido eliminado).";
        return { reply: msg, dataText: msg };
      }

      const accountName = tx.account_id ? (accounts.find((a) => a.id === tx.account_id)?.name ?? null) : null;

      // Item 10: If user asks to undo again immediately after an undo (without explicit id), show next movement and ask confirmation!
      if (!requestedId && ctx.lastToolCalled === "deshacer_movimiento") {
        const label = tx.kind === "income" ? "ingreso" : "gasto";
        const accPart = accountName ? ` en ${accountName}` : "";
        const notePart = tx.note ? ` («${tx.note}»)` : "";
        const reply = `Acabás de deshacer un movimiento. El siguiente disponible para deshacer es el ${label} de ${formatChatMoney(decimalToCents(tx.amount), tx.currency_code)}${accPart}${notePart}. ¿Querés deshacerlo también? Respondé «sí» para confirmar o «no» para cancelar.`;
        return {
          reply,
          dataText: reply,
          pendingAction: {
            type: "confirm_undo",
            actionId: randomUUID(),
            transactionId: tx.id,
            kind: tx.kind,
            amount: tx.amount,
            currency: tx.currency_code,
            accountName,
            note: tx.note,
            dateISO: String(tx.occurred_at).slice(0, 10),
          },
        };
      }

      return finalizeUndo(ctx, {
        transactionId: tx.id,
        kind: tx.kind,
        amount: tx.amount,
        currency: tx.currency_code,
        accountName,
        note: tx.note,
      });
    }

    case "recordar_cuenta_habitual": {
      const currentText = ctx.userTexts[ctx.userTexts.length - 1] ?? "";
      if (/\b(?:no|nunca|deja|dejes|olvida|olvidate|olvides|saca|borra|quita)\b/.test(foldText(currentText))) {
        const msg = "No cambié nada. Para que deje de usar una cuenta habitual, tocá «Olvidar» en Ajustes, en la sección Asistente.";
        return { reply: msg, dataText: msg };
      }
      const accounts = await listOwnAccounts(ctx.client, ctx.userId);
      if (accounts.length === 0) {
        const msg = "Todavía no tenés cuentas creadas. Creá una cuenta en Patrimonio primero.";
        return { reply: msg, dataText: msg };
      }
      const accountRes = resolveAccount(
        [currentText],
        accounts,
        typeof rawArgs.cuenta === "string" ? rawArgs.cuenta : null,
      );
      if (accountRes.status === "missing") {
        const opts = accounts.map((a) => `${a.name} (${a.currency_code})`).join(", ");
        const msg = `No encontré esa cuenta. Indicame una de tus cuentas: ${opts}.`;
        return { reply: msg, dataText: msg };
      }
      if (accountRes.status === "ambiguous") {
        const opts = accountRes.candidates.map((a) => `${a.name} (${a.currency_code})`).join(", ");
        const msg = `Coincide con más de una cuenta. ¿Cuál querés dejar como habitual: ${opts}?`;
        return { reply: msg, dataText: msg };
      }
      const account = accountRes.account;
      const saved = await saveDefaultAccountMemory(ctx.client, ctx.userId, {
        accountId: account.id,
        currencyCode: account.currency_code,
      });
      if (!saved.ok) {
        return { reply: saved.error, dataText: saved.error };
      }
      const currencyWord = account.currency_code === "USD" ? "dólares" : "pesos";
      const reply = `Dale. Si no nombrás la cuenta, voy a usar ${account.name} para los movimientos en ${currencyWord}.`;
      return { reply, dataText: reply, didChangeMemories: true };
    }

    default: {
      const msg = "Esa acción no está disponible en el asistente.";
      return { reply: msg, dataText: msg };
    }
  }
}
