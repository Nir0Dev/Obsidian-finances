import assert from "node:assert/strict";
import test from "node:test";
import {
  canTruncateQuickReply,
  quickBoxDisplayReply,
  selectQuickBoxView,
} from "../../src/features/assistant/quick-box.ts";

const msg = (id, role, content, metadata = {}) => ({
  id,
  role,
  content,
  created_at: "2026-12-26T15:00:00.000Z",
  metadata,
});

test("selectQuickBoxView arranca limpio sin historial ni contador cuando no hay pregunta pendiente", () => {
  const history = [
    msg("1", "user", "hola"),
    msg("2", "assistant", "¡Hola! ¿En qué te ayudo?"),
  ];
  const view = selectQuickBoxView(history, history.length, null);
  assert.equal(view.mode, "empty");
  assert.equal(view.userMessage, null);
  assert.equal(view.assistantMessage, null);
});

test("selectQuickBoxView muestra solo la pregunta pendiente previa si existe", () => {
  const history = [
    msg("1", "user", "gasté 5000 en Coto"),
    msg("2", "assistant", "Ya existe un movimiento igual hoy. ¿Querés registrarlo igual?", {
      pendingAction: { type: "confirm_duplicate", actionId: "a1" },
    }),
  ];
  const view = selectQuickBoxView(history, history.length, null);
  assert.equal(view.mode, "pending_only");
  assert.equal(view.userMessage, null);
  assert.equal(view.assistantMessage?.id, "2");
  assert.equal(view.canTruncate, false);
});

test("selectQuickBoxView muestra solo el último intercambio de la apertura y el siguiente lo reemplaza", () => {
  const before = [msg("1", "user", "viejo"), msg("2", "assistant", "respuesta vieja")];
  const afterFirst = [
    ...before,
    msg("3", "user", "saldos"),
    msg("4", "assistant", "Tenés $ 10.000 en Faro."),
  ];
  const v1 = selectQuickBoxView(afterFirst, before.length, null);
  assert.equal(v1.mode, "exchange");
  assert.equal(v1.userMessage?.id, "3");
  assert.equal(v1.assistantMessage?.id, "4");

  const afterSecond = [
    ...afterFirst,
    msg("5", "user", "gasté 2000 en café"),
    msg("6", "assistant", "Anoté el gasto de $ 2.000."),
  ];
  const v2 = selectQuickBoxView(afterSecond, before.length, null);
  assert.equal(v2.mode, "exchange");
  assert.equal(v2.userMessage?.id, "5");
  assert.equal(v2.assistantMessage?.id, "6");

  // Optimistic message in flight replaces previous exchange immediately
  const opt = { ...msg("opt-1", "user", "últimos gastos"), optimisticStatus: "sending" };
  const v3 = selectQuickBoxView(afterSecond, before.length, opt);
  assert.equal(v3.mode, "exchange");
  assert.equal(v3.userMessage?.id, "opt-1");
  assert.equal(v3.assistantMessage, null);
});

test("canTruncateQuickReply nunca recorta preguntas, confirmaciones, importes, avisos ni tarjetas", () => {
  const longPlain = "Puedo ayudarte a registrar tus gastos diarios, consultar tus categorías habituales, revisar cómo venís organizando tus presupuestos mensuales y ordenar tus finanzas personales sin complicaciones de manera rápida y clara todos los días desde cualquier pantalla de la aplicación.";
  assert.equal(canTruncateQuickReply(msg("a", "assistant", longPlain)), true);

  // Question -> NEVER truncate
  assert.equal(canTruncateQuickReply(msg("b", "assistant", `${longPlain} ¿Querés probar ahora?`)), false);

  // Pending action -> NEVER truncate
  assert.equal(
    canTruncateQuickReply(msg("c", "assistant", longPlain, { pendingAction: { type: "offer_memory", actionId: "x" } })),
    false,
  );

  // Monetary amount -> NEVER truncate
  assert.equal(canTruncateQuickReply(msg("d", "assistant", `${longPlain} Total: $ 15.000.`)), false);

  // Notice/warning -> NEVER truncate
  assert.equal(canTruncateQuickReply(msg("e", "assistant", `Aviso: ${longPlain}`)), false);

  // Card present -> NEVER truncate
  assert.equal(
    canTruncateQuickReply(msg("f", "assistant", longPlain, { cards: [{ type: "balances", rows: [] }] })),
    false,
  );
});

test("quickBoxDisplayReply acorta a frase breve cuando la tarjeta ya dice todo y conserva avisos/preguntas/otros importes", () => {
  const moveCard = {
    type: "movement",
    transactionId: "11111111-1111-4111-8111-111111111111",
    kind: "expense",
    amount: "7500.00",
    currency: "ARS",
    accountId: "a1",
    accountName: "Billetera Faro",
    categoryId: "c1",
    categoryName: "Comida",
    dateISO: "2026-12-26",
    note: "Coto",
  };

  // Standard created movement -> short phrase
  assert.equal(
    quickBoxDisplayReply(
      msg("m1", "assistant", "Anoté el gasto de $ 7.500 en Comida con Billetera Faro, con fecha de hoy («Coto»).", {
        cards: [moveCard],
      }),
    ),
    "Listo, lo anoté.",
  );

  // Standard corrected movement -> short phrase
  assert.equal(
    quickBoxDisplayReply(
      msg("m2", "assistant", "Corregí el gasto. Quedó en $ 7.500 en Supermercado con Billetera Faro, con fecha de hoy («Coto»).", {
        updatedTransactionId: moveCard.transactionId,
        cards: [{ ...moveCard, categoryName: "Supermercado" }],
      }),
    ),
    "Listo, lo corregí.",
  );

  // With question (memory offer) -> NEVER collapse
  const withQuestion = "Corregí el gasto. Quedó en $ 7.500.\n¿Querés que recuerde que «Coto» va en Supermercado?";
  assert.equal(
    quickBoxDisplayReply(msg("m3", "assistant", withQuestion, { cards: [moveCard] })),
    withQuestion,
  );

  // With FX conversion (different amount in text) -> NEVER collapse
  const withFx = "Anoté el gasto de $ 7.500 en Comida con Billetera Faro. El importe original fue US$ 5, con la cotización Dólar MEP a $ 1.500.";
  assert.equal(
    quickBoxDisplayReply(msg("m4", "assistant", withFx, { cards: [moveCard] })),
    withFx,
  );

  // With warning notice -> NEVER collapse
  const withNotice = "Anoté el gasto de $ 7.500.\nAviso: no se pudo registrar el historial.";
  assert.equal(
    quickBoxDisplayReply(msg("m5", "assistant", withNotice, { cards: [moveCard] })),
    withNotice,
  );
});
