export type OwnAccountRef = {
  id: string;
  name: string;
  currency_code?: string;
  currency?: string;
};

function words(text: string): string[] {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/\p{L}+/gu) ?? [];
}

function normalizePhrase(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function containsWholePhrase(haystack: string, needle: string): boolean {
  if (!haystack || !needle) return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

const TRANSFER_TOKENS = new Set([
  "transferencia",
  "transferencias",
  "transf",
  "traspaso",
  "traspasos",
  "debin",
]);

const EXPLICIT_OWN_PHRASES = [
  "transferencia inmediata coe",
  "adelanto para transf",
  "entre cuentas propias",
  "cuenta propia",
];

const ENTITY_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ["arq", "dolarapp", "dolar app", "financewind"],
  ["mercado pago", "mercadopago"],
  ["naranja x", "naranjax"],
  ["bna", "banco nacion", "banco de la nacion", "banco de la nacion argentina"],
  ["uala"],
  ["personal pay"],
  ["cuenta dni"],
  ["prex"],
  ["brubank"],
  ["banco galicia", "galicia"],
  ["banco santander", "santander"],
  ["bbva", "banco frances"],
  ["banco macro", "macro"],
  ["banco provincia", "bapro"],
  ["banco ciudad"],
  ["icbc"],
  ["banco credicoop", "credicoop"],
  ["banco patagonia", "patagonia"],
  ["supervielle"],
];

const FX_TRANSFER_RAILS = ["dolarapp", "dolar app", "financewind"];

function stripCurrency(name: string): string {
  return name.replace(/(?:\s*\((?:ars|usd)\)|\s+(?:ars|usd))$/i, "").trim();
}

export function hasTransferSignal(description: string): boolean {
  const phrase = normalizePhrase(description);
  if (EXPLICIT_OWN_PHRASES.some(item => containsWholePhrase(phrase, item))) return true;
  if (FX_TRANSFER_RAILS.some(rail => containsWholePhrase(phrase, rail))) return true;
  return words(description).some(word => TRANSFER_TOKENS.has(word));
}

function hasExplicitOwnIndicator(description: string): boolean {
  const phrase = normalizePhrase(description);
  return EXPLICIT_OWN_PHRASES.some(item => containsWholePhrase(phrase, item));
}

function matchesOwnerTokens(description: string, owner: string): boolean {
  const name = words(owner);
  const tokens = words(description);
  if (name.length < 2 || tokens.length < name.length) return false;

  const lastIndex = tokens.length - 1;
  const maxWindow = Math.min(tokens.length, name.length + 2);

  for (let start = 0; start <= tokens.length - name.length; start++) {
    const end = Math.min(tokens.length, start + maxWindow);
    const used = new Set<number>();
    const remainingOwner: string[] = [];

    // First pass: exact matches inside the bounded window.
    for (const ownerToken of name) {
      let matchedIndex = -1;
      for (let idx = start; idx < end; idx++) {
        if (!used.has(idx) && tokens[idx] === ownerToken) {
          matchedIndex = idx;
          break;
        }
      }
      if (matchedIndex !== -1) {
        used.add(matchedIndex);
      } else {
        remainingOwner.push(ownerToken);
      }
    }

    if (remainingOwner.length === 0) return true;

    // Second pass: allow a single bank-truncated token ONLY at the very end of the description (prefix >= 5 letters).
    if (remainingOwner.length === 1 && end - 1 === lastIndex && !used.has(lastIndex)) {
      const lastToken = tokens[lastIndex];
      const ownerToken = remainingOwner[0];
      if (
        lastToken.length >= 5 &&
        ownerToken.length > lastToken.length &&
        ownerToken.startsWith(lastToken)
      ) {
        return true;
      }
    }
  }

  return false;
}

function accountMatchesDescription(accountName: string, normalizedDesc: string): boolean {
  const base = normalizePhrase(stripCurrency(accountName));
  if (base.length >= 3 && containsWholePhrase(normalizedDesc, base)) return true;

  for (const group of ENTITY_ALIAS_GROUPS) {
    const accountInGroup = group.some(alias => base === alias || containsWholePhrase(base, alias));
    if (accountInGroup && group.some(alias => containsWholePhrase(normalizedDesc, alias))) {
      return true;
    }
  }
  return false;
}

export function inferCounterpartyAccount(
  description: string,
  currentAccountId: string,
  currency: string,
  accounts: readonly OwnAccountRef[],
): string | null {
  const normalizedDesc = normalizePhrase(description);
  if (!normalizedDesc) return null;

  const candidates = accounts.filter(account => {
    const acctCurrency = account.currency_code ?? account.currency;
    if (acctCurrency && acctCurrency !== currency) return false;
    if (currentAccountId && account.id === currentAccountId) return false;
    return accountMatchesDescription(account.name, normalizedDesc);
  });

  return candidates.length === 1 ? candidates[0].id : null;
}

export function suggestsOwnTransfer(
  description: string,
  owner: string,
  ownAccounts: readonly OwnAccountRef[] = [],
  currentAccountId = "",
): boolean {
  if (hasExplicitOwnIndicator(description)) return true;

  const transferCue = hasTransferSignal(description);
  if (!transferCue) return false;

  if (matchesOwnerTokens(description, owner)) return true;

  if (ownAccounts.length > 0) {
    const normalizedDesc = normalizePhrase(description);
    const mentionsOtherOwnAccount = ownAccounts.some(account => {
      if (currentAccountId && account.id === currentAccountId) return false;
      return accountMatchesDescription(account.name, normalizedDesc);
    });
    if (mentionsOtherOwnAccount) return true;
  }

  return false;
}

const NOISE_NAME_TOKENS = new Set([
  "de", "a", "para", "por", "en", "el", "la", "los", "las", "del",
  "op", "cta", "cuenta", "cbu", "cvu", "alias", "transf", "transferencia",
  "banco", "mercado", "pago", "mercadopago", "naranja", "bna", "bbva", "arq",
  "dolarapp", "financewind", "tarjeta", "cuotas",
]);

function extractTransferPartyTokens(description: string): { direction: "sent" | "received"; tokens: string[] } | null {
  const normalized = description
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
  const sent = normalized.match(/transferencia(?:s)?\s+enviada(?:s)?(?:\s+a)?\s+(.+)/i);
  const received = !sent ? normalized.match(/transferencia(?:s)?\s+recibida(?:s)?(?:\s+de)?\s+(.+)/i) : null;
  const match = sent ?? received;
  if (!match) return null;

  // Strip trailing metadata after separators like ·, (, -, or numeric operation codes.
  const segment = match[1].split(/[·(\d]/)[0] ?? "";
  const tokens = words(segment).filter(token => !NOISE_NAME_TOKENS.has(token));
  if (tokens.length < 2 || tokens.length > 5) return null;
  return { direction: sent ? "sent" : "received", tokens };
}

function titleCaseTokens(tokens: string[]): string {
  return tokens.map(token => token.charAt(0).toUpperCase() + token.slice(1)).join(" ");
}

/**
 * Auto-infer the account owner's full name from statement rows when the same full name
 * appears in both "Transferencia enviada <NAME>" and "Transferencia recibida <NAME>".
 */
export function inferOwnerFromRows(rows: readonly { description: string }[]): string {
  const candidates = new Map<string, { tokens: string[]; sent: number; received: number }>();

  for (const row of rows) {
    const extracted = extractTransferPartyTokens(row.description ?? "");
    if (!extracted) continue;
    const key = [...extracted.tokens].sort().join(" ");
    const entry = candidates.get(key) ?? { tokens: extracted.tokens, sent: 0, received: 0 };
    if (extracted.direction === "sent") entry.sent++;
    else entry.received++;
    candidates.set(key, entry);
  }

  let best: { tokens: string[]; total: number } | null = null;
  for (const entry of candidates.values()) {
    if (entry.sent === 0 || entry.received === 0) continue;
    const total = entry.sent + entry.received;
    if (!best || total > best.total || (total === best.total && entry.tokens.length > best.tokens.length)) {
      best = { tokens: entry.tokens, total };
    }
  }

  return best ? titleCaseTokens(best.tokens) : "";
}
