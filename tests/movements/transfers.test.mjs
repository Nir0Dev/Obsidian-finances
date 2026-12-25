import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { calculateBalances } from "../../src/lib/money.ts";
import { createOwnTransfer, parseTransferInput, TransferDataError } from "../../src/features/movements/transfers/transfers.ts";
import { createClerkSupabaseClient } from "../../src/lib/supabase/client.ts";

const SOURCE = "11111111-1111-4111-8111-111111111111";
const TARGET = "22222222-2222-4222-8222-222222222222";
const TARGET_USD = "44444444-4444-4444-8444-444444444444";
const ID = "33333333-3333-4333-8333-333333333333";
const OWNER = "user_synthetic_a";
const input = {
  id: ID,
  account_id: SOURCE,
  transfer_account_id: TARGET,
  amount: "15000.00",
  target_amount: null,
  note: null,
  occurred_at: "2026-11-23T12:00:00-03:00",
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function withMock(handler, run) {
  const previous = [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, globalThis.fetch];
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_synthetic";
  globalThis.fetch = async (source, init) => {
    const request = new Request(source, init);
    assert.equal(request.headers.get("authorization"), "Bearer synthetic-clerk-token");
    assert.equal(request.headers.get("apikey"), "sb_publishable_synthetic");
    return handler(request);
  };
  try { return await run(createClerkSupabaseClient(async () => "synthetic-clerk-token")); }
  finally {
    if (previous[0] === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previous[0];
    if (previous[1] === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = previous[1];
    globalThis.fetch = previous[2];
  }
}

test("valida el movimiento de saldo antes de tocar la base (incluyendo target_amount opcional)", () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({ ...input, amount: "15000,00", occurred_at: "2026-11-23", note: "  ahorro  " })) {
    form.set(key, value ?? "");
  }
  assert.deepEqual(parseTransferInput(form).value, { ...input, note: "ahorro" });

  form.set("target_amount", "10,50");
  assert.equal(parseTransferInput(form).value?.target_amount, "10.50");
  form.set("target_amount", "");

  for (const [field, invalid] of [["id", "no-uuid"], ["transfer_account_id", SOURCE], ["amount", "0"], ["amount", "-1"], ["amount", "1.234,00"], ["target_amount", "-5"], ["occurred_at", "2026-02-30"]]) {
    const old = form.get(field);
    form.set(field, invalid);
    assert.ok(parseTransferInput(form).error, field);
    form.set(field, old);
  }
});

test("createOwnTransfer invoca la RPC move_account_balance con token Clerk e idempotencia", async () => {
  let calls = 0;
  await withMock(async request => {
    const { pathname } = new URL(request.url);
    if (pathname.endsWith("/account_balance_moves")) return json(calls ? { request_id: ID } : null);
    if (pathname.endsWith("/accounts")) return json({ id: SOURCE, kind: "bank", currency_code: "ARS", opening_balance: calls ? "0.00" : "15000.00" });
    if (pathname.endsWith("/transactions")) return json([]);
    calls++;
    assert.equal(request.method, "POST");
    assert.match(new URL(request.url).pathname, /\/rpc\/move_account_balance$/);
    const body = await request.json();
    assert.equal(body.p_request_id, ID);
    assert.equal(body.p_source_account_id, SOURCE);
    assert.equal(body.p_target_account_id, TARGET);
    assert.equal(body.p_amount, "15000.00");
    assert.ok(!Object.hasOwn(body, "user_id"));
    return json({ expense_id: "e1", income_id: "i1", already_saved: calls > 1 });
  }, async client => {
    assert.equal(await createOwnTransfer(client, OWNER, input), "created");
    assert.equal(await createOwnTransfer(client, OWNER, input), "already_saved");
  });
  assert.equal(calls, 2);

  await withMock(
    request => request.method === "GET" ? json({ request_id: ID }) : json({ code: "23505", message: "Move request conflict" }, 409),
    client => assert.rejects(createOwnTransfer(client, OWNER, input), err => err instanceof TransferDataError && err.code === "conflict"),
  );
});

test("createOwnTransfer rechaza un importe mayor al saldo de origen sin llamar a la RPC", async () => {
  await withMock(request => {
    const { pathname } = new URL(request.url);
    assert.equal(request.method, "GET");
    if (pathname.endsWith("/account_balance_moves")) return json(null);
    if (pathname.endsWith("/accounts")) return json({ id: SOURCE, kind: "bank", currency_code: "ARS", opening_balance: "14999.99" });
    return json([]);
  }, client => assert.rejects(createOwnTransfer(client, OWNER, input), err => err instanceof TransferDataError && err.code === "insufficient_balance"));
});

test("SQL: move_account_balance crea par atómico expense + income idempotente, soporta ARS->USD y desdobla históricos transfer", async () => {
  const db = new PGlite();
  async function login(user) {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: user, role: "authenticated" })]);
    await db.exec("set role authenticated");
  }

  try {
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create schema auth;
      create function auth.jwt() returns jsonb language sql stable
        as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
      grant usage on schema auth to authenticated, anon;
      grant execute on function auth.jwt() to authenticated, anon;
    `);
    await db.exec(await readFile(new URL("../../supabase/migrations/20261206202040_baseline.sql", import.meta.url), "utf8"));

    await login(OWNER);
    await db.query(
      "insert into public.accounts(id, name, kind, currency_code, opening_balance) values ($1, 'BBVA', 'bank', 'ARS', 50000), ($2, 'Mercado Pago', 'wallet', 'ARS', 10000), ($3, 'ARQ', 'wallet', 'USD', 0)",
      [SOURCE, TARGET, TARGET_USD],
    );
    // Insert legacy transfer BEFORE running the new migration to verify historical unfolding.
    await db.query(
      "insert into public.transactions(kind, account_id, transfer_account_id, currency_code, amount, occurred_at, note) values ('transfer', $1, $2, 'ARS', 5000, '2026-11-10T12:00:00-03:00', 'Histórico')",
      [SOURCE, TARGET],
    );

    await db.exec("reset role");
    await db.exec(await readFile(new URL("../../supabase/migrations/20261217210000_transfers_as_account_movements.sql", import.meta.url), "utf8"));
    await login(OWNER);

    // 1) Legacy transfer was unfolded into 1 expense + 1 income; 0 kind='transfer' remain.
    const legacyTransfers = (await db.query("select count(*)::int as n from public.transactions where kind = 'transfer'")).rows[0].n;
    assert.equal(legacyTransfers, 0);

    // 2) Move 15000 ARS from BBVA -> Mercado Pago atomically & idempotently.
    const move1 = await db.query(
      "select public.move_account_balance($1::uuid, $2::uuid, $3::uuid, 15000.00, null, '2026-11-23T12:00:00-03:00', 'Ahorro') as res",
      [ID, SOURCE, TARGET],
    );
    assert.equal(move1.rows[0].res.already_saved, false);

    // Retry with exact same request_id + payload -> already_saved: true, no duplicates.
    const retry = await db.query(
      "select public.move_account_balance($1::uuid, $2::uuid, $3::uuid, 15000.00, null, '2026-11-23T12:00:00-03:00', 'Ahorro') as res",
      [ID, SOURCE, TARGET],
    );
    assert.equal(retry.rows[0].res.already_saved, true);

    // Same request_id with different amount -> conflict!
    await assert.rejects(
      db.query(
        "select public.move_account_balance($1::uuid, $2::uuid, $3::uuid, 9999.00, null, '2026-11-23T12:00:00-03:00', 'Ahorro')",
        [ID, SOURCE, TARGET],
      ),
      /conflict/i,
    );

    // Verify balances preserve net ARS patrimony (50000 + 10000 = 60000; BBVA = 30000, MP = 30000).
    const accounts = (await db.query("select id, currency_code, opening_balance::text as opening_balance from public.accounts")).rows;
    const movements = (await db.query("select account_id, transfer_account_id, currency_code, kind, amount::text as amount from public.transactions")).rows;
    const balances = calculateBalances(accounts, movements);
    assert.equal(balances.get(SOURCE), 3000000n);
    assert.equal(balances.get(TARGET), 3000000n);
    assert.equal(balances.get(SOURCE) + balances.get(TARGET), 6000000n);

    // 3) Cross-currency move: 15000 ARS -> 10.00 USD
    const crossId = "55555555-5555-4555-8555-555555555555";
    await assert.rejects(
      db.query("select public.move_account_balance($1::uuid, $2::uuid, $3::uuid, 15000.00, null, '2026-11-24T12:00:00-03:00', null)", [crossId, SOURCE, TARGET_USD]),
      /target amount/i,
    );
    const cross = await db.query(
      "select public.move_account_balance($1::uuid, $2::uuid, $3::uuid, 15000.00, 10.00, '2026-11-24T12:00:00-03:00', 'Compra USD') as res",
      [crossId, SOURCE, TARGET_USD],
    );
    assert.equal(cross.rows[0].res.already_saved, false);

    const movementsAfter = (await db.query("select account_id, transfer_account_id, currency_code, kind, amount::text as amount from public.transactions")).rows;
    const balancesAfter = calculateBalances(accounts, movementsAfter);
    assert.equal(balancesAfter.get(SOURCE), 1500000n);
    assert.equal(balancesAfter.get(TARGET_USD), 1000n);
  } finally {
    await db.close();
  }
});

test("la conversión de traspaso funciona en ambos sentidos sin editar destino", async () => {
  const { convertedTransferAmount } = await import("../../src/features/movements/transfers/transfers.ts");
  assert.equal(convertedTransferAmount("125250.00", "ARS", "USD", "1000"), "125.25");
  assert.equal(convertedTransferAmount("32,50", "USD", "ARS", "1000"), "32500.00");
  assert.equal(convertedTransferAmount("32.50", "USD", "USD", null), "32.50");
  assert.equal(convertedTransferAmount("0.01", "ARS", "USD", "1000"), null);
  assert.equal(convertedTransferAmount("1", "ARS", "USD", null), null);
});
