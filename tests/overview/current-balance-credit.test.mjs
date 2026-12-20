import assert from "node:assert/strict";
import test from "node:test";
import { consolidateCurrentBalance, summarizeDashboard } from "../../src/features/overview/dashboard.ts";
import { unassignedMovementsNet } from "../../src/features/accounts/patrimony.ts";
import { calculateBalances } from "../../src/lib/money.ts";

test("Inicio excludes card balances in ARS and USD, preserves activity and counts bank payments once", () => {
  const accounts = [
    { id: "bank", kind: "bank", currency_code: "ARS", opening_balance: "100000" },
    { id: "card", kind: "credit", currency_code: "ARS", opening_balance: "-2000" },
    { id: "usd-card", kind: "credit", currency_code: "USD", opening_balance: "-50" },
    { id: "overpaid-card", kind: "credit", currency_code: "ARS", opening_balance: "1500" },
  ];
  const purchase = { account_id: "card", kind: "expense", currency_code: "ARS", amount: "7000" };
  const payment = { account_id: "bank", transfer_account_id: "card", kind: "transfer", currency_code: "ARS", amount: "4000" };
  const cash = { account_id: null, kind: "income", currency_code: "ARS", amount: "100" };
  const ledger = [purchase, payment, cash];
  const summaries = summarizeDashboard(accounts, calculateBalances(accounts, ledger), [purchase, cash], unassignedMovementsNet(ledger));
  assert.equal(consolidateCurrentBalance(summaries, "ARS", null), 9610000n);
  assert.equal(consolidateCurrentBalance(summaries, "USD", "1000"), 9610n);
  assert.deepEqual(summaries.find(s => s.currency === "ARS"), {
    currency: "ARS", balance: 9610000n, income: 10000n, expense: 700000n,
  });
  const cardsOnly = accounts.filter(account => account.kind === "credit");
  const cards = summarizeDashboard(cardsOnly, calculateBalances(cardsOnly, [purchase]), [purchase]);
  assert.equal(consolidateCurrentBalance(cards, "USD", null), 0n);
});
