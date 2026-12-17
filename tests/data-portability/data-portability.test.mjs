import assert from "node:assert/strict";
import { test } from "node:test";
import XLSX from "xlsx";
import { createFinanceCsv, FINANCE_CSV_COLUMNS } from "../../src/features/data-portability/data-portability-csv.ts";
import { previewFinanceCsv } from "../../src/features/data-portability/finance-csv-import.ts";
import { readFinanceFile } from "../../src/features/data-portability/finance-file.ts";
import { resolveImportRows, movementKey, saveImportBatch, markImportDuplicates, planImport } from "../../src/features/data-portability/finance-import.ts";
import { classifyBankConcept, classifyImportRows } from "../../src/features/data-portability/bank-concept-classifier.ts";
import { convertFinanceFileToTemplateCsv, convertFinanceFileToWorkbook } from "../../src/features/data-portability/template-converter.ts";
import { buildFinanceWorkbook, buildTemplateWorkbook } from "../../src/features/data-portability/workbook-builder.ts";
import { decimalToCents } from "../../src/lib/money.ts";

const account = { id: "11111111-1111-4111-8111-111111111111", name: "Banco prueba", currency_code: "ARS" };
const target = { id: "22222222-2222-4222-8222-222222222222", name: "Efectivo", currency_code: "ARS" };
const category = { id: "33333333-3333-4333-8333-333333333333", name: "Alimentos", kind: "expense" };
const values = ["movimiento", "2026-12-01", "expense", "", account.name, "", "", "", "", category.name, "ARS", "1500.01", "", "Prueba sintética"];
const csv = createFinanceCsv([values]);
const encode = text => new TextEncoder().encode(text);

function workbook(rows, type = "xlsx") {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "Movimientos");
  return new Uint8Array(XLSX.write(book, { type: "buffer", bookType: type }));
}

test("CSV conserva decimales, comillas, saltos y texto protegido contra fórmulas", () => {
  for (const note of ['=SUM(A1)', '+texto', "'texto", '-comando', 'texto,"citado";puntoycoma\nnueva línea']) {
    const data = [...values]; data[13] = note;
    assert.equal(previewFinanceCsv(createFinanceCsv([data])).rows[0].description, note);
  }
  assert.ok(csv.startsWith('\uFEFF"registro";"fecha";"tipo";'));
  assert.equal(previewFinanceCsv(csv).rows[0].amount, "1500.01");
  assert.equal(previewFinanceCsv(csv.replaceAll('";"', '","')).rows[0].amount, "1500.01");
  assert.throws(() => previewFinanceCsv("incorrecto\n"));
  assert.throws(() => previewFinanceCsv(createFinanceCsv(Array(1001).fill(values))));
});

test("resuelve solo referencias propias; rechaza ambigüedad, tipo y moneda incompatibles", () => {
  const [row] = previewFinanceCsv(csv).rows;
  const valid = resolveImportRows([row], [account, target], [category])[0];
  assert.deepEqual(valid.row.issues, []);
  assert.equal(valid.movement.account_id, account.id);
  assert.ok(resolveImportRows([row], [{...account,id:target.id}, account], [category])[0].row.issues.length);
  assert.ok(resolveImportRows([{...row, account: "cuenta ajena"}], [account], [category])[0].row.issues.length);
  assert.ok(resolveImportRows([row], [{...account,currency_code:"USD"}], [category])[0].row.issues.length);
  assert.ok(resolveImportRows([row], [account], [{...category,kind:"income"}])[0].row.issues.length);
  assert.ok(resolveImportRows([{...row,date:"2026-02-30"}], [account], [category])[0].row.issues.length);
  const transfer = {...row,kind:"transfer",destination:target.name,category:""};
  assert.deepEqual(resolveImportRows([transfer], [account,target], [])[0].row.issues, []);
  assert.ok(resolveImportRows([{...transfer,destination:account.name}], [account,target], [])[0].row.issues.length);
});

test("firma de duplicados usa día argentino y dinero exacto", () => {
  const movement = resolveImportRows(previewFinanceCsv(csv).rows, [account], [category])[0].movement;
  assert.equal(movementKey(movement), movementKey({...movement,amount:"1500.010".slice(0,-1),occurred_at:"2026-12-02T01:00:00Z"}));
  assert.notEqual(movementKey(movement), movementKey({...movement,amount:"1500.02"}));
});

test("CSV, XLSX y XLS producen la misma vista previa de movimientos", async () => {
  const baseline = await readFinanceFile("prueba.csv",encode(csv));
  for (const type of ["xlsx","xls"]) {
    const result = await readFinanceFile(`prueba.${type}`, workbook([[...FINANCE_CSV_COLUMNS],values],type));
    assert.deepEqual(result.rows.map(({ sheet, ...row }) => row), baseline.rows);
  }
});

test("Excel combina hojas reconocidas y documenta las omitidas en XLSX y XLS", async () => {
  for (const type of ["xlsx", "xls"]) {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Saldo", "Resumen"], ["100", "texto"]]), "Resumen");
    for (const name of ["Enero", "Febrero"]) {
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[...FINANCE_CSV_COLUMNS], values]), name);
    }
    const result = await readFinanceFile("multi." + type, new Uint8Array(XLSX.write(book, { type: "buffer", bookType: type })));
    assert.equal(result.rows.length, 2);
    assert.deepEqual(result.rows.map(row => row.sheet), ["Enero", "Febrero"]);
    assert.equal(result.sheets[0].imported, false);
    assert.equal(result.rows[0].amount, "1500.01");
    const resolved = resolveImportRows(result.rows, [account], [category]);
    const client = { from() { return { select() { return this; }, eq() { return this; }, gte() { return this; }, lt() { return this; }, order() { return this; }, async range() { return { data: [], error: null }; } }; } };
    assert.deepEqual((await markImportDuplicates(client, "synthetic", resolved)).map(row => !!row.duplicate), [false, true]);
    book.Sheets.Febrero = XLSX.utils.aoa_to_sheet([[...FINANCE_CSV_COLUMNS], ...Array(1000).fill(values)]);
    await assert.rejects(readFinanceFile("multi." + type, new Uint8Array(XLSX.write(book, { type: "buffer", bookType: type }))), /1000 filas/);
  }
});

test("Excel rechaza dinero numérico, fórmulas y columnas desconocidas", async () => {
  const numeric = [...values]; numeric[11] = 1500.01;
  await assert.rejects(readFinanceFile("a.xlsx",workbook([[...FINANCE_CSV_COLUMNS],numeric])),/formato texto/);
  await assert.rejects(readFinanceFile("a.xlsx",workbook([["incorrecto"],values])),/columnas/);
  const formula = [...values]; formula[13] = {t:"n",f:"1+1",v:2};
  await assert.rejects(readFinanceFile("a.xlsx",workbook([[...FINANCE_CSV_COLUMNS],formula])),/fórmulas/);
});

test("rechaza extensiones no admitidas, PDF inválido y archivos demasiado grandes", async () => {
  for (const name of ["archivo.docx", "archivo.txt"]) {
    await assert.rejects(readFinanceFile(name, encode(csv)), /PDF, CSV, XLSX o XLS/);
  }
  await assert.rejects(readFinanceFile("falso.pdf", encode("no es pdf")), /PDF inválido/);
  await assert.rejects(readFinanceFile("a.csv",new Uint8Array(2000001)),/2 MB/);
});

test("vista previa marca duplicados, consulta solo al propietario y pagina el historial", async () => {
  const resolved = resolveImportRows(previewFinanceCsv(csv).rows,[account],[category]);
  const calls=[];
  const client={from(table){assert.equal(table,"transactions");return {
    select(){return this;},eq(key,value){calls.push([key,value]);return this;},gte(){return this;},lt(){return this;},order(){return this;},
    async range(start){calls.push(["start",start]);return {data:start===0?Array(500).fill(resolved[0].movement):[],error:null};},
  };}};
  const rows=await markImportDuplicates(client,"synthetic-user",[...resolved,...resolved]);
  assert.ok(rows.every(row=>row.duplicate));
  assert.ok(calls.some(([k,v])=>k==="user_id"&&v==="synthetic-user"));
  assert.ok(calls.some(([k,v])=>k==="start"&&v===500));
});

test("persistencia usa una sola RPC y no incluye propietario del archivo", async () => {
  const movements = resolveImportRows(previewFinanceCsv(csv).rows,[account],[category]).map(item=>item.movement);
  const calls=[];
  const client={rpc:async(name,args)=>{calls.push({name,args});return {data:{count:1,already_saved:false},error:null};}};
  await saveImportBatch(client,account.id,movements,false);
  assert.equal(calls.length,1); assert.equal(calls[0].name,"import_finance_movements");
  assert.ok(!("user_id" in calls[0].args.p_rows[0]));
  await assert.rejects(saveImportBatch({rpc:async()=>({error:{code:"PGRST202"}})},account.id,movements,false),/migración/);
});

test("XLSX de Sandía lee hojas Cuentas y Categorías, montos numéricos seguros, multimoneda ARQ y filas sin cuenta", async () => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["Nombre", "Tipo", "Moneda", "Saldo inicial"],
    ["BNA", "Banco", "ARS", 125000.5],
    ["ARQ", "Billetera virtual", "USD", 340.25],
    ["Mercado Pago", "Billetera", "ARS", "0"],
  ]), "Cuentas");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["Nombre", "Tipo", "Color", "Ícono"],
    ["Supermercado", "Egreso", "#1baf7a", "groceries"],
    ["Sueldo", "Ingreso", "#invalid", "invalido"],
  ]), "Categorías");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["Fecha", "Tipo", "Categoría", "Monto", "Moneda", "Cuenta", "Tarjeta", "Cuotas", "Descripción"],
    ["2026-12-10", "Egreso", "Supermercado", 15400.75, "ARS", "ARQ", "", "", "Compra con ARQ en pesos"],
    ["2026-12-11", "Egreso", "Supermercado", 8900, "ARS", "", "", "", "Op. 12345 sin cuenta"],
  ]), "Movimientos");

  const bytes = new Uint8Array(XLSX.write(book, { type: "buffer", bookType: "xlsx" }));
  const parsed = await readFinanceFile("sandia.xlsx", bytes);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].amount, "15400.75");
  assert.equal(parsed.rows[1].amount, "8900.00");
  assert.equal(parsed.rows[1].account, "");
  assert.deepEqual(parsed.rows[1].issues, []);
  assert.equal(parsed.seededAccounts?.length, 3);
  assert.equal(parsed.seededCategories?.length, 2);

  const plan = planImport(parsed.rows, [], [], parsed.seededAccounts, parsed.seededCategories);
  // BNA se pre-carga aunque no tenga movimientos, con su tipo bank y saldo inicial normalizado
  const bna = plan.newAccounts.find(a => a.name === "BNA");
  assert.ok(bna);
  assert.equal(bna.kind, "bank");
  assert.equal(bna.opening_balance, "125000.50");

  // ARQ USD viene de Cuentas y ARQ (ARS) se crea automáticamente para la fila en ARS heredando tipo wallet
  const arqUsd = plan.newAccounts.find(a => a.name === "ARQ" && a.currency_code === "USD");
  const arqArs = plan.newAccounts.find(a => a.name === "ARQ (ARS)" && a.currency_code === "ARS");
  assert.ok(arqUsd && arqArs);
  assert.equal(arqArs.kind, "wallet");

  // Categorías conservan ícono/color válidos y descartan inválidos
  const superCat = plan.newCategories.find(c => c.name === "Supermercado");
  const sueldoCat = plan.newCategories.find(c => c.name === "Sueldo");
  assert.equal(superCat?.icon, "groceries");
  assert.equal(superCat?.icon_color, "#1baf7a");
  assert.equal(sueldoCat?.icon, null);
  assert.equal(sueldoCat?.icon_color, null);

  // Ambas filas quedan válidas: fila 1 apunta a ARQ (ARS) y fila 2 queda con account_id = null (Alertas)
  assert.deepEqual(plan.resolved[0].row.issues, []);
  assert.equal(plan.resolved[0].movement.account_id, arqArs.id);
  assert.deepEqual(plan.resolved[1].row.issues, []);
  assert.equal(plan.resolved[1].movement.account_id, null);

  // Montos numéricos con más de 2 decimales (pérdida de precisión) se rechazan en Sandía
  const badBook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(badBook, XLSX.utils.aoa_to_sheet([
    ["Fecha", "Tipo", "Categoría", "Monto", "Moneda", "Cuenta", "Tarjeta", "Cuotas", "Descripción"],
    ["2026-12-10", "Egreso", "Supermercado", 1500.123, "ARS", "BNA", "", "", "Impreciso"],
  ]), "Movimientos");
  await assert.rejects(
    readFinanceFile("bad.xlsx", new Uint8Array(XLSX.write(badBook, { type: "buffer", bookType: "xlsx" }))),
    /formato texto/,
  );
});

test("conversor universal transforma CSV, XLSX, XLS y PDF bancario BBVA a plantilla Obsidian sin transfer", async () => {
  // 1) Clasificación automática de conceptos bancarios
  assert.equal(classifyBankConcept("PAGO DE HABERES", "income", ""), "Sueldo");
  assert.equal(classifyBankConcept("ADELANTO PARA TRANSF", "income", "Otros ingresos"), "Sueldo");
  assert.equal(classifyBankConcept("PAGO DE TARJETA VISA", "expense", ""), "Deudas");
  assert.equal(classifyBankConcept("RENDIMIENTO DIARIO", "income", ""), "Inversiones");
  assert.equal(classifyBankConcept("RECARGA DE TRANSPORTE SUBE", "expense", ""), "Transporte");
  assert.equal(classifyBankConcept("TRANSFERENCIA INMEDIATA COE", "expense", ""), "Otros gastos");
  assert.equal(classifyBankConcept("Supermercado", "expense", "Alimentos"), "Alimentos");

  // 2) Retrocompatibilidad: CSV antiguo con tipo=transfer se desdobla en expense + income
  const legacyCsv = createFinanceCsv([
    ["movimiento", "2026-10-19", "transfer", "", "BBVA", "", "", "Mercado Pago", "", "", "ARS", "12000.00", "", "Traspaso viejo"],
  ]);
  const unfolded = previewFinanceCsv(legacyCsv);
  assert.equal(unfolded.rows.length, 2);
  assert.equal(unfolded.rows[0].kind, "expense");
  assert.equal(unfolded.rows[0].account, "BBVA");
  assert.equal(unfolded.rows[0].category, "Traspaso entre cuentas");
  assert.equal(unfolded.rows[1].kind, "income");
  assert.equal(unfolded.rows[1].account, "Mercado Pago");
  assert.equal(unfolded.rows[1].category, "Traspaso entre cuentas");

  // 3) Sandía CSV -> plantilla Obsidian (sin transfer, reclasificando PAGO DE HABERES y ADELANTO PARA TRANSF a Sueldo)
  const sandiaCsv = [
    "Fecha,Tipo,Categoría,Monto,Moneda,Cuenta,Tarjeta,Cuotas,Descripción",
    "2026-10-28,Ingreso,Otros ingresos,152902.00,ARS,BBVA,,,PAGO DE HABERES",
    "2026-11-02,Ingreso,Otros ingresos,10000.00,ARS,BBVA,,,ADELANTO PARA TRANSF",
    "2026-11-05,Egreso,,12000.00,ARS,BBVA,,,TRANSFERENCIA INMEDIATA COE",
    "2026-11-06,Egreso,Alimentos,8900.50,ARS,,,,Op. 999888 sin cuenta",
  ].join("\n");

  const fromCsv = await convertFinanceFileToTemplateCsv("movimientos-sandia.csv", encode(sandiaCsv));
  assert.equal(fromCsv.filename, "movimientos-sandia-plantilla-obsidian.csv");
  assert.equal(fromCsv.movementCount, 4);
  assert.ok(fromCsv.csv.startsWith("\uFEFF"));

  const reimportedCsv = await readFinanceFile(fromCsv.filename, encode(fromCsv.csv));
  assert.equal(reimportedCsv.rows.length, 4);
  assert.ok(reimportedCsv.rows.every(row => row.issues.length === 0 && row.kind !== "transfer"));
  assert.equal(reimportedCsv.rows[0].category, "Sueldo");
  assert.equal(reimportedCsv.rows[1].category, "Sueldo");
  assert.equal(reimportedCsv.rows[2].kind, "expense");
  assert.equal(reimportedCsv.rows[2].category, "Otros gastos");
  assert.equal(reimportedCsv.rows[3].account, "");

  // 4) XLSX y XLS multi-hoja preservando registro=cuenta
  for (const type of ["xlsx", "xls"]) {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
      ["Nombre", "Tipo", "Moneda", "Saldo inicial"],
      ["BNA", "Banco", "ARS", 10000.5],
    ]), "Cuentas");
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
      ["Fecha", "Tipo", "Categoría", "Monto", "Moneda", "Cuenta", "Tarjeta", "Cuotas", "Descripción"],
      ["2026-12-10", "Egreso", "", 4000, "ARS", "BNA", "", "", "TRANSFERENCIA INMEDIATA COE"],
    ]), "Movimientos");
    const bytes = new Uint8Array(XLSX.write(book, { type: "buffer", bookType: type }));
    const converted = await convertFinanceFileToTemplateCsv(`sandia.${type}`, bytes);
    assert.equal(converted.accountCount, 1);

    const roundTrip = await readFinanceFile(converted.filename, encode(converted.csv));
    assert.equal(roundTrip.skippedAccountRows, 1);
    assert.equal(roundTrip.seededAccounts?.[0].opening_balance, "10000.50");
    assert.equal(roundTrip.rows[0].kind, "expense");
    assert.equal(roundTrip.rows[0].category, "Otros gastos");
    assert.deepEqual(roundTrip.rows[0].issues, []);
  }

  // 5) PDF bancario BBVA: extrae SALDO ANTERIOR, 3 PAGO DE HABERES + 2 ADELANTO PARA TRANSF como Sueldo,
  // ignora cuadro repetido de página 2 y cuadra exactamente al centavo (12.000,00 + 931.225,47 - 943.225,47 = 0,00).
  const pdfLines = [
    "BBVA RESUMEN DE CUENTA EN PESOS al: 19/11/2026",
    "SALDO ANTERIOR 12.000,00",
    "28/10 PAGO DE HABERES 152.902,00 164.902,00",
    "02/11 ADELANTO PARA TRANSF 10.000,00 174.902,00",
    "05/11 PAGO DE HABERES 293.080,00 467.982,00",
    "10/11 ADELANTO PARA TRANSF 30.000,00 497.982,00",
    "12/11 PAGO DE HABERES 50.000,00 547.982,00",
    "14/11 TRANSFERENCIA RECIBIDA 395.243,47 943.225,47",
    "15/11 TRANSFERENCIA INMEDIATA COE -500.000,00 443.225,47",
    "18/11 TRANSFERENCIA ENVIADA -443.225,47 0,00",
    "SALDO AL 19 DE NOVIEMBRE 0,00",
    "TOTAL MOVIMIENTOS -12.000,00",
    "Transferencias RECIBIDAS",
    "14/11 TRANSFERENCIA RECIBIDA 395.243,47",
  ];
  const pdfStream = `BT\n${pdfLines.map((line, idx) => `1 0 0 1 40 ${760 - idx * 14} Tm (${line}) Tj`).join("\n")}\nET`;
  const syntheticPdf = encode(`%PDF-1.4\n1 0 obj\n<< /Length ${pdfStream.length} >>\nstream\n${pdfStream}\nendstream\nendobj\n%%EOF`);

  const fromPdf = await convertFinanceFileToTemplateCsv("resumen-bbva.pdf", syntheticPdf);
  assert.equal(fromPdf.filename, "resumen-bbva-plantilla-obsidian.csv");
  assert.equal(fromPdf.accountCount, 1);
  assert.equal(fromPdf.movementCount, 8);

  const pdfRoundTrip = await readFinanceFile(fromPdf.filename, encode(fromPdf.csv));
  assert.equal(pdfRoundTrip.seededAccounts?.[0].name, "BBVA");
  assert.equal(pdfRoundTrip.seededAccounts?.[0].opening_balance, "12000.00");
  assert.equal(pdfRoundTrip.rows.length, 8);
  assert.ok(pdfRoundTrip.rows.every(row => row.issues.length === 0 && row.kind !== "transfer"));

  const salaryRows = pdfRoundTrip.rows.filter(row => row.category === "Sueldo");
  assert.equal(salaryRows.length, 5);
  assert.ok(salaryRows.every(row => row.kind === "income"));

  const opening = decimalToCents(pdfRoundTrip.seededAccounts[0].opening_balance);
  const credits = pdfRoundTrip.rows.filter(r => r.kind === "income").reduce((acc, r) => acc + decimalToCents(r.amount), 0n);
  const debits = pdfRoundTrip.rows.filter(r => r.kind === "expense").reduce((acc, r) => acc + decimalToCents(r.amount), 0n);
  assert.equal(credits, 93122547n);
  assert.equal(debits, 94322547n);
  assert.equal(opening + credits - debits, 0n);
});

test("Round-trip XLSX por hojas conserva categorías con color/ícono, cuentas multimoneda con saldo exacto y movimientos", async () => {
  const bytes = buildFinanceWorkbook({
    categories: [
      { name: "Comida", kind: "expense", icon_color: "#eda100", icon: "food" },
      { name: "Sueldo", kind: "income", icon_color: "#1baf7a", icon: "salary" },
    ],
    accounts: [
      { name: "BBVA", kind: "bank", currency_code: "ARS", opening_balance: "152902.05" },
      { name: "ARQ", kind: "wallet", currency_code: "USD", opening_balance: "250.50" },
      { name: "ARQ", kind: "wallet", currency_code: "ARS", opening_balance: "12000.00" },
    ],
    movements: [
      {
        date: "2026-11-10",
        kind: "income",
        category: "Sueldo",
        amount: "152902.00",
        currency: "ARS",
        account: "BBVA",
        description: "PAGO DE HABERES",
      },
      {
        date: "2026-11-11",
        kind: "expense",
        category: "Comida",
        amount: "15.25",
        currency: "USD",
        account: "ARQ",
        description: "=SUM(A1) almuerzo",
      },
      {
        date: "2026-11-12",
        kind: "expense",
        category: "Comida",
        amount: "8500.00",
        currency: "ARS",
        account: "ARQ",
        description: "+panadería",
      },
    ],
  });

  const parsed = await readFinanceFile("respaldo-obsidian.xlsx", bytes);
  assert.equal(parsed.seededCategories?.length, 2);
  assert.equal(parsed.seededCategories?.[0].icon, "food");
  assert.equal(parsed.seededCategories?.[0].icon_color, "#eda100");
  assert.equal(parsed.seededCategories?.[1].icon, "salary");
  assert.equal(parsed.seededCategories?.[1].icon_color, "#1baf7a");

  assert.equal(parsed.seededAccounts?.length, 3);
  assert.equal(parsed.seededAccounts?.[0].opening_balance, "152902.05");
  assert.equal(parsed.seededAccounts?.[1].currency_code, "USD");
  assert.equal(parsed.seededAccounts?.[2].currency_code, "ARS");

  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.rows[0].kind, "income");
  assert.equal(parsed.rows[1].description, "=SUM(A1) almuerzo");
  assert.equal(parsed.rows[2].description, "+panadería");

  const plan = planImport(parsed.rows, [], [], parsed.seededAccounts, parsed.seededCategories);
  assert.equal(plan.newAccounts.length, 3);
  assert.equal(plan.newCategories.length, 2);
  assert.equal(plan.resolved.filter(r => r.row.issues.length > 0).length, 0);

  // Confirm USD and ARS movements on "ARQ" resolved to separate account IDs.
  const arqUsdMove = plan.resolved[1].movement;
  const arqArsMove = plan.resolved[2].movement;
  assert.ok(arqUsdMove.account_id);
  assert.ok(arqArsMove.account_id);
  assert.notEqual(arqUsdMove.account_id, arqArsMove.account_id);

  // Official template workbook parses cleanly with 3 sheets.
  const templateParsed = await readFinanceFile("obsidian-finances-plantilla.xlsx", buildTemplateWorkbook());
  assert.equal(templateParsed.sheets?.filter(s => s.imported).length, 3);
  assert.equal(templateParsed.rows.length, 1);
});

test("XLSX de 6 hojas estilo Sandía mapea íconos Lucide, omite hojas vacías, detecta ingresos mal marcados como Egreso y soporta solo Cuentas/Categorías", async () => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["Nombre", "Tipo", "Color", "Ícono"],
    ["Comida", "Egreso", "#eda100", "utensils"],
    ["Educación", "Egreso", "#3987e5", "graduation-cap"],
    ["Supermercado", "Egreso", "#6f9a1c", "shopping-cart"],
    ["Salud", "Egreso", "#e34948", "heart-pulse"],
    ["Servicios", "Egreso", "#c98500", "zap"],
    ["Suscripciones", "Egreso", "#7a3fc1", "repeat"],
    ["Transporte", "Egreso", "#0d9ec4", "car"],
    ["Inversiones", "Ingreso", "#1baf7a", "line-chart"],
    ["Ropa", "Egreso", "#d55181", "shirt"],
    ["Sueldo", "Ingreso", "#008300", "briefcase"],
  ]), "Categorías");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["Nombre", "Tipo", "Moneda", "Saldo inicial"],
    ["BBVA", "Banco", "ARS", "12000.00"],
    ["ARQ", "Billetera virtual", "USD", "100.00"],
    ["ARQ", "Billetera virtual", "ARS", "5000.00"],
  ]), "Cuentas");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["Fecha", "Tipo", "Categoría", "Monto", "Moneda", "Cuenta", "Tarjeta", "Cuotas", "Descripción"],
    ["2026-11-05", "Egreso", "Otros gastos", "152902.00", "ARS", "BBVA", "", "", "PAGO DE HABERES"],
    ["2026-11-06", "Egreso", "Otros gastos", "20000.00", "ARS", "BBVA", "", "", "Transferencia recibida"],
    ["2026-11-07", "Egreso", "Comida", "4500.00", "ARS", "ARQ", "", "", "Almuerzo"],
    ["2026-11-08", "Egreso", "Comida", "12.50", "USD", "ARQ", "", "", "Coffee"],
  ]), "Movimientos");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Tarjeta", "Cierre"]]), "Tarjetas");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Bien", "Valor"]]), "Bienes");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Activo", "Cantidad"]]), "Inversiones");

  const bytes = new Uint8Array(XLSX.write(book, { type: "buffer", bookType: "xlsx" }));
  const parsed = await readFinanceFile("sandia-6-hojas.xlsx", bytes);

  const iconByName = new Map((parsed.seededCategories ?? []).map(c => [c.name, c.icon]));
  assert.equal(iconByName.get("Comida"), "food");
  assert.equal(iconByName.get("Educación"), "education");
  assert.equal(iconByName.get("Supermercado"), "groceries");
  assert.equal(iconByName.get("Salud"), "health");
  assert.equal(iconByName.get("Servicios"), "utilities");
  assert.equal(iconByName.get("Suscripciones"), "subscriptions");
  assert.equal(iconByName.get("Transporte"), "transport");
  assert.equal(iconByName.get("Inversiones"), "investment");
  assert.equal(iconByName.get("Ropa"), "clothing");
  assert.equal(iconByName.get("Sueldo"), "salary");

  const omittedSheets = (parsed.sheets ?? []).filter(s => !s.imported).map(s => s.name);
  assert.deepEqual(omittedSheets, ["Tarjetas", "Bienes", "Inversiones"]);

  const classified = classifyImportRows(parsed.rows);
  assert.equal(classified[0].suspectedIncome, true);
  assert.equal(classified[1].suspectedIncome, true);
  assert.equal(classified[2].suspectedIncome, undefined);

  // Structure-only workbook (only Cuentas + Categorías, no Movimientos) is accepted.
  const structureBook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(structureBook, XLSX.utils.aoa_to_sheet([
    ["Nombre", "Tipo", "Moneda", "Saldo inicial"],
    ["Efectivo", "Efectivo", "ARS", "5000.00"],
  ]), "Cuentas");
  XLSX.utils.book_append_sheet(structureBook, XLSX.utils.aoa_to_sheet([
    ["Nombre", "Tipo", "Color", "Ícono"],
    ["Comida", "Egreso", "#eda100", "utensils"],
  ]), "Categorías");
  const structureParsed = await readFinanceFile(
    "solo-estructura.xlsx",
    new Uint8Array(XLSX.write(structureBook, { type: "buffer", bookType: "xlsx" })),
  );
  assert.equal(structureParsed.rows.length, 0);
  assert.equal(structureParsed.seededAccounts?.length, 1);
  assert.equal(structureParsed.seededCategories?.length, 1);

  // Universal converter to multi-sheet XLSX normalizes CSV into Categorías, Cuentas, Movimientos.
  const converted = await convertFinanceFileToWorkbook("extracto.csv", encode(csv));
  assert.equal(converted.filename, "extracto-plantilla-obsidian.xlsx");
  const convertedParsed = await readFinanceFile(converted.filename, converted.workbook);
  assert.equal(convertedParsed.rows.length, 1);
  assert.equal(convertedParsed.seededAccounts?.length, 1);
  assert.equal(convertedParsed.seededCategories?.length, 1);
});
