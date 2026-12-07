const DECIMAL = /^(-?)(0|[1-9]\d{0,17})(?:[.,](\d{1,2}))?$/;

export function decimalToCents(value: string): bigint {
  const match = DECIMAL.exec(value);
  if (!match) throw new Error("Importe decimal inválido");
  const cents = BigInt(match[2]) * 100n + BigInt((match[3] ?? "").padEnd(2, "0") || "0");
  return match[1] ? -cents : cents;
}

export function centsToDecimal(value: bigint): string {
  const sign = value < 0n ? "-" : "";
  const absolute = value < 0n ? -value : value;
  return `${sign}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}

export function parsePositiveAmount(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!DECIMAL.test(trimmed)) return null;
  const cents = decimalToCents(trimmed);
  return cents > 0n ? centsToDecimal(cents) : null;
}

export function formatMoney(cents: bigint, currency: string): string {
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;
  const grouped = String(absolute / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${negative ? "−" : ""}${currency} ${grouped},${String(absolute % 100n).padStart(2, "0")}`;
}

export type BalanceAccount = { id: string; currency_code: string; opening_balance: string };
export type BalanceMovement = { account_id: string | null; transfer_account_id?: string | null; currency_code: string; kind: "income" | "expense" | "transfer"; amount: string };

export function calculateBalances(accounts: BalanceAccount[], movements: BalanceMovement[]): Map<string, bigint> {
  const balances = new Map(accounts.map((account) => [account.id, decimalToCents(account.opening_balance)]));
  const currencies = new Map(accounts.map((account) => [account.id, account.currency_code]));
  for (const movement of movements) {
    const amount = decimalToCents(movement.amount);
    if (amount <= 0n) throw new Error("Movimiento con importe inválido");
    if (!["income", "expense", "transfer"].includes(movement.kind)) throw new Error("Tipo de movimiento inválido");
    const apply = (id: string | null | undefined, delta: bigint) => {
      if (id == null) return;
      const current = balances.get(id);
      if (current === undefined || currencies.get(id) !== movement.currency_code) throw new Error("Movimiento con cuenta o moneda incompatible");
      balances.set(id, current + delta);
    };
    if (movement.kind === "transfer") {
      if (movement.account_id && movement.account_id === movement.transfer_account_id) throw new Error("Transferencia con destino incompatible");
      apply(movement.account_id, -amount);
      apply(movement.transfer_account_id, amount);
    } else {
      apply(movement.account_id, movement.kind === "income" ? amount : -amount);
    }
  }
  return balances;
}
