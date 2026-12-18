import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paymentProvider, paymentProviders } from "../../src/features/accounts/payment-providers.ts";
import {
  AccountDataError,
  accountErrorMessage,
  createOwnAccount,
  deleteOwnAccount,
  formatAccountBalance,
  listOwnAccounts,
  parseAccountId,
  parseAccountInput,
  parseAccountUpdateInput,
  updateOwnAccount,
  updateOwnAccountWithBalance,
} from "../../src/features/accounts/accounts.ts";
import { summarizeConvertedPatrimony, summarizePatrimony, unassignedMovementsNet } from "../../src/features/accounts/patrimony.ts";
import { createClerkSupabaseClient } from "../../src/lib/supabase/client.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const INPUT = {
  name: "Mercado Pago", kind: "cash", currency_code: "ARS", opening_balance: "1500.25",
  icon: null, icon_color: null,
};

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
    icon: null, icon_color: null,
  });
  valid.set("icon", "wallet");
  valid.set("icon_color", "#3987e5");
  assert.deepEqual(parseAccountInput(valid).value, {
    name: "Mercado Pago", kind: "wallet", currency_code: "ARS", opening_balance: "123456789012345678.90",
    icon: "wallet", icon_color: "#3987e5",
  });
  valid.set("icon", "wallet");
  valid.set("icon_color", "");
  assert.ok(parseAccountInput(valid).error, "Debe rechazar un icono sin color");
  valid.set("icon", "<script>");
  valid.set("icon_color", "#3987e5");
  assert.ok(parseAccountInput(valid).error, "Debe rechazar un icono inválido");
  valid.set("icon", "");
  valid.set("icon_color", "");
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

test("valida la edición con saldo actual e icono opcional", () => {
  const form = new FormData();
  form.set("id", ID);
  form.set("name", " Cuenta sueldo ");
  form.set("kind", "bank");
  form.set("currency_code", "ARS");
  form.set("balance", "-1500,5");
  form.set("icon", "bank");
  form.set("icon_color", "#3987e5");
  assert.deepEqual(parseAccountUpdateInput(form), {
    id: ID,
    value: {
      name: "Cuenta sueldo", kind: "bank", currency_code: "ARS", balance: "-1500.50",
      icon: "bank", icon_color: "#3987e5",
    },
  });
  form.set("id", "id-ajeno");
  assert.ok(parseAccountUpdateInput(form).error);
  form.set("id", ID);
  form.set("balance", "1.234,56");
  assert.ok(parseAccountUpdateInput(form).error);
  form.set("balance", "0");
  form.set("icon", "");
  form.set("icon_color", "");
  assert.equal(parseAccountUpdateInput(form).value.icon, null);
});

test("actualiza la cuenta con su saldo mediante una RPC atómica", async () => {
  await withMockSupabase(async (request) => {
    assert.equal(request.method, "POST");
    assert.equal(new URL(request.url).pathname, "/rest/v1/rpc/update_account_with_balance");
    assert.deepEqual(await request.json(), {
      p_account_id: ID,
      p_name: "Mercado Pago",
      p_kind: "wallet",
      p_currency_code: "ARS",
      p_icon: "wallet",
      p_icon_color: "#3987e5",
      p_balance: "0.00",
    });
    return new Response(null, { status: 204 });
  }, async (client) => updateOwnAccountWithBalance(client, ID, {
    name: "Mercado Pago", kind: "wallet", currency_code: "ARS", balance: "0.00",
    icon: "wallet", icon_color: "#3987e5",
  }));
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

test("suma al patrimonio los movimientos sin método de pago", () => {
  const net = unassignedMovementsNet([
    { kind: "income", account_id: null, currency_code: "ARS", amount: "500.00" },
    { kind: "expense", account_id: null, currency_code: "ARS", amount: "200.00" },
    { kind: "expense", account_id: "a1", currency_code: "ARS", amount: "100.00" },
    { kind: "transfer", account_id: null, currency_code: "ARS", amount: "300.00" },
    { kind: "income", account_id: null, currency_code: "USD", amount: "10.00" },
  ]);
  assert.equal(net.get("ARS"), 30_000n);
  assert.equal(net.get("USD"), 1_000n);

  const accounts = [
    { id: "a1", user_id: "u", name: "Mercado Pago", kind: "wallet", currency_code: "ARS", opening_balance: "0.00", created_at: "", updated_at: "" },
    { id: "a2", user_id: "u", name: "Ahorros USD", kind: "bank", currency_code: "USD", opening_balance: "0.00", created_at: "", updated_at: "" },
  ];
  const balances = new Map([["a1", 120_000_00n], ["a2", 100_00n]]);

  const inArs = summarizePatrimony(accounts, balances, new Map([["ARS", 30_000n]]));
  const ars = inArs.find(item => item.currency === "ARS");
  assert.equal(ars.total, 120_300_00n);
  assert.equal(ars.slices.length, 2);
  assert.equal(ars.slices[1].id, "unassigned");
  assert.equal(ars.slices[1].name, "Sin método de pago");
  assert.equal(ars.slices[1].balance, 30_000n);
  assert.equal(ars.slices[1].endBp, 10000);

  const converted = summarizeConvertedPatrimony(accounts, balances, "ARS", "1200", new Map([["ARS", 30_000n]]));
  assert.equal(converted.total, 24_030_000n);
  assert.equal(converted.slices.at(-1).name, "Sin método de pago");
  assert.equal(converted.slices.at(-1).balance, 30_000n);
  assert.equal(converted.slices.at(-1).endBp, 10000);

  const negative = summarizePatrimony(accounts, balances, new Map([["ARS", -30_000n]]));
  const negativeArs = negative.find(item => item.currency === "ARS");
  assert.equal(negativeArs.total, 119_700_00n);
  assert.equal(negativeArs.negativeCount, 1);
  assert.equal(negativeArs.slices.length, 1);
});

test("resuelve logos y alias de billeteras y bancos digitales de Argentina", () => {
  for (const provider of paymentProviders) {
    const svgPath = path.join(process.cwd(), "public", "payment-logos", `${provider.logo}.svg`);
    assert.ok(existsSync(svgPath), `Falta el SVG para ${provider.name}: ${svgPath}`);
    assert.equal(paymentProvider(provider.name)?.logo, provider.logo, `No resolvió por nombre: ${provider.name}`);
  }

  const cases = [
    ["Lemon Cash", "lemon"],
    ["Cuenta Fiwind ARS", "fiwind"],
    ["Belo App", "belo"],
    ["DolarApp USD", "arq"],
    ["ARQ", "arq"],
    ["Buen Bit", "buenbit"],
    ["Ripio Card", "ripio"],
    ["Bitso", "bitso"],
    ["Astro Pay", "astropay"],
    ["Decrypto", "decrypto"],
    ["Binance Pay", "binance"],
    ["Brubank USD", "brubank"],
    ["Bru", "brubank"],
    ["Cocos Capital", "cocos"],
    ["Cocos Pay", "cocos"],
    ["InvertirOnline", "iol"],
    ["IOL", "iol"],
    ["Balanz Capital", "balanz"],
    ["Rebanking", "reba"],
    ["Buepp", "buepp"],
    ["Bueep", "buepp"],
    ["BNA+", "bna-mas"],
    ["BNA Mas", "bna-mas"],
    ["BNA Plus", "bna-mas"],
    ["Banco Nación", "banco-nacion"],
    ["BNA", "banco-nacion"],
    ["YOY ICBC", "yoy"],
  ];

  for (const [input, expectedLogo] of cases) {
    assert.equal(paymentProvider(input)?.logo, expectedLogo, `Alias falló para "${input}"`);
  }

  assert.equal(paymentProvider("Satoshi Tango"), undefined);
  assert.equal(paymentProvider("LB Finanzas"), undefined);
});
