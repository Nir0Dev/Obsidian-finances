import assert from "node:assert/strict";
import test from "node:test";
import { extractAmountsFromText, verifyModelAmount } from "../../src/features/assistant/amounts.ts";
import { procesarMensaje } from "../../src/features/assistant/engine.ts";

test("extractAmountsFromText une importes con centavos expresados en texto", () => {
  const cases = [
    { text: "Gasté 2.450 pesos con 50 centavos en comida", decimal: "2450.50", currency: "ARS" },
    { text: "Pagué 12 dólares con 50 centavos", decimal: "12.50", currency: "USD" },
    { text: "Anotá dos mil pesos con cincuenta centavos en café", decimal: "2000.50", currency: "ARS" },
    { text: "Gasté 2000 pesos con 5 centavos en kiosco", decimal: "2000.05", currency: "ARS" },
    { text: "Anotá 12 dólares con 50 en Netflix", decimal: "12.50", currency: "USD" },
    { text: "Pagué 12 dólares con 50.", decimal: "12.50", currency: "USD" },
    { text: "Gasté 15 mil pesos con 75 centavos en supermercado", decimal: "15000.75", currency: "ARS" },
    { text: "Cobré doce dólares con cincuenta centavos", decimal: "12.50", currency: "USD" },
  ];

  for (const c of cases) {
    const got = extractAmountsFromText(c.text);
    assert.equal(got.length, 1, `Esperaba 1 importe en «${c.text}», obtuve ${JSON.stringify(got.map((x) => x.decimal))}`);
    assert.equal(got[0].decimal, c.decimal, `Importe incorrecto en «${c.text}»`);
    assert.equal(got[0].currency, c.currency, `Moneda incorrecta en «${c.text}»`);
  }
});

test("extractAmountsFromText NO une números que no son centavos", () => {
  const c1 = extractAmountsFromText("Gasté 5000 con 2 amigos");
  assert.deepEqual(c1.map((x) => x.decimal), ["5000.00", "2.00"]);

  const c2 = extractAmountsFromText("Pagué 5000 pesos con 20 minutos de diferencia");
  assert.deepEqual(c2.map((x) => x.decimal), ["5000.00", "20.00"]);

  const c3 = extractAmountsFromText("Gasté 5000 pesos con 50 personas");
  assert.deepEqual(c3.map((x) => x.decimal), ["5000.00", "50.00"]);

  const c4 = extractAmountsFromText("gasté 5000 pesos con 50 dólares");
  assert.deepEqual(
    c4.map((x) => `${x.decimal}:${x.currency}`),
    ["5000.00:ARS", "50.00:USD"],
  );
});

test("verifyModelAmount rechaza importe sin centavos cuando el texto incluye centavos", () => {
  const text = "Gasté 2.450 pesos con 50 centavos en comida";
  assert.equal(verifyModelAmount(text, "2450").ok, false);
  assert.equal(verifyModelAmount(text, "2450.00").ok, false);
  const ok = verifyModelAmount(text, "2450.50");
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.decimal, "2450.50");
    assert.equal(ok.currency, "ARS");
  }
});

test("registro completo con IA simulada: rechaza sin centavos y registra exacto con centavos", async () => {
  const userId = "user_test_cents";
  const accountId = "11111111-1111-4111-8111-111111111111";
  const categoryId = "22222222-2222-4222-8222-222222222222";
  const inserted = [];

  const mockClient = {
    from(table) {
      const resolveRows = () => {
        if (table === "accounts") {
          return {
            data: [{ id: accountId, name: "Billetera Faro", kind: "wallet", currency_code: "ARS", opening_balance: "50000.00" }],
            error: null,
          };
        }
        if (table === "categories") {
          return {
            data: [{ id: categoryId, name: "Comida", kind: "expense" }],
            error: null,
          };
        }
        return { data: [], error: null };
      };
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        gte() { return chain; },
        lt() { return chain; },
        order() { return chain; },
        limit() { return chain; },
        range() { return chain; },
        in() { return chain; },
        or() { return chain; },
        not() { return chain; },
        then(onFulfilled, onRejected) {
          return Promise.resolve(resolveRows()).then(onFulfilled, onRejected);
        },
        maybeSingle() {
          if (table === "accounts") {
            return Promise.resolve({
              data: { id: accountId, name: "Billetera Faro", kind: "wallet", currency_code: "ARS", opening_balance: "50000.00" },
              error: null,
            });
          }
          if (table === "categories") {
            return Promise.resolve({
              data: { id: categoryId, name: "Comida", kind: "expense" },
              error: null,
            });
          }
          return Promise.resolve({ data: null, error: null });
        },
        single() {
          return chain.maybeSingle();
        },
        insert(row) {
          inserted.push(row);
          return {
            select() {
              const res = Promise.resolve({ data: { id: row.id }, error: null });
              return {
                single() { return res; },
                maybeSingle() { return res; },
              };
            },
          };
        },
      };
      return chain;
    },
    rpc(name, params) {
      if (name === "create_own_transaction") {
        inserted.push(params);
        return Promise.resolve({ data: params.p_id, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  };

  const makeAi = (modelAmount) => ({
    primaryModel: "deepseek/deepseek-v4.1-flash-1214",
    fallbackModel: null,
    async chat() {
      return {
        model: "deepseek/deepseek-v4.1-flash-1214",
        provider: "parasail",
        content: null,
        toolCalls: [
          {
            id: "call_1",
            type: "function",
            function: {
              name: "registrar_movimiento",
              arguments: JSON.stringify({
                tipo: "expense",
                importe: modelAmount,
                cuenta: "Billetera Faro",
                categoria: "Comida",
                nota: "Café",
              }),
            },
          },
        ],
        finishReason: "tool_calls",
        usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20, costUsd: 0 },
        usedFallback: false,
        latencyMs: 10,
      };
    },
    async embed() {
      throw new Error("not used");
    },
  });

  const userMsg = "Gasté 2.450 pesos con 50 centavos en Comida con Billetera Faro";

  // 1) Simulated AI omits cents ("2450") -> MUST reject and NOT insert anything!
  const rejected = await procesarMensaje(
    {
      client: mockClient,
      userId,
      requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      now: new Date("2026-12-26T15:00:00Z"),
      aiClient: makeAi("2450"),
    },
    userMsg,
  );
  assert.equal(rejected.didMutate, false);
  assert.equal(inserted.length, 0);

  // 2) Simulated AI returns exact amount with cents ("2450.50") -> MUST register 2450.50!
  const accepted = await procesarMensaje(
    {
      client: mockClient,
      userId,
      requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
      now: new Date("2026-12-26T15:00:00Z"),
      aiClient: makeAi("2450.50"),
    },
    userMsg,
  );
  assert.equal(accepted.didMutate, true);
  assert.equal(inserted.length, 1, "debe insertar exactamente una vez el movimiento aceptado");
  assert.equal(inserted[0].amount, "2450.50", "el importe insertado debe ser exactamente 2450.50");
  assert.equal(inserted[0].currency_code, "ARS");
  assert.equal(accepted.cards?.[0]?.type, "movement");
  if (accepted.cards?.[0]?.type === "movement") {
    assert.equal(accepted.cards[0].amount, "2450.50");
    assert.equal(accepted.cards[0].currency, "ARS");
  }
});
