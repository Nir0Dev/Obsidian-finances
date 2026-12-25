import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { cardPaymentExceedsBalance } from "../../src/features/credit-cards/repository.ts";

const REQUEST = "33333333-3333-4333-8333-333333333333";
const SOURCE = "11111111-1111-4111-8111-111111111111";
const OWNER = "user_synthetic_a";

function exceeds(amount, recorded = false) {
  const client = createClient("https://example.supabase.co", "sb_publishable_synthetic", {
    global: { fetch: async source => {
      const url = new URL(source);
      assert.equal(url.searchParams.get("user_id"), `eq.${OWNER}`);
      const body = url.pathname.endsWith("/credit_card_payments") ? (recorded ? [{ id: REQUEST }] : [])
        : url.pathname.endsWith("/accounts") ? [{ id: SOURCE, kind: "bank", currency_code: "ARS", opening_balance: "100.00" }]
        : [{ account_id: SOURCE, transfer_account_id: null, currency_code: "ARS", kind: "expense", amount: "40.00" }];
      return Response.json(body);
    } },
  });
  return cardPaymentExceedsBalance(client, OWNER, REQUEST, SOURCE, amount);
}

test("el pago de tarjeta no puede superar el saldo de la cuenta de origen", async () => {
  assert.equal(await exceeds("60.00"), false);
  assert.equal(await exceeds("60.01"), true);
});

test("reintentar un pago ya registrado no se rechaza por saldo", async () => {
  assert.equal(await exceeds("60.01", true), false);
});
