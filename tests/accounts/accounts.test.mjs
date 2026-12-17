import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AccountDataError,
  accountErrorMessage,
  createOwnAccount,
  deleteOwnAccount,
  formatAccountBalance,
  listOwnAccounts,
  parseAccountId,
  parseAccountInput,
  updateOwnAccount,
} from "../../src/features/accounts/accounts.ts";
import { summarizeConvertedPatrimony } from "../../src/features/accounts/patrimony.ts";
import { createClerkSupabaseClient } from "../../src/lib/supabase/client.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const INPUT = { name: "Mercado Pago", kind: "cash", currency_code: "ARS", opening_balance: "1500.25" };

async function withMockSupabase(handler, run) {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const originalFetch = globalThis.fetch;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_synthetic";
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    assert.equal(request.headers.get("authorization"), "Bearer synthetic-clerk-session-token");
    assert.equal(request.headers.get("apikey"), "sb_publishable_synthetic");
    return handler(request);
  };
  try {
    return await run(createClerkSupabaseClient(async () => "synthetic-clerk-session-token"));
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = originalKey;
  }
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
}

test("valida campos y conserva el importe como decimal exacto", () => {
  const valid = new FormData();
  valid.set("name", "  Mercado Pago  ");
  valid.set("kind", "wallet");
  valid.set("currency_code", "ARS");
  valid.set("opening_balance", "123456789012345678,90");
  assert.deepEqual(parseAccountInput(valid).value, {
    name: "Mercado Pago", kind: "wallet", currency_code: "ARS", opening_balance: "123456789012345678.90",
  });
  valid.set("kind", "other");
  assert.equal(parseAccountInput(valid).value.kind, "other");
  for (const amount of ["NaN", "Infinity", "1.234,56", "0.001", "1000000000000000000", ""]) {
    valid.set("opening_balance", amount);
    assert.ok(parseAccountInput(valid).error, `Debe rechazar ${amount}`);
  }
  valid.set("opening_balance", "0");
  valid.set("name", "   ");
  assert.ok(parseAccountInput(valid).error);
  valid.set("name", "Cuenta");
  valid.set("kind", "hacked");
  assert.ok(parseAccountInput(valid).error);
  valid.set("kind", "cash");
  valid.set("currency_code", "EUR");
  assert.ok(parseAccountInput(valid).error);
  assert.equal(parseAccountId(ID), ID);
  assert.equal(parseAccountId("id-ajeno"), null);
  assert.equal(formatAccountBalance("-123456789012345678.90", "ARS"), "−ARS 123.456.789.012.345.678,90");
});

test("crea una cuenta con token Clerk y sin aceptar user_id del formulario", async () => {
  await withMockSupabase(async (request) => {
    assert.equal(request.method, "POST");
    assert.equal(new URL(request.url).pathname, "/rest/v1/accounts");
    const body = await request.json();
    assert.deepEqual(body, INPUT);
    assert.ok(!Object.hasOwn(body, "user_id"));
    return new Response(null, { status: 201 });
  }, async (client) => createOwnAccount(client, INPUT));
});

test("consulta solo cuentas propias y lee NUMERIC como texto", async () => {
  await withMockSupabase((request) => {
    const url = new URL(request.url);
    assert.equal(request.method, "GET");
    assert.equal(url.searchParams.get("user_id"), "eq.user_test_a");
    assert.match(url.searchParams.get("select"), /opening_balance::text/);
    return jsonResponse([{ id: ID, ...INPUT, created_at: "2026-11-10T00:00:00Z" }]);
  }, async (client) => {
    const rows = await listOwnAccounts(client, "user_test_a");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].opening_balance, "1500.25");
  });
});

test("edita una cuenta propia filtrando id y propietario", async () => {
  await withMockSupabase(async (request) => {
    const url = new URL(request.url);
    assert.equal(request.method, "PATCH");
    assert.equal(url.searchParams.get("id"), `eq.${ID}`);
    assert.equal(url.searchParams.get("user_id"), "eq.user_test_a");
    assert.deepEqual(await request.json(), INPUT);
    return jsonResponse({ id: ID });
  }, async (client) => updateOwnAccount(client, "user_test_a", ID, INPUT));
});

test("rechaza editar una cuenta ajena o inexistente", async () => {
  await withMockSupabase((request) => {
    const url = new URL(request.url);
    assert.equal(url.searchParams.get("user_id"), "eq.user_test_b");
    return jsonResponse([]);
  }, async (client) => {
    await assert.rejects(updateOwnAccount(client, "user_test_b", ID, INPUT), (error) => {
      assert.equal(error.code, "not_found");
      return true;
    });
  });
});

test("elimina una cuenta propia filtrando id y propietario", async () => {
  await withMockSupabase((request) => {
    const url = new URL(request.url);
    assert.equal(request.method, "DELETE");
    assert.equal(url.searchParams.get("id"), `eq.${ID}`);
    assert.equal(url.searchParams.get("user_id"), "eq.user_test_a");
    return jsonResponse({ id: ID });
  }, async (client) => deleteOwnAccount(client, "user_test_a", ID));
});

test("rechaza eliminar una cuenta ajena o inexistente", async () => {
  await withMockSupabase((request) => {
    assert.equal(new URL(request.url).searchParams.get("user_id"), "eq.user_test_b");
    return jsonResponse([]);
  }, async (client) => {
    await assert.rejects(deleteOwnAccount(client, "user_test_b", ID), { code: "not_found" });
  });
});

test("informa un error de Supabase al consultar", async () => {
  await withMockSupabase(() => jsonResponse({ code: "PGRST100", message: "Invalid query" }, 400), async (client) => {
    await assert.rejects(listOwnAccounts(client, "user_test_a"), { code: "PGRST100" });
  });
});

test("traduce errores de Supabase sin mostrar detalles internos", async () => {
  await withMockSupabase(() => jsonResponse({ code: "23503", message: "foreign key detail" }, 409), async (client) => {
    await assert.rejects(deleteOwnAccount(client, "user_test_a", ID), (error) => {
      assert.ok(error instanceof AccountDataError);
      assert.equal(accountErrorMessage(error, "delete"), "La cuenta tiene movimientos asociados y no puede eliminarse.");
      return true;
    });
  });
  assert.match(accountErrorMessage(new AccountDataError("23514")), /restricciones/);
  assert.match(accountErrorMessage(new Error("connection failed")), /conectar con Supabase/);
});

test("identifica una configuración pública de Supabase ausente sin mostrar valores", () => {
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const oldKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const oldAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  try {
    assert.throws(() => createClerkSupabaseClient(async () => null), { name: "SupabaseConfigurationError" });
    const error = new Error();
    error.name = "SupabaseConfigurationError";
    assert.match(accountErrorMessage(error), /\.env\.local/);
  } finally {
    if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl;
    if (oldKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = oldKey;
    if (oldAnonKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = oldAnonKey;
  }
});

test("resume el patrimonio total unificando cuentas y convirtiendo entre ARS y USD", () => {
  const accounts = [
    { id: "a1", user_id: "u", name: "Mercado Pago", kind: "wallet", currency_code: "ARS", opening_balance: "0.00", created_at: "", updated_at: "" },
    { id: "a2", user_id: "u", name: "Ahorros USD", kind: "bank", currency_code: "USD", opening_balance: "0.00", created_at: "", updated_at: "" },
    { id: "a3", user_id: "u", name: "Tarjeta", kind: "credit", currency_code: "ARS", opening_balance: "0.00", created_at: "", updated_at: "" },
  ];
  const balances = new Map([
    ["a1", 120_000_00n],
    ["a2", 100_00n],
    ["a3", -20_000_00n],
  ]);

  const inArs = summarizeConvertedPatrimony(accounts, balances, "ARS", "1200");
  assert.equal(inArs.currency, "ARS");
  assert.equal(inArs.total, 220_000_00n);
  assert.equal(inArs.negativeCount, 1);
  assert.equal(inArs.slices.length, 2);
  assert.equal(inArs.slices[0].name, "Mercado Pago");
  assert.equal(inArs.slices[1].name, "Ahorros USD (USD)");
  assert.equal(inArs.slices[0].startBp, 0);
  assert.equal(inArs.slices[0].endBp, 5000);
  assert.equal(inArs.slices[1].endBp, 10000);

  const inUsd = summarizeConvertedPatrimony(accounts, balances, "USD", "1200");
  assert.equal(inUsd.currency, "USD");
  assert.equal(inUsd.total, 183_33n);
  assert.equal(inUsd.negativeCount, 1);
  assert.equal(inUsd.slices[0].name, "Mercado Pago (ARS)");
  assert.equal(inUsd.slices[1].name, "Ahorros USD");
});
