import { parsePositiveAmount } from "../../lib/money.ts";

export const CARD_NETWORKS = ["visa", "mastercard", "amex", "other"] as const;
export type CardNetwork = (typeof CARD_NETWORKS)[number];

// Values travel as text, like every other import field; "" means "not configured".
export type ImportCard = {
  bank: string;
  network: CardNetwork;
  last_four: string;
  credit_limit: string;
  closing_day: string;
  due_day: string;
  tracking_from: string;
};

export const CARD_SHEET_COLUMNS = [
  "Banco emisor",
  "Red",
  "Últimos 4",
  "Límite de crédito",
  "Día de cierre",
  "Día de vencimiento",
  "Seguimiento desde",
] as const;

export const CARD_FIELDS = [
  "bank",
  "network",
  "last_four",
  "credit_limit",
  "closing_day",
  "due_day",
  "tracking_from",
] as const satisfies readonly (keyof ImportCard)[];

const NETWORK_LABELS: Record<CardNetwork, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "American Express",
  other: "Otra",
};

export function cardNetworkLabel(network: CardNetwork): string {
  return NETWORK_LABELS[network];
}

export function networkFromText(text: string): CardNetwork {
  if (/\bvisa\b/i.test(text)) return "visa";
  if (/\bmaster(?:card)?\b/i.test(text)) return "mastercard";
  if (/\b(?:amex|american express)\b/i.test(text)) return "amex";
  return "other";
}

// Older exports wrote every credit card as "Otra". The name is the only remaining clue.
export function looksLikeCreditCard(name: string): boolean {
  if (/d[eé]bito|debit|prepag/i.test(name)) return false;
  return networkFromText(name) !== "other" || /tarjeta de cr[eé]dito/i.test(name);
}

function day(value: string): string {
  return /^\d{1,2}$/.test(value) && Number(value) >= 1 && Number(value) <= 31 ? String(Number(value)) : "";
}

// Files are untrusted: keep only values the card can store and leave the rest for the user to complete.
export function normalizeImportCard(raw: Partial<Record<keyof ImportCard, unknown>>, name: string): ImportCard {
  const text = (field: keyof ImportCard) => String(raw[field] ?? "").trim();
  const network = text("network");
  const known = CARD_NETWORKS.find(item => item === network.toLowerCase() || NETWORK_LABELS[item].toLowerCase() === network.toLowerCase());
  const tracking = text("tracking_from");
  const trackingDate = new Date(`${tracking}T12:00:00Z`);
  return {
    bank: text("bank").slice(0, 120),
    network: known ?? networkFromText(network || name),
    last_four: /^\d{4}$/.test(text("last_four")) ? text("last_four") : "",
    credit_limit: parsePositiveAmount(text("credit_limit")) ?? "",
    closing_day: day(text("closing_day")),
    due_day: day(text("due_day")),
    tracking_from: /^\d{4}-\d{2}-\d{2}$/.test(tracking) && Number.isFinite(trackingDate.getTime()) &&
      trackingDate.toISOString().slice(0, 10) === tracking ? tracking : "",
  };
}

// The CSV has a fixed header, so account rows carry the card settings in their unused description cell.
export function encodeCardCell(card: ImportCard | undefined): string {
  return card ? JSON.stringify(card) : "";
}

export function decodeCardCell(cell: string, name: string): ImportCard {
  try {
    const value: unknown = JSON.parse(cell);
    if (value && typeof value === "object" && !Array.isArray(value)) return normalizeImportCard(value, name);
  } catch {
    // Older files leave this cell empty.
  }
  return normalizeImportCard({}, name);
}
