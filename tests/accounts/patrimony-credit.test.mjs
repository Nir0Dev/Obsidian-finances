import assert from "node:assert/strict";
import test from "node:test";
import { derivePatrimonyAccounts, summarizeConvertedPatrimony } from "../../src/features/accounts/patrimony.ts";

test("Patrimonio excludes configured and historical credit accounts but keeps the bank debit", () => {
  const ownAccounts = [
    ["bank", "bank", "ARS", "100000"],
    ["wallet", "wallet", "USD", "50"],
    ["configured-card", "credit", "ARS", "0"],
    ["legacy-card", "credit", "USD", "-400"],
  ].map(([id, kind, currency_code, opening_balance]) => ({ id, kind, currency_code, opening_balance, name: id }));
  const movements = [
    { account_id: "configured-card", kind: "expense", currency_code: "ARS", amount: "14500" },
    { account_id: "bank", transfer_account_id: "configured-card", kind: "transfer", currency_code: "ARS", amount: "10000" },
  ];
  const { accounts, balances } = derivePatrimonyAccounts(ownAccounts, movements);
  assert.deepEqual(accounts.map(account => account.id), ["bank", "wallet"]);
  assert.equal(balances.get("bank"), 9000000n);
  for (const [currency, expected] of [["ARS", 14000000n], ["USD", 14000n]]) {
    const summary = summarizeConvertedPatrimony(accounts, balances, currency, "1000");
    assert.equal(summary.total, expected);
    assert.deepEqual(summary.slices.map(slice => slice.id).sort(), ["bank", "wallet"]);
  }
});
