import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { extractAmountsFromText, readRemainingBalance } from "../../src/features/assistant/amounts.ts";
import { procesarMensaje } from "../../src/features/assistant/engine.ts";
import { readStatedKind } from "../../src/features/assistant/pending-registration.ts";
import { resolveAccount } from "../../src/features/assistant/resolve.ts";
import { calculateBalances, centsToDecimal } from "../../src/lib/money.ts";

const USER = "user_test_a";
const id = (n) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
const [ARQ_USD, ARQ_ARS, PAY, VISA] = [id(1), id(2), id(3), id(4)];
const NOW = new Date("2026-12-26T15:06:00-03:00");
const account = (accountId, name, kind, currency_code, opening_balance) =>
  ({ id: accountId, user_id: USER, name, kind, currency_code, opening_balance, created_at: "2026-01-01T00:00:00Z" });

function chat({ usd = "45.82", ars = "0.00", rate = "1500.00", calls = [] } = {}) {
  const tables = {
    accounts: [
      account(ARQ_USD, "ARQ", "wallet", "USD", usd),
      account(ARQ_ARS, "ARQ", "wallet", "ARS", ars),
      account(PAY, "Personal Pay", "wallet", "ARS", "90000.00"),
      account(VISA, "BBVA Visa", "credit", "ARS", "0.00"),
    ],
    categories: [["Compras", "expense"], ["Otros gastos", "expense"], ["Otros ingresos", "income"]]
      .map(([name, kind], i) => ({ id: id(20 + i), user_id: USER, name, kind })),
    transactions: [],
  };
  const from = (table) => {
    const rows = (tables[table] ??= []);
    const filters = [];
    let payload = null;
    let update = null;
    const run = () => {
      if (payload) { const item = { user_id: USER, created_at: NOW.toISOString(), ...payload }; rows.push(item); return { data: [item], error: null }; }
      const data = rows.filter((r) => filters.every((f) => f(r)));
      if (update) for (const row of data) Object.assign(row, update);
      return { data, error: null };
    };
    const one = () => Promise.resolve({ data: run().data[0] ?? null, error: null });
    const b = {
      insert(p) { payload = p; return b; },
      update(p) { update = p; return b; },
      eq(c, v) { filters.push((r) => r[c] === v); return b; },
      in(c, v) { filters.push((r) => v.includes(r[c])); return b; },
      maybeSingle: one, single: one,
      then: (ok, bad) => Promise.resolve(run()).then(ok, bad),
    };
    for (const name of ["select", "order", "range", "limit", "gte", "lt", "is", "or"]) b[name] = () => b;
    return b;
  };
  const balances = () => calculateBalances(tables.accounts, tables.transactions.map((t) => ({ transfer_account_id: null, ...t })));
  const client = {
    from,
    rpc: async (name) => ({
      data: name === "assistant_balances" ? tables.accounts.map((a) => ({ ...a, account_id: a.id, balance: centsToDecimal(balances().get(a.id) ?? 0n) })) : [],
      error: null,
    }),
  };
  const state = { llm: 0, pending: null, history: [], last: null, tx: tables.transactions };
  const aiClient = {
    async chat() {
      const { tool = "registrar_movimiento", ...args } = calls[state.llm++] ?? assert.fail("no esperaba otra llamada al modelo");
      return {
        model: "m", provider: "p", content: args.text ?? null, usedFallback: false, latencyMs: 1,
        toolCalls: args.text ? [] : [{ id: "1", type: "function", function: { name: tool, arguments: JSON.stringify(args) } }],
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 },
      };
    },
    async embed() { throw new Error("sin embeddings"); },
  };
  state.say = async (text, selectedAccountId) => {
    const res = await procesarMensaje({
      client, userId: USER, requestId: randomUUID(), now: NOW, aiClient, history: state.history, pendingAction: state.pending, selectedAccountId,
      resolveQuote: async () => ({ type: "blue", rate, updatedAt: NOW.toISOString() }),
      recordOperation: async (transactionId) => { state.last = { request_id: "r", transaction_id: transactionId, created_at: NOW.toISOString() }; },
      findOperation: async () => state.last,
    }, text);
    state.pending = res.pendingAction;
    state.history.push({ role: "user", content: text }, { role: "assistant", content: res.reply });
    return res;
  };
  state.saved = () => state.tx.map((t) => [t.kind, Number(t.amount), t.account_id]);
  return state;
}

test("conversación reportada: cuatro mensajes, ninguna pregunta", async () => {
  const c = chat({ usd: "1.97", calls: [
    { tipo: "expense", importe: "43.85", moneda: "USD", cuenta: "ARQ" }, // the model gets the kind wrong
    { tipo: "expense", importe: "0" },
    { tipo: "expense", importe: "4519.19", moneda: "ARS", nota: "Temu", categoria: "Compras" },
  ] });
  await c.say("Ingreso de 43.85 dólares a la cuenta de ARq");
  assert.deepEqual(c.saved(), [["income", 43.85, ARQ_USD]]);

  // 45.82 - 4519.19 / 1500 (3.01) = 42.81
  const spent = await c.say("de esa cuenta hice un gasto  Y me quedaron 4519,19.");
  assert.deepEqual(c.saved()[1], ["expense", 42.81, ARQ_USD]);
  assert.match(spent.reply, /tenías US\$\s?45,82 y te quedaron US\$\s?3,01/);
  assert.equal(spent.pendingAction, null);

  c.tx.pop();
  await c.say("registra un gasto en compras de T-Mood y queda el saldo en ARC USD en $4,519.19 pesos, convertidos a dólares.");
  assert.deepEqual(c.saved()[1], ["expense", 42.81, ARQ_USD]);
});

test("gasto en pesos con la cuenta en dólares: convierte y registra solo", async () => {
  for (const text of ["Gasto en Temu de 72104 pesos en cuenta ARQ usd", "Gasto en Temu de 72104 pesos con ARQ"]) {
    const c = chat({ usd: "60.00", calls: [{ tipo: "expense", importe: "72104", moneda: "ARS", cuenta: "ARQ", nota: "Temu" }] });
    const res = await c.say(text);
    assert.deepEqual(c.saved(), [["expense", 48.07, ARQ_USD]], text);
    assert.equal(res.pendingAction, null);
  }
  // "ARQ en pesos" names the account: never moved to the other one.
  const c = chat({ usd: "60.00", calls: [{ tipo: "expense", importe: "72104", moneda: "ARS", cuenta: "ARQ" }] });
  assert.match((await c.say("Gasto en Temu de 72104 pesos con ARQ en pesos")).reply, /supera el saldo de ARQ/);
  assert.equal(c.tx.length, 0);
});

test("si la conversión no alcanza, dice por qué y completa con el próximo mensaje", async () => {
  for (const [answer, amount] of [["43,12", 43.12], ["fueron 43,12 usd", 43.12], ["me quedaron 4519,19 pesos", 42.81]]) {
    const c = chat({ calls: [{ tipo: "expense", importe: "72104", moneda: "ARS", cuenta: "ARQ", nota: "Temu", categoria: "Compras" }] });
    const res = await c.say("Gasto en Temu de 72104 pesos en cuenta ARQ usd");
    assert.match(res.reply, /72\.104 son US\$\s?48,07 .*supera el saldo de ARQ, que tiene US\$\s?45,82/);
    assert.equal(c.tx.length, 0);
    await c.say(answer);
    assert.deepEqual(c.saved(), [["expense", amount, ARQ_USD]], answer);
    assert.equal(c.tx[0].note, "Temu");
    assert.equal(c.llm, 1);
  }
});

test("saldo insuficiente: ofrece solo cuentas que alcanzan y acepta «es un ingreso»", async () => {
  const call = { tipo: "expense", importe: "50000", moneda: "ARS", cuenta: "ARQ" };
  const c = chat({ usd: "1.00", calls: [call] });
  const res = await c.say("50000 pesos de ARQ en pesos");
  assert.deepEqual(res.cards[0].rows.map((r) => r.accountId).sort(), [PAY, VISA].sort());
  await c.say("Personal Pay", PAY);
  assert.deepEqual(c.saved(), [["expense", 50000, PAY]]);

  const other = chat({ usd: "1.00", calls: [call] });
  await other.say("50000 pesos de ARQ en pesos");
  await other.say("Es un ingreso");
  assert.deepEqual(other.saved(), [["income", 50000, ARQ_ARS]]);
  assert.equal(other.tx[0].category_id, id(22));
});

test("un saldo restante imposible o de una tarjeta no registra nada: pide solo el importe", async () => {
  const c = chat({ calls: [{ tipo: "expense", importe: "0" }] });
  assert.match((await c.say("gasté con Personal Pay y me quedaron 95000")).reply, /figuran \$\s?90\.000.*De cuánto fue el gasto/);
  assert.equal(c.tx.length, 0);
  await c.say("2500");
  assert.deepEqual(c.saved(), [["expense", 2500, PAY]]);

  const card = chat({ calls: [{ tipo: "expense", importe: "0" }] });
  assert.match((await card.say("gasté con BBVA Visa y me quedaron 95000")).reply, /es de crédito/);
  assert.equal(card.tx.length, 0);
});

test("saldo restante sin cuenta: pregunta solo la cuenta y después calcula", async () => {
  const c = chat({ calls: [{ tipo: "expense", importe: "0" }] });
  const ask = await c.say("hice un gasto y me quedaron 80000 pesos");
  assert.match(ask.reply, /Te quedaron \$\s?80\.000\. ¿En qué cuenta\?/);
  await c.say("Personal Pay (ARS)", PAY);
  assert.deepEqual(c.saved(), [["expense", 10000, PAY]]);
});

test("gastado y restante en el mismo mensaje: registra lo gastado", async () => {
  const c = chat({ calls: [{ tipo: "expense", importe: "5000" }] });
  await c.say("gasté 5000 con Personal Pay y me quedaron 85000");
  assert.deepEqual(c.saved(), [["expense", 5000, PAY]]);
});

test("importe poco claro: conserva el pedido y usa el que se confirma", async () => {
  const c = chat({ calls: [{ tipo: "expense", importe: "20500", cuenta: "Personal Pay", nota: "Regalo" }] });
  assert.match((await c.say("gasté 20.000 y pico en un regalo con Personal Pay")).reply, /No me quedó claro/);
  await c.say("20.500 pesos");
  assert.deepEqual(c.saved(), [["expense", 20500, PAY]]);
  assert.equal(c.llm, 1);
});

test("«era un ingreso» corrige el último movimiento registrado", async () => {
  const c = chat({ calls: [{ tipo: "expense", importe: "500", moneda: "ARS" }, { tool: "corregir_movimiento", tipo: "income" }] });
  await c.say("500 pesos en Personal Pay");
  const res = await c.say("era un ingreso");
  assert.match(res.reply, /Corregí el ingreso/);
  assert.deepEqual(c.saved(), [["income", 500, PAY]]);
  assert.equal(c.tx[0].category_id, id(22));
});

test("lectura: tipo, saldo restante, números en palabras y cuentas dictadas", () => {
  assert.equal(readStatedKind("Ingreso de 43.85 dólares a ARQ"), "income");
  assert.equal(readStatedKind("Gasté 500 en el ingreso al boliche"), "expense");
  assert.equal(readStatedKind("Ingreso al boliche 5000"), null);
  assert.equal(readStatedKind("es un ingreso, no un gasto", true), "income");

  assert.equal(readRemainingBalance("me quedaron 4519,19")?.decimal, "4519.19");
  for (const text of ["la cena me quedó en 5000", "me quedan 3 cuotas", "la reparación quedó en 5000", "gasté 4500 en café"]) {
    assert.equal(readRemainingBalance(text), null, text);
  }

  const amounts = (text) => extractAmountsFromText(text).map((a) => a.decimal);
  assert.deepEqual(amounts("gasté tres mil quinientos en café"), ["3500.00"]);
  assert.deepEqual(amounts("pagué treinta y cinco mil pesos"), ["35000.00"]);
  assert.deepEqual(amounts("mil doscientos cincuenta pesos con cincuenta centavos"), ["1250.50"]);
  assert.deepEqual(amounts("quinientos pesos en dos cafés"), ["500.00"]);
  assert.deepEqual(amounts("cinco mil en una pizza"), ["5000.00"]);
  assert.deepEqual(amounts("cinco lucas y media"), ["5500.00"]);

  const accounts = [account(ARQ_USD, "ARQ", "wallet", "USD", "0"), account(PAY, "Belo", "wallet", "ARS", "0")];
  assert.equal(resolveAccount(["con arc"], accounts).status, "resolved");
  assert.equal(resolveAccount(["compré un velo"], accounts).status, "missing");
});
