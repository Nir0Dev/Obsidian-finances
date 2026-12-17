import assert from "node:assert/strict";
import test from "node:test";
import { inferCounterpartyAccount, inferOwnerFromRows, suggestsOwnTransfer } from "../../src/features/data-portability/import-owner.ts";
import { translateOwnTransfers } from "../../src/features/data-portability/transfer-translator.ts";

test("sugiere revisar una transferencia con nombre completo, incluso apellido primero", () => {
  assert.equal(suggestsOwnTransfer("TRANSF. PEREZ, JULIAN", "Julián Pérez"), true);
  for (const concept of ["Transferencia Pérez", "Transferencia Julián Pereyra", "Pago Julián Pérez"]) {
    assert.equal(suggestsOwnTransfer(concept, "Julián Pérez"), false);
  }
  assert.equal(suggestsOwnTransfer("Transferencia Pérez", "Pérez"), false);
});

test("matchea segundo nombre omitido, barra separadora y apellido truncado al final sin falsos positivos", () => {
  assert.equal(suggestsOwnTransfer("TRANSF. NICOLAS LEANDRO ONTIVERO", "Nicolás Ontivero"), true);
  assert.equal(suggestsOwnTransfer("TRANSF. ONTIVERO /NICOLAS LEANDRO", "Nicolás Ontivero"), true);
  assert.equal(suggestsOwnTransfer("TRANSF. NICOLAS LEANDRO ONTIVE", "Nicolás Ontivero"), true);
  // No debe matchear apellidos distintos ni prefijos en medio del texto
  assert.equal(suggestsOwnTransfer("TRANSF. NICOLAS LEANDRO PEREYRA", "Nicolás Pérez"), false);
  assert.equal(suggestsOwnTransfer("TRANSF. JULIAN PERE", "Julián Pérez"), false);
  assert.equal(suggestsOwnTransfer("COMPRA NICOLAS LEANDRO ONTIVE", "Nicolás Ontivero"), false);
});

test("reconoce indicadores explícitos y alias de cuentas propias", () => {
  const accounts = [
    { id: "acc-arq", name: "ARQ", currency_code: "USD" },
    { id: "acc-mp", name: "Mercado Pago", currency_code: "ARS" },
    { id: "acc-nx", name: "Naranja X", currency_code: "ARS" },
    { id: "acc-bna", name: "BNA", currency_code: "ARS" },
  ];

  assert.equal(suggestsOwnTransfer("TRANSFERENCIA INMEDIATA COE", ""), true);
  assert.equal(suggestsOwnTransfer("ADELANTO PARA TRANSF", ""), true);
  assert.equal(suggestsOwnTransfer("DOLARAPP / FINANCEWIND", "", accounts, "acc-bna"), true);
  assert.equal(suggestsOwnTransfer("TRANSF. A MERCADO PAGO", "", accounts, "acc-bna"), true);
  assert.equal(suggestsOwnTransfer("TRANSF. DESDE NARANJA X", "", accounts, "acc-mp"), true);

  assert.equal(inferCounterpartyAccount("FINANCEWIND USD", "acc-other", "USD", accounts), "acc-arq");
  assert.equal(inferCounterpartyAccount("TRANSF. A MERCADO PAGO", "acc-bna", "ARS", accounts), "acc-mp");
  assert.equal(inferCounterpartyAccount("TRANSF. SIN ENTIDAD CONOCIDA", "acc-bna", "ARS", accounts), null);
});

test("fusiona patas espejo en una sola transferencia y traduce transferencias de una sola pata", () => {
  const accounts = [
    { id: "acc-bna", name: "BNA", currency_code: "ARS" },
    { id: "acc-mp", name: "Mercado Pago", currency_code: "ARS" },
    { id: "acc-nx", name: "Naranja X", currency_code: "ARS" },
  ];

  const rows = [
    // Par espejo viernes -> lunes (±1 día hábil), mismo importe ARS
    {
      line: 2, date: "2026-12-04", kind: "expense", account: "acc-bna", destination: "",
      category: "cat-1", currency: "ARS", amount: "25000.00",
      description: "TRANSFERENCIA INMEDIATA COE", issues: [],
    },
    {
      line: 3, date: "2026-12-07", kind: "income", account: "acc-mp", destination: "",
      category: "cat-2", currency: "ARS", amount: "25000.00",
      description: "Recibiste dinero BNA", issues: [],
    },
    // Transferencia simple confirmada por titular truncado, sin cuenta contraparte deducible -> destino pendiente ""
    {
      line: 4, date: "2026-12-08", kind: "expense", account: "acc-mp", destination: "",
      category: "cat-1", currency: "ARS", amount: "10000.00",
      description: "TRANSF. NICOLAS LEANDRO ONTIVE", issues: [],
    },
    // Transferencia simple de ingreso donde se deduce la cuenta origen Naranja X
    {
      line: 5, date: "2026-12-09", kind: "income", account: "acc-mp", destination: "",
      category: "cat-2", currency: "ARS", amount: "5000.00",
      description: "TRANSF. NARANJA X ONTIVERO /NICOLAS LEANDRO", issues: [],
    },
    // Gasto normal (no debe tocarse)
    {
      line: 6, date: "2026-12-09", kind: "expense", account: "acc-mp", destination: "",
      category: "cat-1", currency: "ARS", amount: "3200.00",
      description: "Supermercado", issues: [],
    },
  ];

  const result = translateOwnTransfers(rows, "Nicolás Ontivero", accounts);
  assert.equal(result.mergedCount, 1);
  assert.equal(result.translatedCount, 3);
  assert.equal(result.rows.length, 4);

  // Par fusionado: una sola transferencia BNA -> MP (no duplica saldo)
  assert.equal(result.rows[0].kind, "transfer");
  assert.equal(result.rows[0].account, "acc-bna");
  assert.equal(result.rows[0].destination, "acc-mp");
  assert.equal(result.rows[0].category, "");

  // Pata única de egreso -> destino pendiente ""
  assert.equal(result.rows[1].kind, "transfer");
  assert.equal(result.rows[1].account, "acc-mp");
  assert.equal(result.rows[1].destination, "");
  assert.equal(result.rows[1].category, "");

  // Pata única de ingreso -> destino MP, origen deducido Naranja X
  assert.equal(result.rows[2].kind, "transfer");
  assert.equal(result.rows[2].account, "acc-nx");
  assert.equal(result.rows[2].destination, "acc-mp");
  assert.equal(result.rows[2].category, "");

  // Gasto normal intacto
  assert.equal(result.rows[3].kind, "expense");
  assert.equal(result.rows[3].account, "acc-mp");
});

test("auto-infiere el titular desde transferencias enviadas/recibidas, excluye familiares y deduplica Op. XXXXX", () => {
  const rows = [
    {
      line: 2, date: "2026-10-19", kind: "expense", account: "acc-bbva", destination: "",
      category: "cat-1", currency: "ARS", amount: "12000.00",
      description: "Transferencia enviada NICOLAS LEANDRO ONTIVERO", issues: [],
    },
    {
      line: 3, date: "2026-10-19", kind: "income", account: "", destination: "",
      category: "cat-2", currency: "ARS", amount: "12000.00",
      description: "Transferencia recibida NICOLAS LEANDRO ONTIVERO", issues: [],
    },
    // Familiar con mismo apellido pero distinto nombre de pila -> NO debe marcarse como transferencia propia
    {
      line: 27, date: "2026-10-20", kind: "expense", account: "acc-bbva", destination: "",
      category: "cat-1", currency: "ARS", amount: "5000.00",
      description: "Transferencia enviada ONTIVERO CARLOS VICENTE", issues: [],
    },
    // Operación repetida con mismo código Op. 15214031893 el mismo día/cuenta/moneda/monto
    {
      line: 81, date: "2026-10-21", kind: "expense", account: "acc-arq", destination: "",
      category: "cat-1", currency: "USD", amount: "33.56",
      description: "Compra exterior (Op. 15214031893)", issues: [],
    },
    {
      line: 82, date: "2026-10-21", kind: "expense", account: "acc-arq", destination: "",
      category: "cat-1", currency: "USD", amount: "33.56",
      description: "Compra exterior duplicada (Op. 15214031893)", issues: [],
    },
  ];

  const inferred = inferOwnerFromRows(rows);
  assert.equal(inferred, "Nicolas Leandro Ontivero");
  assert.equal(suggestsOwnTransfer("Transferencia enviada ONTIVERO CARLOS VICENTE", inferred), false);
  assert.equal(suggestsOwnTransfer("Transferencia enviada ONTIVERO CARLOS VICENTE", "Nicolás Ontivero"), false);

  const translated = translateOwnTransfers(rows, inferred, [
    { id: "acc-bbva", name: "BBVA", currency_code: "ARS" },
    { id: "acc-arq", name: "ARQ", currency_code: "USD" },
  ]);

  // Filas 2 y 3 fusionadas en 1 transferencia BBVA -> "" (Sin método)
  assert.equal(translated.mergedCount, 1);
  assert.equal(translated.rows[0].kind, "transfer");
  assert.equal(translated.rows[0].account, "acc-bbva");
  assert.equal(translated.rows[0].destination, "");

  // Fila 27 (familiar ONTIVERO CARLOS VICENTE) queda como gasto a tercero
  assert.equal(translated.rows[1].kind, "expense");
  assert.equal(translated.rows[1].description, "Transferencia enviada ONTIVERO CARLOS VICENTE");

  // Filas 81 y 82: la primera válida, la segunda marcada automáticamente como duplicada por Op. 15214031893
  assert.equal(Boolean(translated.rows[2].duplicate), false);
  assert.equal(translated.rows[3].duplicate, true);
});
