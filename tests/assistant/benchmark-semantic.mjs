// Manual semantic search benchmark (NOT executed by `pnpm test`).
// Usage: node tests/assistant/benchmark-semantic.mjs
// Uses OPENROUTER_TEST_API_KEY from process.env or .env.local (never hardcoded).

import assert from "node:assert/strict";
import fs from "node:fs";
import { createOpenRouterClient } from "../../src/features/assistant/openrouter.ts";
import { buildTransactionIndexText, formatPgVector, hashIndexText } from "../../src/features/assistant/embeddings.ts";
import { createMigratedTestDb } from "../helpers/pglite-db.mjs";

function loadTestApiKey() {
  if (process.env.OPENROUTER_TEST_API_KEY) return process.env.OPENROUTER_TEST_API_KEY.trim();
  if (fs.existsSync(".env.local")) {
    const m = fs.readFileSync(".env.local", "utf8").match(/^OPENROUTER_TEST_API_KEY=(.+)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  throw new Error("Missing OPENROUTER_TEST_API_KEY");
}

const apiKey = loadTestApiKey();
const ai = createOpenRouterClient({ apiKey });
const db = await createMigratedTestDb();
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];

try {
  await db.exec("set role authenticated");
  await q("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: "user_sem_bench_v2", role: "authenticated" })]);

  const acc = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Mercado Pago','wallet','ARS',500000) returning id")).id;
  const catNames = ["Comida", "Supermercado", "Transporte", "Suscripciones", "Salud", "Entretenimiento", "Servicios", "Otros"];
  const cats = {};
  for (const name of catNames) {
    cats[name] = (await one("insert into categories(name,kind) values($1,'expense') returning id", [name])).id;
  }

  const fixtures = [
    { key: "netflix", cat: "Suscripciones", amount: "12000.00", note: "Netflix plan estándar" },
    { key: "spotify", cat: "Suscripciones", amount: "4500.00", note: "Spotify Premium" },
    { key: "disney", cat: "Suscripciones", amount: "8900.00", note: "Disney Plus" },
    { key: "birras", cat: "Entretenimiento", amount: "14500.50", note: "Birras en Palermo con amigos" },
    { key: "asado", cat: "Comida", amount: "22300.00", note: "Asado del sábado con los chicos" },
    { key: "bar", cat: "Entretenimiento", amount: "11000.00", note: "Tragos en bar con amigos" },
    { key: "ypf", cat: "Transporte", amount: "35000.00", note: "Nafta súper en estación YPF" },
    { key: "shell", cat: "Transporte", amount: "28500.00", note: "Combustible Shell V-Power" },
    { key: "taller", cat: "Otros", amount: "45000.00", note: "Cambio de aceite y filtro del auto" },
    { key: "farmacity", cat: "Salud", amount: "9800.25", note: "Farmacity ibuprofeno y remedios" },
    { key: "dentista", cat: "Salud", amount: "32000.00", note: "Consulta odontólogo limpieza" },
    { key: "vet", cat: "Otros", amount: "18000.00", note: "Veterinaria vacunas del perro" },
    { key: "alimento_perro", cat: "Otros", amount: "24000.00", note: "Bolsa de alimento balanceado mascota" },
    { key: "rappi", cat: "Comida", amount: "13200.00", note: "Rappi hamburguesas a domicilio" },
    { key: "pedidosya", cat: "Comida", amount: "9400.00", note: "PedidosYa empanadas delivery" },
    { key: "coto", cat: "Supermercado", amount: "42000.00", note: "Compra semanal en Coto" },
    { key: "verduleria", cat: "Supermercado", amount: "8500.00", note: "Frutas y verduras en verdulería" },
    { key: "uber", cat: "Transporte", amount: "5600.00", note: "Viaje en Uber al centro" },
    { key: "megatlon", cat: "Salud", amount: "38000.00", note: "Cuota mensual gimnasio Megatlon" },
    { key: "regalo_mama", cat: "Otros", amount: "25000.00", note: "Regalo de cumpleaños para mamá" },
    { key: "luz", cat: "Servicios", amount: "19500.00", note: "Factura de luz Edenor" },
    { key: "internet", cat: "Servicios", amount: "27000.00", note: "Internet fibra óptica Fibertel" },
  ];

  const idByKey = {};
  const texts = [];
  for (const f of fixtures) {
    const row = await one(
      "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',$3,$4,'2026-12-15T12:00:00-03:00') returning id",
      [acc, cats[f.cat], f.amount, f.note],
    );
    idByKey[f.key] = row.id;
    texts.push(buildTransactionIndexText(f.note, f.cat));
  }

  const goalRow = await one(
    "insert into savings_goals(name,currency_code,amount,saved,target_date,icon,icon_color) values('Vacaciones en Bariloche','USD',1500,600,'2027-07-01','plane','#3987e5') returning id",
  );
  const fixedRow = await one(
    "insert into fixed_expenses(name,currency_code,amount,due_day,start_month,account_id,category_id,frequency) values('Alquiler departamento','ARS',350000,10,'2026-12-01',$1,$2,'monthly') returning id",
    [acc, cats["Servicios"]],
  );

  const allEmb = await ai.embed([...texts, "Vacaciones en Bariloche", "Alquiler departamento"]);
  let totalCost = allEmb.usage.costUsd;

  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    await q(
      "insert into assistant_embeddings(source_type,source_id,transaction_id,model,content_hash,content_text,embedding) values('transaction',$1,$1,'baai/bge-m3',$2,$3,$4::vector)",
      [idByKey[f.key], hashIndexText(texts[i]), texts[i], formatPgVector(allEmb.vectors[i])],
    );
  }
  await q(
    "insert into assistant_embeddings(source_type,source_id,goal_id,model,content_hash,content_text,embedding) values('goal',$1,$1,'baai/bge-m3',$2,$3,$4::vector)",
    [goalRow.id, hashIndexText("Vacaciones en Bariloche"), "Vacaciones en Bariloche", formatPgVector(allEmb.vectors[fixtures.length])],
  );
  await q(
    "insert into assistant_embeddings(source_type,source_id,fixed_expense_id,model,content_hash,content_text,embedding) values('fixed_expense',$1,$1,'baai/bge-m3',$2,$3,$4::vector)",
    [fixedRow.id, hashIndexText("Alquiler departamento"), "Alquiler departamento", formatPgVector(allEmb.vectors[fixtures.length + 1])],
  );

  const keyById = Object.fromEntries(Object.entries(idByKey).map(([k, v]) => [v, k]));
  keyById[goalRow.id] = "goal_bariloche";
  keyById[fixedRow.id] = "fixed_alquiler";

  // Set 1: 20 calibration queries (used to tune threshold)
  const calibrationQueries = [
    { q: "plataformas de streaming", type: "transaction", expected: ["netflix", "spotify", "disney"] },
    { q: "salidas con amigos", type: "transaction", expected: ["birras", "asado", "bar"] },
    { q: "nafta o combustible", type: "transaction", expected: ["ypf", "shell"] },
    { q: "mantenimiento del auto", type: "transaction", expected: ["taller"] },
    { q: "medicamentos y farmacia", type: "transaction", expected: ["farmacity"] },
    { q: "gastos de mascotas", type: "transaction", expected: ["vet", "alimento_perro"] },
    { q: "delivery de comida", type: "transaction", expected: ["rappi", "pedidosya"] },
    { q: "compras del supermercado", type: "transaction", expected: ["coto", "verduleria"] },
    { q: "gimnasio entrenamiento", type: "transaction", expected: ["megatlon"] },
    { q: "regalos cumpleaños", type: "transaction", expected: ["regalo_mama"] },
    { q: "servicio eléctrico luz", type: "transaction", expected: ["luz"] },
    { q: "wifi e internet", type: "transaction", expected: ["internet"] },
    { q: "netflis", type: "transaction", expected: ["netflix"] },
    { q: "farmasia", type: "transaction", expected: ["farmacity"] },
    { q: "odontologo dentista", type: "transaction", expected: ["dentista"] },
    { q: "uber taxi", type: "transaction", expected: ["uber"] },
    { q: "lo del viaje", type: "goal", expected: ["goal_bariloche"] },
    { q: "compra de criptomonedas bitcoin", type: "transaction", expected: [] },
    { q: "clases particulares de piano", type: "transaction", expected: [] },
    { q: "pasajes aéreos a Japón", type: "transaction", expected: [] },
  ];

  // Set 2: 20 NEW held-out queries (NOT used to tune threshold)
  const heldOutQueries = [
    { q: "spotifi", type: "transaction", expected: ["spotify"] },
    { q: "supermerkado", type: "transaction", expected: ["coto", "verduleria"] },
    { q: "fibertl", type: "transaction", expected: ["internet"] },
    { q: "edenor", type: "transaction", expected: ["luz"] },
    { q: "hamburguesas y empanadas", type: "transaction", expected: ["rappi", "pedidosya"] },
    { q: "cervezas y tragos", type: "transaction", expected: ["birras", "bar"] },
    { q: "perro veterinaria", type: "transaction", expected: ["vet", "alimento_perro"] },
    { q: "aceite del auto", type: "transaction", expected: ["taller"] },
    { q: "estación de servicio", type: "transaction", expected: ["ypf", "shell"] },
    { q: "ibuprofeno", type: "transaction", expected: ["farmacity"] },
    { q: "limpieza dental", type: "transaction", expected: ["dentista"] },
    { q: "frutas verduras", type: "transaction", expected: ["verduleria"] },
    { q: "cuota del gym", type: "transaction", expected: ["megatlon"] },
    { q: "obsequio para mamá", type: "transaction", expected: ["regalo_mama"] },
    { q: "vacaciones bariloche", type: "goal", expected: ["goal_bariloche"] },
    { q: "alquyler depto", type: "fixed_expense", expected: ["fixed_alquiler"] },
    { q: "acciones de la bolsa", type: "transaction", expected: [] },
    { q: "clases de inglés", type: "transaction", expected: [] },
    { q: "crucero por el Caribe", type: "transaction", expected: [] },
    { q: "reparación de bicicleta", type: "transaction", expected: [] },
  ];

  const allQueries = [...calibrationQueries, ...heldOutQueries];
  const qEmb = await ai.embed(allQueries.map((x) => x.q));
  totalCost += qEmb.usage.costUsd;

  async function evalSet(name, list, offset, threshold) {
    let tp = 0, fp = 0, fn = 0, emptyOk = 0, emptyTotal = 0;
    for (let i = 0; i < list.length; i++) {
      const tc = list[i];
      const rows = await q(
        "select source_id, similarity, lexical_match from public.assistant_search($1, $2::vector, $3, null, null, null, null, $4, 20)",
        [tc.q, formatPgVector(qEmb.vectors[offset + i]), tc.type, threshold],
      );
      const foundKeys = rows.map((r) => keyById[r.source_id]);
      const expSet = new Set(tc.expected);
      if (tc.expected.length === 0) {
        emptyTotal++;
        if (foundKeys.length === 0) emptyOk++;
        fp += foundKeys.length;
      } else {
        for (const k of foundKeys) {
          if (expSet.has(k)) tp++;
          else fp++;
        }
        for (const k of tc.expected) {
          if (!foundKeys.includes(k)) fn++;
        }
      }
      if (tc.type === "transaction" && rows.length > 0) {
        const ids = rows.map((r) => r.source_id);
        const agg = await one("select value from public.assistant_aggregate('suma','expense',null,null,null,null,null,null,$1,'ninguno')", [ids]);
        const direct = await one("select sum(amount)::numeric(20,2)::text as total from transactions where id = any($1)", [ids]);
        assert.equal(agg.value, direct.total, `SQL sum mismatch for "${tc.q}"`);
      }
    }
    const precision = tp + fp > 0 ? ((tp / (tp + fp)) * 100).toFixed(1) : "100.0";
    const recall = tp + fn > 0 ? ((tp / (tp + fn)) * 100).toFixed(1) : "100.0";
    console.log(`[${name}] threshold=${threshold}: TP=${tp}/${tp + fn}, FP(sobrantes)=${fp}, FN(omitidos)=${fn}, precision=${precision}%, recall=${recall}%, vacias=${emptyOk}/${emptyTotal}`);
  }

  console.log("=== CALIBRATION SET (20 queries) ===");
  for (const t of [0.46, 0.48, 0.50, 0.52]) {
    await evalSet("Calibration-20", calibrationQueries, 0, t);
  }
  console.log("\n=== HELD-OUT SET (20 new queries, not used for tuning) ===");
  for (const t of [0.48, 0.50]) {
    await evalSet("HeldOut-20", heldOutQueries, calibrationQueries.length, t);
  }
  console.log(`\nTotal embedding cost: $${totalCost.toFixed(7)}`);
} finally {
  await db.close();
}
