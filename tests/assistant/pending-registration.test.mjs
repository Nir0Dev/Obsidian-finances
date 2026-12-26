import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { parseAssistantCard } from "../../src/features/assistant/cards.ts";
import { procesarMensaje } from "../../src/features/assistant/engine.ts";
import { readPendingAnswer } from "../../src/features/assistant/pending-registration.ts";
import { resolveAccount } from "../../src/features/assistant/resolve.ts";

const USER = "user_test_a";
const id = (n) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
const accounts = [
  ["Personal Pay", "wallet", "ARS"],
  ["Mercado Pago", "wallet", "ARS"],
  ["NaranjaX Master", "credit", "ARS"],
  ["BBVA Visa", "credit", "ARS"],
  ["ARQ", "wallet", "USD"],
  ["ARQ", "wallet", "ARS"],
  ["NaranjaX", "wallet", "ARS"],
  ["BBVA", "bank", "ARS"],
].map(([name, kind, currency_code], i) => ({
  id: id(i + 1), user_id: USER, name, kind, currency_code, opening_balance: "50000.00", created_at: "2026-01-01T00:00:00Z",
}));
const NARANJA = id(7);
const NARANJA_MASTER = id(3);
const ARQ_USD = id(5);
const NOW = new Date("2026-12-26T14:01:00-03:00");

function makeClient() {
  const tables = {
    accounts,
    categories: [{ id: id(20), user_id: USER, name: "Transporte", kind: "expense" }],
    transactions: [],
  };
  const from = (table) => {
    const rows = (tables[table] ??= []);
    const filters = [];
    let payload = null;
    const run = () => {
      if (payload) {
        const item = { user_id: USER, created_at: NOW.toISOString(), ...payload };
        rows.push(item);
        return { data: [item], error: null };
      }
      return { data: rows.filter((r) => filters.every((f) => f(r))), error: null };
    };
    const one = () => { const r = run(); return Promise.resolve({ data: r.data[0] ?? null, error: null }); };
    const b = {
      insert(p) { payload = p; return b; },
      eq(c, v) { filters.push((r) => r[c] === v); return b; },
      in(c, v) { filters.push((r) => v.includes(r[c])); return b; },
      maybeSingle: one,
      single: one,
      then: (ok, bad) => Promise.resolve(run()).then(ok, bad),
    };
    for (const name of ["select", "order", "range", "limit", "gte", "lt", "is", "or"]) b[name] = () => b;
    return b;
  };
  return {
    tables,
    client: {
      from,
      rpc: async (name) => ({
        data: name === "assistant_balances" ? accounts.map((a) => ({ ...a, account_id: a.id, balance: a.opening_balance })) : [],
        error: null,
      }),
    },
  };
}

function conversation(modelCalls) {
  const env = makeClient();
  const state = { llm: 0, pending: null, env };
  const aiClient = {
    async chat() {
      const args = modelCalls[state.llm++];
      assert.ok(args, "no esperaba otra llamada al modelo");
      return {
        model: "m", provider: "p", content: args.text ?? null, usedFallback: false, latencyMs: 1,
        toolCalls: args.text ? [] : [{ id: "1", type: "function", function: { name: "registrar_movimiento", arguments: JSON.stringify(args) } }],
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 },
      };
    },
    async embed() { throw new Error("sin embeddings"); },
  };
  state.say = async (text, selectedAccountId) => {
    const res = await procesarMensaje(
      { client: env.client, userId: USER, requestId: randomUUID(), now: NOW, aiClient, pendingAction: state.pending, selectedAccountId, resolveQuote: async () => ({ type: "blue", rate: "1500.00", updatedAt: NOW.toISOString() }) },
      text,
    );
    state.pending = res.pendingAction;
    return res;
  };
  return state;
}

const nafta = { tipo: "expense", importe: "3000", moneda: "ARS", categoria: "Transporte", nota: "Combustible" };

test("conversación reportada: «Pagué con naranja» conserva el gasto y ofrece solo las dos cuentas", async () => {
  const chat = conversation([nafta]);
  const ask = await chat.say("Gaste tres mil pesos en combustible hoy.");
  assert.match(ask.reply, /gasto de \$\s?3\.000/);
  assert.doesNotMatch(ask.reply, /Personal Pay|BBVA/, "las cuentas van en botones, no en el texto");
  assert.equal(ask.cards[0].type, "account_choice");
  assert.equal(ask.cards[0].rows.length, 8);
  assert.equal(ask.cards[0].rows.at(-1).accountId, ARQ_USD, "primero las cuentas en pesos");
  assert.deepEqual(parseAssistantCard(JSON.parse(JSON.stringify(ask.cards[0]))), ask.cards[0]);

  const narrowed = await chat.say("Pague con naranja.");
  assert.deepEqual(narrowed.cards[0].rows.map((r) => r.accountId).sort(), [NARANJA, NARANJA_MASTER].sort());

  // Repeating the amount keeps the question open instead of starting over.
  const repeated = await chat.say("y fueron 3.000 pesos.");
  assert.equal(repeated.pendingAction.type, "complete_registration");
  assert.equal(chat.env.tables.transactions.length, 0);

  const done = await chat.say("NaranjaX (ARS)", NARANJA);
  assert.equal(done.didMutate, true);
  assert.equal(chat.llm, 1, "completar no vuelve a llamar al modelo");
  assert.equal(chat.env.tables.transactions.length, 1);
  assert.equal(chat.env.tables.transactions[0].account_id, NARANJA);
  assert.equal(Number(chat.env.tables.transactions[0].amount), 3000);
  assert.equal(chat.env.tables.transactions[0].category_id, id(20));
});

test("cada cuenta se puede elegir escribiendo su nombre, sin quedar en un bucle", async () => {
  for (const account of accounts) {
    const chat = conversation([nafta]);
    await chat.say("Gasté 3000 pesos en combustible");
    const res = await chat.say(`${account.name} (${account.currency_code})`);
    assert.equal(res.didMutate, true, account.name);
    assert.equal(chat.env.tables.transactions[0].account_id, account.id, account.name);
  }
});

test("importe corregido al elegir la cuenta: se usa el nuevo", async () => {
  const chat = conversation([nafta]);
  await chat.say("Gasté 3000 pesos en combustible");
  await chat.say("con naranjax, y fueron 3.500 pesos");
  assert.equal(Number(chat.env.tables.transactions[0].amount), 3500);
  assert.equal(chat.env.tables.transactions[0].account_id, NARANJA);
});

test("falta el importe: lo pide y conserva cuenta y categoría", async () => {
  const chat = conversation([{ ...nafta, importe: "0", cuenta: "NaranjaX" }]);
  const ask = await chat.say("Cargué combustible con NaranjaX");
  assert.match(ask.reply, /De cuánto fue el gasto/);
  assert.equal(ask.pendingAction.type, "complete_amount");
  const res = await chat.say("fueron tres mil pesos");
  assert.equal(res.didMutate, true);
  assert.equal(chat.llm, 1);
  assert.equal(Number(chat.env.tables.transactions[0].amount), 3000);
  assert.equal(chat.env.tables.transactions[0].account_id, NARANJA);
});

test("un pedido nuevo o una pregunta no completan el gasto pendiente", async () => {
  for (const text of ["Gasté 500 en café con Mercado Pago", "¿Cuánto tengo en Mercado Pago?"]) {
    const chat = conversation([nafta, { text: "Contame más." }]);
    await chat.say("Gasté 3000 pesos en combustible");
    await chat.say(text);
    assert.equal(chat.llm, 2, text);
    assert.equal(chat.env.tables.transactions.length, 0, text);
  }
});

test("cuenta desconocida o elegida fuera de las opciones: vuelve a preguntar sin registrar", async () => {
  const chat = conversation([nafta, { text: "¿Cuál?" }]);
  await chat.say("Gasté 3000 pesos en combustible");
  const unknown = await chat.say("con Ualá");
  assert.match(unknown.reply, /No encontré esa cuenta/);
  assert.equal(unknown.cards[0].rows.length, 8);
  await chat.say("otra cosa", randomUUID());
  assert.equal(chat.env.tables.transactions.length, 0);
});

test("nombres: el más largo o el que coincide en más palabras gana; los números de la cuenta no son importes", () => {
  const pick = (text) => { const r = resolveAccount([text], accounts); return r.status === "resolved" ? r.account.id : r.status; };
  assert.equal(pick("NaranjaX Master"), NARANJA_MASTER);
  assert.equal(pick("la naranja master"), NARANJA_MASTER);
  assert.equal(pick("NaranjaX"), NARANJA);
  assert.equal(pick("naranja"), "ambiguous");
  assert.equal(readPendingAnswer("visa 1234", [{ ...accounts[0], name: "Visa 1234" }]).amounts.length, 0);
});
