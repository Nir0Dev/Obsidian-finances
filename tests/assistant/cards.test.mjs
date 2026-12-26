import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { parseAssistantCard } from "../../src/features/assistant/cards.ts";
import { procesarMensaje } from "../../src/features/assistant/engine.ts";
import { executeAssistantTool } from "../../src/features/assistant/tools.ts";
import { createMigratedTestDb } from "../helpers/pglite-db.mjs";

const USER_ID = "user_cards_test";
const NOW = new Date("2026-12-26T15:00:00-03:00");
const DECIMAL_RE = /^-?\d+\.\d{2}$/;

function makePgliteSupabaseClient(db, userId) {
  async function asUser() {
    await db.exec("reset role; set role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: userId, role: "authenticated" }),
    ]);
  }

  const DATE_ONLY_COLS = new Set(["start_month", "due_date", "target_date", "tracking_from", "closing_date", "cycle_start", "snapshot_close"]);
  function normalizeRows(rows) {
    return rows.map((row) => {
      const out = { ...row };
      for (const [k, v] of Object.entries(out)) {
        if (v instanceof Date) {
          out[k] = DATE_ONLY_COLS.has(k) ? v.toISOString().slice(0, 10) : v.toISOString();
        }
      }
      return out;
    });
  }

  function parseSelect(cols) {
    return cols && cols.trim() ? cols : "*";
  }

  function from(table) {
    let action = "select";
    let selectCols = "*";
    let payload = null;
    const wheres = [];
    const orders = [];
    let limitN = null;
    let offsetN = null;

    const buildWhere = (params) => {
      if (wheres.length === 0) return "";
      const clauses = wheres.map((w) => {
        if (w.op === "eq") {
          params.push(w.val);
          return `${w.col} = $${params.length}`;
        }
        if (w.op === "in") {
          if (!w.val.length) return "false";
          const placeholders = w.val.map((v) => {
            params.push(v);
            return `$${params.length}`;
          });
          return `${w.col} in (${placeholders.join(", ")})`;
        }
        if (w.op === "is") {
          return w.val === null ? `${w.col} is null` : `${w.col} is ${w.val}`;
        }
        if (w.op === "not") {
          if (w.subOp === "is" && w.val === null) return `${w.col} is not null`;
          if (w.subOp === "eq") { params.push(w.val); return `${w.col} <> $${params.length}`; }
          return "true";
        }
        if (w.op === "gte") {
          params.push(w.val);
          return `${w.col} >= $${params.length}`;
        }
        if (w.op === "lt") {
          params.push(w.val);
          return `${w.col} < $${params.length}`;
        }
        if (w.op === "lte") {
          params.push(w.val);
          return `${w.col} <= $${params.length}`;
        }
        if (w.op === "or") {
          const parts = w.val.split(",").map((expr) => {
            const m = /^(\w+)\.eq\.(.+)$/.exec(expr.trim());
            if (!m) return "false";
            params.push(m[2]);
            return `${m[1]} = $${params.length}`;
          });
          return `(${parts.join(" or ")})`;
        }
        return "true";
      });
      return ` where ${clauses.join(" and ")}`;
    };

    const run = async () => {
      await asUser();
      const params = [];
      try {
        if (action === "insert") {
          const entries = Object.entries(payload).filter(([, v]) => v !== undefined);
          const cols = entries.map(([k]) => k).join(", ");
          const vals = entries.map(([, v]) => {
            params.push(v);
            return `$${params.length}`;
          }).join(", ");
          const sql = `insert into ${table} (${cols}) values (${vals}) returning ${parseSelect(selectCols)}`;
          const res = await db.query(sql, params);
          return { data: normalizeRows(res.rows), error: null };
        }
        if (action === "update") {
          const entries = Object.entries(payload).filter(([, v]) => v !== undefined);
          const sets = entries.map(([k, v]) => {
            params.push(v);
            return `${k} = $${params.length}`;
          }).join(", ");
          const whereSql = buildWhere(params);
          const sql = `update ${table} set ${sets}${whereSql} returning ${parseSelect(selectCols)}`;
          const res = await db.query(sql, params);
          return { data: res.rows, error: null };
        }
        if (action === "delete") {
          const whereSql = buildWhere(params);
          const sql = `delete from ${table}${whereSql} returning ${parseSelect(selectCols)}`;
          const res = await db.query(sql, params);
          return { data: res.rows, error: null };
        }

        const whereSql = buildWhere(params);
        const orderSql = orders.length
          ? ` order by ${orders.map((o) => `${o.col} ${o.ascending ? "asc" : "desc"}`).join(", ")}`
          : "";
        const limitSql = limitN !== null ? ` limit ${limitN}` : "";
        const offsetSql = offsetN !== null ? ` offset ${offsetN}` : "";
        const sql = `select ${parseSelect(selectCols)} from ${table}${whereSql}${orderSql}${limitSql}${offsetSql}`;
        const res = await db.query(sql, params);
        return { data: normalizeRows(res.rows), error: null };
      } catch (err) {
        return { data: null, error: { code: err?.code ?? "P0001", message: String(err?.message ?? err) } };
      }
    };

    const b = {
      select(cols = "*") { selectCols = cols; return b; },
      insert(p) { action = "insert"; payload = p; return b; },
      update(p) { action = "update"; payload = p; return b; },
      delete() { action = "delete"; return b; },
      eq(col, val) { wheres.push({ op: "eq", col, val }); return b; },
      in(col, val) { wheres.push({ op: "in", col, val }); return b; },
      is(col, val) { wheres.push({ op: "is", col, val }); return b; },
      not(col, subOp, val) { wheres.push({ op: "not", col, subOp, val }); return b; },
      gte(col, val) { wheres.push({ op: "gte", col, val }); return b; },
      lt(col, val) { wheres.push({ op: "lt", col, val }); return b; },
      lte(col, val) { wheres.push({ op: "lte", col, val }); return b; },
      or(val) { wheres.push({ op: "or", val }); return b; },
      order(col, opts = {}) { orders.push({ col, ascending: opts.ascending !== false }); return b; },
      range(fromIdx, toIdx) { offsetN = fromIdx; limitN = toIdx - fromIdx + 1; return b; },
      limit(n) { limitN = n; return b; },
      async maybeSingle() {
        const res = await run();
        if (res.error) return res;
        return { data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data, error: null };
      },
      async single() {
        const res = await run();
        if (res.error) return res;
        const row = Array.isArray(res.data) ? res.data[0] : res.data;
        if (!row) return { data: null, error: { code: "PGRST116", message: "No rows" } };
        return { data: row, error: null };
      },
      then(resolve, reject) {
        return run().then(resolve, reject);
      },
    };
    return b;
  }

  async function rpc(name, args = {}) {
    await asUser();
    try {
      if (name === "assistant_balances") {
        const res = await db.query(
          "select account_id, name, kind, currency_code, opening_balance::text, balance::text from public.assistant_balances()",
        );
        return { data: res.rows, error: null };
      }
      if (name === "assistant_aggregate") {
        const res = await db.query(
          "select currency_code, group_key, group_label, movement_count, value::text from public.assistant_aggregate($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
          [
            args.p_measure ?? "suma",
            args.p_kind ?? "expense",
            args.p_from ?? null,
            args.p_to ?? null,
            args.p_category_ids ?? null,
            args.p_account_ids ?? null,
            args.p_currency ?? null,
            args.p_note_query ?? null,
            args.p_transaction_ids ?? null,
            args.p_group_by ?? "ninguno",
          ],
        );
        return { data: res.rows, error: null };
      }
      return { data: [], error: null };
    } catch (err) {
      return { data: null, error: { code: err?.code ?? "P0001", message: String(err?.message ?? err) } };
    }
  }

  return { from, rpc };
}

test("parseAssistantCard: acepta los 7 tipos válidos con importes decimales", () => {
  const validCards = [
    {
      type: "movement",
      transactionId: randomUUID(),
      kind: "expense",
      amount: "4500.50",
      currency: "ARS",
      accountId: randomUUID(),
      accountName: "Mercado Pago",
      categoryId: randomUUID(),
      categoryName: "Comida",
      dateISO: "2026-12-26",
      note: "Almuerzo",
    },
    {
      type: "balances",
      rows: [
        { accountId: randomUUID(), name: "Mercado Pago", currency: "ARS", balance: "12345.67" },
        { accountId: randomUUID(), name: "Caja USD", currency: "USD", balance: "254.75" },
      ],
    },
    {
      type: "aggregate",
      measure: "suma",
      kind: "expense",
      groupBy: "categoria",
      rows: [
        { label: "Comida", currency: "ARS", value: "9876.54", count: 3 },
        { label: "Comida", currency: "USD", value: "45.75", count: 1 },
      ],
    },
    {
      type: "movements",
      rows: [
        {
          transactionId: randomUUID(),
          kind: "income",
          amount: "120000.00",
          currency: "ARS",
          categoryName: "Sueldo",
          accountName: "Galicia",
          dateISO: "2026-12-01",
          note: null,
        },
      ],
    },
    {
      type: "credit_cards",
      rows: [
        {
          name: "Visa Río",
          currency: "ARS",
          used: "18200.50",
          limit: "82000.00",
          available: "63799.50",
          closingDateISO: "2026-12-28",
          dueDateISO: "2027-01-05",
        },
      ],
    },
    {
      type: "fixed_expenses",
      rows: [
        { name: "Internet", currency: "ARS", amount: "34500.00", dueDateISO: "2026-12-29", overdue: false },
      ],
    },
    {
      type: "goals",
      rows: [
        { name: "Viaje", currency: "USD", saved: "600.50", target: "1500.00", percent: 40 },
      ],
    },
  ];

  for (const card of validCards) {
    const parsed = parseAssistantCard(card);
    assert.deepEqual(parsed, card, `debe aceptar tarjeta válida de tipo ${card.type}`);
  }
});

test("parseAssistantCard: entradas inválidas, tipos desconocidos o importes no decimales devuelven null y nunca lanzan", () => {
  const txId = randomUUID();
  const accId = randomUUID();
  const catId = randomUUID();

  const invalidInputs = [
    null,
    undefined,
    42,
    "movement",
    true,
    [],
    {},
    { type: "unknown", rows: [] },
    // Numeric amount instead of decimal string
    { type: "movement", transactionId: txId, kind: "expense", amount: 5000, currency: "ARS", accountId: accId, accountName: "MP", categoryId: catId, categoryName: "Comida", dateISO: "2026-12-26", note: null },
    { type: "balances", rows: [{ accountId: accId, name: "MP", currency: "ARS", balance: 100.5 }] },
    { type: "aggregate", measure: "suma", kind: "expense", groupBy: "ninguno", rows: [{ label: null, currency: "ARS", value: 1200, count: 1 }] },
    { type: "movements", rows: [{ transactionId: txId, kind: "expense", amount: 50, currency: "ARS", categoryName: null, accountName: null, dateISO: "2026-12-26", note: null }] },
    { type: "credit_cards", rows: [{ name: "Visa", currency: "ARS", used: 500, limit: "1000.00", available: "500.00", closingDateISO: null, dueDateISO: null }] },
    { type: "fixed_expenses", rows: [{ name: "Luz", currency: "ARS", amount: 15000, dueDateISO: "2026-12-28", overdue: false }] },
    { type: "goals", rows: [{ name: "Auto", currency: "USD", saved: 100, target: "1000.00", percent: 10 }] },
    // Malformed amount strings
    { type: "movement", transactionId: txId, kind: "expense", amount: "5000", currency: "ARS", accountId: accId, accountName: "MP", categoryId: catId, categoryName: "Comida", dateISO: "2026-12-26", note: null },
    { type: "movement", transactionId: txId, kind: "expense", amount: "5.000,50", currency: "ARS", accountId: accId, accountName: "MP", categoryId: catId, categoryName: "Comida", dateISO: "2026-12-26", note: null },
    { type: "movement", transactionId: txId, kind: "expense", amount: "$ 500,00", currency: "ARS", accountId: accId, accountName: "MP", categoryId: catId, categoryName: "Comida", dateISO: "2026-12-26", note: null },
    { type: "movement", transactionId: txId, kind: "expense", amount: "500.5", currency: "ARS", accountId: accId, accountName: "MP", categoryId: catId, categoryName: "Comida", dateISO: "2026-12-26", note: null },
    { type: "movement", transactionId: txId, kind: "expense", amount: "500.500", currency: "ARS", accountId: accId, accountName: "MP", categoryId: catId, categoryName: "Comida", dateISO: "2026-12-26", note: null },
    { type: "movement", transactionId: txId, kind: "expense", amount: "NaN", currency: "ARS", accountId: accId, accountName: "MP", categoryId: catId, categoryName: "Comida", dateISO: "2026-12-26", note: null },
    { type: "movement", transactionId: txId, kind: "expense", amount: "", currency: "ARS", accountId: accId, accountName: "MP", categoryId: catId, categoryName: "Comida", dateISO: "2026-12-26", note: null },
    // Invalid currency
    { type: "movement", transactionId: txId, kind: "expense", amount: "500.00", currency: "EUR", accountId: accId, accountName: "MP", categoryId: catId, categoryName: "Comida", dateISO: "2026-12-26", note: null },
    { type: "balances", rows: [{ accountId: accId, name: "MP", currency: "BRL", balance: "100.00" }] },
    // Invalid shape / field types
    { type: "movement", transactionId: txId, kind: "transfer", amount: "500.00", currency: "ARS", accountId: accId, accountName: "MP", categoryId: catId, categoryName: "Comida", dateISO: "2026-12-26", note: null },
    { type: "balances", rows: "not-an-array" },
    { type: "balances", rows: [null] },
    { type: "aggregate", measure: "suma", kind: "expense", groupBy: "ninguno", rows: [{ label: null, currency: "ARS", value: "100.00", count: "2" }] },
    { type: "fixed_expenses", rows: [{ name: "Luz", currency: "ARS", amount: "100.00", dueDateISO: "2026-12-28", overdue: "no" }] },
    { type: "goals", rows: [{ name: "Meta", currency: "USD", saved: "100.00", target: "200.00", percent: "50" }] },
    { type: "credit_cards", rows: [{ name: "Visa", currency: "ARS", used: "100.00", limit: "no-decimal", available: "50.00", closingDateISO: null, dueDateISO: null }] },
  ];

  for (const input of invalidInputs) {
    assert.doesNotThrow(() => {
      assert.equal(parseAssistantCard(input), null, `debió devolver null para: ${JSON.stringify(input)}`);
    });
  }
});

test("tarjetas desde PGlite real: importes idénticos al SQL con centavos y ARS/USD separados", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];

  try {
    await db.exec("reset role; set role authenticated");
    await q("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: USER_ID, role: "authenticated" }),
    ]);

    const accArs = (await one(
      "insert into accounts(name,kind,currency_code,opening_balance) values('Mercado Pago','wallet','ARS',10000.25) returning id",
    )).id;
    const accUsd = (await one(
      "insert into accounts(name,kind,currency_code,opening_balance) values('Caja USD','bank','USD',300.50) returning id",
    )).id;
    const catComida = (await one(
      "insert into categories(name,kind) values('Comida','expense') returning id",
    )).id;
    const catSoft = (await one(
      "insert into categories(name,kind) values('Software','expense') returning id",
    )).id;

    await q(
      "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',4500.50,'Almuerzo centro','2026-12-20T13:00:00-03:00')",
      [accArs, catComida],
    );
    await q(
      "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'USD',45.75,'Licencia IDE','2026-12-22T11:00:00-03:00')",
      [accUsd, catSoft],
    );

    const sqlBalances = await q("select account_id, name, currency_code, balance::text from public.assistant_balances()");
    const sqlAggregate = await q(
      "select currency_code, group_label, movement_count, value::text from public.assistant_aggregate('suma','expense','2026-12-01T00:00:00-03:00','2027-01-01T00:00:00-03:00')",
    );

    const client = makePgliteSupabaseClient(db, USER_ID);
    const ctx = { client, userId: USER_ID, requestId: randomUUID(), now: NOW, userTexts: ["¿Cuáles son mis saldos?"] };

    // 1. Balances card matches SQL balances with cents and separates ARS / USD
    const balRes = await executeAssistantTool(ctx, "consultar_saldos", {});
    assert.ok(Array.isArray(balRes.cards) && balRes.cards.length === 1);
    const balCard = parseAssistantCard(balRes.cards[0]);
    assert.ok(balCard && balCard.type === "balances");
    assert.equal(balCard.rows.length, sqlBalances.length);
    for (const sqlRow of sqlBalances) {
      const cardRow = balCard.rows.find((r) => r.accountId === sqlRow.account_id);
      assert.ok(cardRow, `falta cuenta ${sqlRow.name} en BalancesCard`);
      assert.equal(typeof cardRow.balance, "string");
      assert.match(cardRow.balance, DECIMAL_RE);
      assert.equal(cardRow.balance, sqlRow.balance);
      assert.equal(cardRow.currency, sqlRow.currency_code);
    }
    assert.ok(balCard.rows.some((r) => r.currency === "ARS" && r.balance === "5499.75"));
    assert.ok(balCard.rows.some((r) => r.currency === "USD" && r.balance === "254.75"));

    // 2. Aggregate card matches SQL aggregate with cents and separates ARS / USD
    const aggRes = await executeAssistantTool(
      { ...ctx, requestId: randomUUID(), userTexts: ["¿Cuánto gasté en diciembre?"] },
      "calcular",
      { medida: "suma", tipo: "expense", mes: "2026-12" },
    );
    assert.ok(Array.isArray(aggRes.cards) && aggRes.cards.length === 1);
    const aggCard = parseAssistantCard(aggRes.cards[0]);
    assert.ok(aggCard && aggCard.type === "aggregate");
    assert.equal(aggCard.rows.length, 2, "ARS y USD deben ir en filas separadas");
    for (const sqlRow of sqlAggregate) {
      const cardRow = aggCard.rows.find((r) => r.currency === sqlRow.currency_code);
      assert.ok(cardRow, `falta moneda ${sqlRow.currency_code} en AggregateCard`);
      assert.equal(typeof cardRow.value, "string");
      assert.match(cardRow.value, DECIMAL_RE);
      assert.equal(cardRow.value, sqlRow.value);
      assert.equal(cardRow.count, Number(sqlRow.movement_count));
    }

    // 3. Movements card preserves exact decimal amounts and currencies
    const movRes = await executeAssistantTool(
      { ...ctx, requestId: randomUUID(), userTexts: ["Mostrame mis movimientos de diciembre"] },
      "buscar_movimientos",
      { mes: "2026-12" },
    );
    assert.ok(Array.isArray(movRes.cards) && movRes.cards.length === 1);
    const movCard = parseAssistantCard(movRes.cards[0]);
    assert.ok(movCard && movCard.type === "movements");
    assert.equal(movCard.rows.length, 2);
    assert.ok(movCard.rows.some((r) => r.currency === "ARS" && r.amount === "4500.50"));
    assert.ok(movCard.rows.some((r) => r.currency === "USD" && r.amount === "45.75"));

    // 4. Empty result => cards field is absent
    const emptyRes = await executeAssistantTool(
      { ...ctx, requestId: randomUUID(), userTexts: ["¿Cuánto gasté en enero 2025?"] },
      "buscar_movimientos",
      { mes: "2025-01" },
    );
    assert.equal("cards" in emptyRes && emptyRes.cards !== undefined, false, "sin tarjetas el campo cards debe estar ausente");
  } finally {
    await db.close();
  }
});

test("tarjetas credit_cards, fixed_expenses, goals y movement desde PGlite real con centavos y ARS/USD separados", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];

  try {
    await db.exec("reset role; set role authenticated");
    await q("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: USER_ID, role: "authenticated" }),
    ]);

    const accWallet = (await one(
      "insert into accounts(name,kind,currency_code,opening_balance) values('Mercado Pago','wallet','ARS',50000.00) returning id",
    )).id;
    const accVisa = (await one(
      "insert into accounts(name,kind,currency_code,opening_balance) values('Visa Río','credit','ARS',0.00) returning id",
    )).id;
    const catComida = (await one(
      "insert into categories(name,kind) values('Comida','expense') returning id",
    )).id;
    const catServ = (await one(
      "insert into categories(name,kind) values('Servicios','expense') returning id",
    )).id;

    await db.exec("reset role");
    await q(
      "insert into credit_card_configs(account_id,user_id,currency_code,bank,network,last_four,credit_limit,closing_day,due_day,tracking_from) values($1,$2,'ARS','Río','visa','4321',82000.50,28,5,'2026-01-01')",
      [accVisa, USER_ID],
    );
    await db.exec("set role authenticated");
    await q("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: USER_ID, role: "authenticated" }),
    ]);
    await q(
      "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',18200.25,'Compra tarjeta','2026-12-15T12:00:00-03:00')",
      [accVisa, catComida],
    );

    await q(
      "insert into fixed_expenses(name,amount,currency_code,due_day,start_month,account_id,category_id) values('Internet',34500.50,'ARS',29,'2026-12-01',$1,$2)",
      [accWallet, catServ],
    );
    await q(
      "insert into fixed_expenses(name,amount,currency_code,due_day,start_month,account_id,category_id) values('Nube Pro',19.99,'USD',10,'2026-12-01',null,$1)",
      [catServ],
    );

    await q(
      "insert into savings_goals(name,currency_code,amount,saved) values('Fondo emergencia','ARS',100000.00,25000.50)",
    );
    await q(
      "insert into savings_goals(name,currency_code,amount,saved) values('Viaje','USD',1500.00,600.25)",
    );

    const client = makePgliteSupabaseClient(db, USER_ID);
    const baseCtx = { client, userId: USER_ID, now: NOW };

    // 1. CreditCardsCard
    const ccRes = await executeAssistantTool(
      { ...baseCtx, requestId: randomUUID(), userTexts: ["¿Cuánto debo en mis tarjetas?"] },
      "consultar_tarjetas",
      {},
    );
    assert.ok(Array.isArray(ccRes.cards) && ccRes.cards.length === 1);
    const ccCard = parseAssistantCard(ccRes.cards[0]);
    assert.ok(ccCard && ccCard.type === "credit_cards");
    assert.equal(ccCard.rows.length, 1);
    assert.equal(ccCard.rows[0].name, "Visa Río");
    assert.equal(ccCard.rows[0].currency, "ARS");
    assert.equal(ccCard.rows[0].used, "18200.25");
    assert.equal(ccCard.rows[0].limit, "82000.50");
    assert.equal(ccCard.rows[0].available, "63800.25");

    // 2. FixedExpensesCard (ARS + USD separated, overdue flag accurate)
    const fxRes = await executeAssistantTool(
      { ...baseCtx, requestId: randomUUID(), userTexts: ["¿Qué vencimientos tengo este mes?"] },
      "consultar_vencimientos",
      {},
    );
    assert.ok(Array.isArray(fxRes.cards) && fxRes.cards.length === 1);
    const fxCard = parseAssistantCard(fxRes.cards[0]);
    assert.ok(fxCard && fxCard.type === "fixed_expenses");
    assert.equal(fxCard.rows.length, 2);
    const fxArs = fxCard.rows.find((r) => r.currency === "ARS");
    const fxUsd = fxCard.rows.find((r) => r.currency === "USD");
    assert.ok(fxArs && fxArs.amount === "34500.50" && fxArs.overdue === false);
    assert.ok(fxUsd && fxUsd.amount === "19.99" && fxUsd.overdue === true);

    // 3. GoalsCard (ARS + USD separated, exact cents)
    const goalRes = await executeAssistantTool(
      { ...baseCtx, requestId: randomUUID(), userTexts: ["¿Cómo van mis objetivos?"] },
      "consultar_objetivos",
      {},
    );
    assert.ok(Array.isArray(goalRes.cards) && goalRes.cards.length === 1);
    const goalCard = parseAssistantCard(goalRes.cards[0]);
    assert.ok(goalCard && goalCard.type === "goals");
    assert.equal(goalCard.rows.length, 2);
    const gArs = goalCard.rows.find((r) => r.currency === "ARS");
    const gUsd = goalCard.rows.find((r) => r.currency === "USD");
    assert.ok(gArs && gArs.saved === "25000.50" && gArs.target === "100000.00");
    assert.ok(gUsd && gUsd.saved === "600.25" && gUsd.target === "1500.00");

    // 4. MovementCard from registrar_movimiento matches exact inserted SQL row
    const reqId = randomUUID();
    const regRes = await executeAssistantTool(
      { ...baseCtx, requestId: reqId, userTexts: ["Gasté 1234,56 en Café con Mercado Pago"] },
      "registrar_movimiento",
      { tipo: "expense", importe: "1234.56", cuenta: "Mercado Pago", categoria: "Comida", nota: "Café" },
    );
    assert.ok(Array.isArray(regRes.cards) && regRes.cards.length === 1);
    const movCard = parseAssistantCard(regRes.cards[0]);
    assert.ok(movCard && movCard.type === "movement");
    assert.equal(movCard.amount, "1234.56");
    assert.equal(movCard.currency, "ARS");
    assert.equal(movCard.accountId, accWallet);
    assert.equal(movCard.categoryId, catComida);
    assert.equal(movCard.note, "Café");

    const dbRow = await one("select id, amount::text, currency_code, account_id, category_id, note from transactions where id = $1", [movCard.transactionId]);
    assert.ok(dbRow);
    assert.equal(dbRow.amount, movCard.amount);
    assert.equal(dbRow.currency_code, movCard.currency);
  } finally {
    await db.close();
  }
});

test("engine: varias consultas devuelven varias tarjetas en orden, reply conserva texto completo y ninguna tarjeta llega al modelo", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];

  try {
    await db.exec("reset role; set role authenticated");
    await q("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: USER_ID, role: "authenticated" }),
    ]);

    const accArs = (await one(
      "insert into accounts(name,kind,currency_code,opening_balance) values('Mercado Pago','wallet','ARS',50000.00) returning id",
    )).id;
    const accUsd = (await one(
      "insert into accounts(name,kind,currency_code,opening_balance) values('Caja USD','bank','USD',400.00) returning id",
    )).id;
    const catComida = (await one(
      "insert into categories(name,kind) values('Comida','expense') returning id",
    )).id;

    await q(
      "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',1234.56,'Cena','2026-12-20T20:00:00-03:00')",
      [accArs, catComida],
    );
    await q(
      "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'USD',12.34,'App','2026-12-21T10:00:00-03:00')",
      [accUsd, catComida],
    );

    const client = makePgliteSupabaseClient(db, USER_ID);
    const chatCalls = [];
    const usage = { promptTokens: 50, completionTokens: 20, totalTokens: 70, costUsd: 0.00001 };

    const aiClient = {
      primaryModel: "deepseek/deepseek-v4.1-flash-1214",
      fallbackModel: null,
      async chat(params) {
        chatCalls.push(params);
        if (chatCalls.length === 1) {
          return {
            model: "deepseek/deepseek-v4.1-flash-1214",
            provider: "Parasail",
            content: null,
            toolCalls: [
              { id: "c1", type: "function", function: { name: "consultar_saldos", arguments: "{}" } },
              { id: "c2", type: "function", function: { name: "calcular", arguments: JSON.stringify({ medida: "suma", tipo: "expense", mes: "2026-12" }) } },
            ],
            usage,
            usedFallback: false,
            latencyMs: 10,
          };
        }
        return {
          model: "deepseek/deepseek-v4.1-flash-1214",
          provider: "Parasail",
          content: "Tenés ARS 48.765,44 en Mercado Pago y US$ 387,66 en Caja USD; en diciembre gastaste ARS 1.234,56 y US$ 12,34.",
          toolCalls: [],
          finishReason: "stop",
          usage,
          usedFallback: false,
          latencyMs: 10,
        };
      },
      async embed() {
        throw new Error("no embed");
      },
    };

    const res = await procesarMensaje(
      { client, userId: USER_ID, requestId: randomUUID(), now: NOW, aiClient },
      "Decime mis saldos y cuánto gasté este mes",
    );

    // 1. Multiple cards returned in exact tool order
    assert.ok(Array.isArray(res.cards), "AssistantResponse debe incluir cards");
    assert.equal(res.cards.length, 2);
    assert.equal(res.cards[0].type, "balances");
    assert.equal(res.cards[1].type, "aggregate");
    assert.ok(parseAssistantCard(res.cards[0]));
    assert.ok(parseAssistantCard(res.cards[1]));

    // 2. Reply preserves full human-readable text
    assert.ok(res.reply.length > 20);
    assert.match(res.reply, /48\.765,44/);
    assert.match(res.reply, /387,66/);

    // 3. No card object or serialized card payload ever reaches the model messages
    assert.equal(chatCalls.length, 2);
    for (const call of chatCalls) {
      for (const msg of call.messages) {
        assert.equal("cards" in msg, false, "ningún mensaje al modelo puede llevar campo cards");
        assert.equal("card" in msg, false, "ningún mensaje al modelo puede llevar campo card");
      }
      const serialized = JSON.stringify(call.messages);
      assert.doesNotMatch(serialized, /"type"\s*:\s*"balances"/);
      assert.doesNotMatch(serialized, /"type"\s*:\s*"aggregate"/);
      assert.doesNotMatch(serialized, /"type"\s*:\s*"movement"/);
      assert.doesNotMatch(serialized, /"type"\s*:\s*"movements"/);
      assert.doesNotMatch(serialized, /"accountId"\s*:/);
    }
  } finally {
    await db.close();
  }
});
