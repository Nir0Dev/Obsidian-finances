import assert from "node:assert/strict";
import { test } from "node:test";
import XLSX from "xlsx";
import { createFinanceCsv, FINANCE_CSV_COLUMNS } from "../../src/features/data-portability/data-portability-csv.ts";
import { previewFinanceCsv } from "../../src/features/data-portability/finance-csv-import.ts";
import { readFinanceFile } from "../../src/features/data-portability/finance-file.ts";
import { resolveImportRows, movementKey, saveImportBatch, markImportDuplicates, planImport } from "../../src/features/data-portability/finance-import.ts";
import { convertFinanceFileToTemplateCsv } from "../../src/features/data-portability/template-converter.ts";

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
  for (const note of ['=SUM(A1)', '+texto', "'texto", '-comando', 'texto,"citado"\nnueva línea']) {
    const data = [...values]; data[13] = note;
    assert.equal(previewFinanceCsv(createFinanceCsv([data])).rows[0].description, note);
  }
  assert.equal(previewFinanceCsv(csv).rows[0].amount, "1500.01");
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

test("rechaza PDF, extensiones no admitidas y archivos demasiado grandes", async () => {
  for (const name of ["archivo.PDF", "archivo.txt"]) {
    await assert.rejects(readFinanceFile(name, encode(csv)), /CSV, XLSX o XLS/);
  }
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

test("conversor universal transforma CSV, XLSX y XLS a plantilla Obsidian con round-trip limpio", async () => {
  const sandiaCsv = [
    "Fecha,Tipo,Categoría,Monto,Moneda,Cuenta,Tarjeta,Cuotas,Descripción",
    "2026-10-19,Egreso,Otros,12000,ARS,BBVA,,,Transferencia enviada NICOLAS LEANDRO ONTIVERO",
    "2026-10-19,Ingreso,Otros,12000,ARS,,,,Transferencia recibida NICOLAS LEANDRO ONTIVERO",
    "2026-10-20,Egreso,Alimentos,5000,ARS,BBVA,,,Transferencia enviada ONTIVERO CARLOS VICENTE",
    "2026-10-21,Egreso,Alimentos,8900.50,ARS,,,,Op. 999888 sin cuenta",
  ].join("\n");

  const fromCsv = await convertFinanceFileToTemplateCsv("movimientos-sandia.csv", encode(sandiaCsv), "");
  assert.equal(fromCsv.filename, "movimientos-sandia-plantilla-obsidian.csv");
  assert.equal(fromCsv.owner, "Nicolas Leandro Ontivero");
  assert.equal(fromCsv.mergedCount, 1);
  assert.equal(fromCsv.movementCount, 3);
  assert.ok(fromCsv.csv.startsWith("\uFEFF"));

  // Round-trip: el CSV convertido se vuelve a importar sin errores
  const reimportedCsv = await readFinanceFile(fromCsv.filename, encode(fromCsv.csv));
  assert.equal(reimportedCsv.rows.length, 3);
  assert.ok(reimportedCsv.rows.every(row => row.issues.length === 0));
  assert.equal(reimportedCsv.rows[0].kind, "transfer");
  assert.equal(reimportedCsv.rows[0].account, "BBVA");
  assert.equal(reimportedCsv.rows[0].destination, "");
  assert.equal(reimportedCsv.rows[1].kind, "expense");
  assert.equal(reimportedCsv.rows[2].account, "");

  // También funciona para XLSX y XLS multi-hoja preservando filas registro=cuenta
  for (const type of ["xlsx", "xls"]) {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
      ["Nombre", "Tipo", "Moneda", "Saldo inicial"],
      ["BNA", "Banco", "ARS", 10000.5],
      ["Mercado Pago", "Billetera virtual", "ARS", 0],
    ]), "Cuentas");
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
      ["Fecha", "Tipo", "Categoría", "Monto", "Moneda", "Cuenta", "Tarjeta", "Cuotas", "Descripción"],
      ["2026-12-10", "Egreso", "Otros", 4000, "ARS", "BNA", "", "", "TRANSFERENCIA INMEDIATA COE"],
    ]), "Movimientos");
    const bytes = new Uint8Array(XLSX.write(book, { type: "buffer", bookType: type }));
    const converted = await convertFinanceFileToTemplateCsv(`sandia.${type}`, bytes, "Nicolás Ontivero");
    assert.equal(converted.filename, "sandia-plantilla-obsidian.csv");
    assert.equal(converted.accountCount, 2);
    assert.equal(converted.translatedCount, 1);

    const roundTrip = await readFinanceFile(converted.filename, encode(converted.csv));
    assert.equal(roundTrip.skippedAccountRows, 2);
    assert.equal(roundTrip.seededAccounts?.length, 2);
    assert.equal(roundTrip.seededAccounts?.[0].name, "BNA");
    assert.equal(roundTrip.seededAccounts?.[0].opening_balance, "10000.50");
    assert.equal(roundTrip.rows.length, 1);
    assert.equal(roundTrip.rows[0].kind, "transfer");
    assert.deepEqual(roundTrip.rows[0].issues, []);
  }
});
