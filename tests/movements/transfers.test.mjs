import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateBalances } from "../../src/lib/money.ts";
import { createOwnTransfer, listOwnTransfers, parseTransferInput, TransferDataError } from "../../src/features/movements/transfers/transfers.ts";
import { createClerkSupabaseClient } from "../../src/lib/supabase/client.ts";

const SOURCE = "11111111-1111-4111-8111-111111111111";
const TARGET = "22222222-2222-4222-8222-222222222222";
const ID = "33333333-3333-4333-8333-333333333333";
const OWNER = "user_synthetic_a";
const input = { id: ID, account_id: SOURCE, transfer_account_id: TARGET, amount: "15000.00", note: null, occurred_at: "2026-11-23T12:00:00-03:00" };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("lista transferencias del mes con límite posterior al filtro y sin otro propietario", async () => {
  const period = { from: "2026-12-01T00:00:00-03:00", to: "2027-01-01T00:00:00-03:00" };
  const fixture = [
    ...Array.from({ length: 110 }, (_, i) => ({ ...input, id: `newer-${i}`, user_id: OWNER, occurred_at: period.to })),
    { ...input, id: "other", user_id: "user_synthetic_b", occurred_at: period.from },
    { ...input, id: "before", user_id: OWNER, occurred_at: "2026-12-01T02:59:59Z" },
    { ...input, id: "start", user_id: OWNER, occurred_at: period.from },
    { ...input, id: "end", user_id: OWNER, occurred_at: "2027-01-01T02:59:59Z" },
  ];
  await withMock(request => {
    const params = new URL(request.url).searchParams;
    assert.equal(request.method, "GET");
    assert.equal(params.get("user_id"), `eq.${OWNER}`);
    assert.equal(params.get("kind"), "eq.transfer");
    assert.deepEqual(params.getAll("occurred_at"), [`gte.${period.from}`, `lt.${period.to}`]);
    assert.equal(params.get("limit"), "100");
    assert.equal(params.get("order"), "occurred_at.desc,created_at.desc,id.desc");
    return json(fixture.filter(row => `eq.${row.user_id}` === params.get("user_id")
      && Date.parse(row.occurred_at) >= Date.parse(period.from)
      && Date.parse(row.occurred_at) < Date.parse(period.to)).slice(0, Number(params.get("limit"))));
  }, async client => assert.deepEqual((await listOwnTransfers(client, OWNER, period)).map(row => row.id), ["start", "end"]));
});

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

test("valida transferencia antes de tocar la base", () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({ ...input, amount: "15000,00", occurred_at: "2026-11-23", note: "  ahorro  " })) form.set(key, value ?? "");
  assert.deepEqual(parseTransferInput(form).value, { ...input, note: "ahorro" });
  for (const [field, invalid] of [["id", "no-uuid"], ["transfer_account_id", SOURCE], ["amount", "0"], ["amount", "-1"], ["amount", "1.234,00"], ["occurred_at", "2026-02-30"]]) {
    const old = form.get(field); form.set(field, invalid);
    assert.ok(parseTransferInput(form).error, field);
    form.set(field, old);
  }
});

test("saldos: una fila resta origen, suma destino y conserva el total por moneda", () => {
  const accounts = [
    { id: SOURCE, currency_code: "ARS", opening_balance: "50000.00" },
    { id: TARGET, currency_code: "ARS", opening_balance: "0.00" },
    { id: "usd", currency_code: "USD", opening_balance: "50.00" },
  ];
  const balances = calculateBalances(accounts, [{ account_id: SOURCE, transfer_account_id: TARGET, currency_code: "ARS", kind: "transfer", amount: "15000.00" }]);
  assert.equal(balances.get(SOURCE), 3500000n);
  assert.equal(balances.get(TARGET), 1500000n);
  assert.equal(balances.get(SOURCE) + balances.get(TARGET), 5000000n);
  assert.equal(balances.get("usd"), 5000n);
  assert.throws(() => calculateBalances(accounts, [{ account_id: SOURCE, transfer_account_id: "usd", currency_code: "ARS", kind: "transfer", amount: "1.00" }]));
  assert.throws(() => calculateBalances(accounts, [{ account_id: SOURCE, transfer_account_id: SOURCE, currency_code: "ARS", kind: "transfer", amount: "1.00" }]));
});

test("crea una sola fila con token Clerk y sin propietario enviado", async () => {
  let writes = 0;
  await withMock(async request => {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/accounts")) {
      assert.equal(url.searchParams.get("user_id"), `eq.${OWNER}`);
      assert.ok([`eq.${SOURCE}`, `eq.${TARGET}`].includes(url.searchParams.get("id")));
      return json({ id: SOURCE, currency_code: "ARS" });
    }
    writes += 1;
    assert.equal(request.method, "POST");
    const body = await request.json();
    assert.deepEqual(body, { ...input, kind: "transfer", currency_code: "ARS", category_id: null });
    assert.ok(!Object.hasOwn(body, "user_id"));
    return new Response(null, { status: 201 });
  }, async client => assert.equal(await createOwnTransfer(client, OWNER, input), "created"));
  assert.equal(writes, 1);
});

test("no escribe con cuenta ajena o moneda distinta", async () => {
  for (const scenario of ["foreign", "currency"]) {
    let writes = 0;
    await withMock(request => {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/transactions")) writes++;
      if (url.searchParams.get("id") === `eq.${TARGET}`) return json(scenario === "foreign" ? null : { id: TARGET, currency_code: "USD" });
      return json({ id: SOURCE, currency_code: "ARS" });
    }, client => assert.rejects(createOwnTransfer(client, OWNER, input), error => error instanceof TransferDataError && error.code === (scenario === "foreign" ? "account_missing" : "currency_mismatch")));
    assert.equal(writes, 0);
  }
});

test("reintento con mismo UUID y contenido no duplica; colisión diferente se rechaza", async () => {
  let posts = 0;
  await withMock(async request => {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/accounts")) return json({ id: SOURCE, currency_code: "ARS" });
    if (request.method === "POST") { posts++; return json({ code: "23505", message: "duplicate key" }, 409); }
    assert.equal(url.searchParams.get("id"), `eq.${ID}`);
    assert.equal(url.searchParams.get("user_id"), `eq.${OWNER}`);
    assert.equal(url.searchParams.get("kind"), "eq.transfer");
    return json({ ...input, kind: "transfer", currency_code: "ARS", amount: "15000.00", occurred_at: "2026-11-23T15:00:00Z" });
  }, async client => assert.equal(await createOwnTransfer(client, OWNER, input), "already_saved"));
  assert.equal(posts, 1);
  await withMock(request => {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/accounts")) return json({ id: SOURCE, currency_code: "ARS" });
    if (request.method === "POST") return json({ code: "23505", message: "duplicate key" }, 409);
    return json({ ...input, amount: "1.00", kind: "transfer", currency_code: "ARS" });
  }, client => assert.rejects(createOwnTransfer(client, OWNER, input), error => error instanceof TransferDataError && error.code === "conflict"));
});

test("lista solo transferencias propias y comunica errores de Supabase", async () => {
  await withMock(request => {
    const url = new URL(request.url);
    assert.equal(url.searchParams.get("user_id"), `eq.${OWNER}`);
    assert.equal(url.searchParams.get("kind"), "eq.transfer");
    assert.match(url.searchParams.get("select"), /amount::text/);
    return json([{ ...input, currency_code: "ARS", amount: "15000.00" }]);
  }, async client => assert.equal((await listOwnTransfers(client, OWNER)).length, 1));
  await withMock(() => json({ code: "42501", message: "private detail" }, 403), client => assert.rejects(listOwnTransfers(client, OWNER), error => error instanceof TransferDataError && error.code === "42501" && !error.message.includes("private")));
});
