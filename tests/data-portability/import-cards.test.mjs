import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import XLSX from "xlsx";
import { readFinanceFile } from "../../src/features/data-portability/finance-file.ts";
import { planImport } from "../../src/features/data-portability/finance-import.ts";
import { previewFinanceCsv } from "../../src/features/data-portability/finance-csv-import.ts";
import { buildObsidianTemplateCsv } from "../../src/features/data-portability/template-csv-builder.ts";
import { buildFinanceWorkbook } from "../../src/features/data-portability/workbook-builder.ts";
import { createMigratedTestDb } from "../helpers/pglite-db.mjs";

const card = { bank: "Banco Ficticio", network: "mastercard", last_four: "0042", credit_limit: "1000.00", closing_day: "20", due_day: "5", tracking_from: "2026-10-01" };
const movement = { date: "2026-11-10", kind: "expense", category: "Comida", amount: "900.00", currency: "ARS", account: "Plástico", description: "Consumo ficticio" };
const cardAccount = { name: "Plástico", kind: "credit", currency_code: "ARS", opening_balance: "-500.00", card };

let db;
before(async () => { db = await createMigratedTestDb(); });
after(async () => { await db?.close(); });

async function login(user) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: user, role: "authenticated" })]);
  await db.exec("set role authenticated");
}
const bundle = (n, rows, accounts, categories = []) => db.query(
  "select public.import_finance_bundle($1,$2,$3,$4,true) as result",
  [`aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`, JSON.stringify(rows), JSON.stringify(accounts), JSON.stringify(categories)],
);
const saved = async () => (await db.query(
  `select a.name, a.kind, a.opening_balance::text, c.bank, c.network, c.last_four, c.credit_limit::text, c.closing_day, c.due_day, c.tracking_from::text
     from public.accounts a left join public.credit_card_configs c on c.account_id = a.id order by a.name`,
)).rows;

test("Excel exportado conserva la tarjeta y se importa configurada, aunque el historial supere el límite", async () => {
  const bytes = buildFinanceWorkbook({ categories: [{ name: "Comida", kind: "expense" }], accounts: [cardAccount], movements: [movement] });
  const parsed = await readFinanceFile("datos.xlsx", bytes);
  assert.deepEqual(parsed.seededAccounts, [cardAccount]);
  // The preview action normalizes every file through the CSV template.
  const csv = previewFinanceCsv(buildObsidianTemplateCsv(parsed.rows, { accounts: parsed.seededAccounts }));
  assert.deepEqual(csv.seededAccounts, [cardAccount]);

  const plan = planImport(csv.rows, [], [], csv.seededAccounts, parsed.seededCategories);
  await login("card-import-user");
  const result = await bundle(1, plan.resolved.map(item => item.row), plan.newAccounts, plan.newCategories);
  assert.equal(result.rows[0].result.count, 1);
  assert.deepEqual(await saved(), [{
    name: "Plástico", kind: "credit", opening_balance: "-500.00", bank: "Banco Ficticio", network: "mastercard", last_four: "0042",
    credit_limit: "1000.00", closing_day: 20, due_day: 5, tracking_from: "2026-10-01",
  }]);
  assert.equal((await bundle(1, plan.resolved.map(item => item.row), plan.newAccounts, plan.newCategories)).rows[0].result.already_saved, true);
});

test("Excel anterior: reconoce por el nombre las tarjetas exportadas como Otra y sigue desde su primer movimiento", async () => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["Nombre", "Tipo", "Moneda", "Saldo inicial"],
    ["Ficticio Visa", "Otra", "ARS", "-300.00"],
    ["Ficticio Master", "Otra", "ARS", "0.00"],
    ["Visa Débito", "Otra", "ARS", "10.00"],
    ["Caja común", "Otra", "ARS", "20.00"],
  ]), "Cuentas");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["Fecha", "Tipo", "Categoría", "Monto", "Moneda", "Cuenta", "Tarjeta", "Cuotas", "Descripción"],
    ["2026-11-10", "Egreso", "Comida", "50.00", "ARS", "Ficticio Visa", "", "", "Consumo ficticio"],
  ]), "Movimientos");
  const parsed = await readFinanceFile("viejo.xlsx", new Uint8Array(XLSX.write(book, { type: "buffer", bookType: "xlsx" })));
  assert.deepEqual(parsed.seededAccounts.map(a => [a.kind, a.card?.network]), [["credit", "visa"], ["credit", "mastercard"], ["other", undefined], ["other", undefined]]);

  const plan = planImport(parsed.rows, [], [], parsed.seededAccounts);
  await login("old-card-user");
  await bundle(2, plan.resolved.map(item => item.row), plan.newAccounts, plan.newCategories);
  const rows = await saved();
  assert.equal(rows.find(r => r.name === "Ficticio Visa").tracking_from, "2026-11-10");
  assert.equal(rows.find(r => r.name === "Ficticio Visa").credit_limit, null);
  assert.equal(rows.filter(r => r.network).length, 2);
});

test("un archivo nuevo respeta el tipo Otra aunque el nombre parezca una tarjeta", async () => {
  const bytes = buildFinanceWorkbook({ accounts: [{ name: "Ahorro Visa", kind: "other", currency_code: "ARS", opening_balance: "1.00" }] });
  assert.equal((await readFinanceFile("nuevo.xlsx", bytes)).seededAccounts[0].kind, "other");
});

test("SQL: importa tarjetas e inversiones sin movimientos; datos inválidos revierten todo", async () => {
  await login("only-cards-user");
  const id = "99999999-9999-4999-8999-999999999991";
  const other = "99999999-9999-4999-8999-999999999992";
  await assert.rejects(bundle(3, [], [{ ...cardAccount, id, card: { ...card, closing_day: "45" } }]));
  await assert.rejects(bundle(3, [], [{ ...cardAccount, id, card: "texto" }]));
  await assert.rejects(bundle(3, [], []));
  assert.deepEqual(await saved(), []);
  await bundle(3, [], [{ ...cardAccount, id, card: { ...card, credit_limit: "1000,50" } }, { id: other, name: "Fondo", kind: "investment", currency_code: "USD", opening_balance: "5.00" }]);
  assert.deepEqual((await saved()).map(r => [r.name, r.kind, r.credit_limit]), [["Fondo", "investment", null], ["Plástico", "credit", "1000.50"]]);
});
