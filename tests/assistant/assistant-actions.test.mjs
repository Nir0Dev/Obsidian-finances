import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  AUDIO_RESERVE_USD,
  lockId,
  runCorrectMovement,
  runTranscribeAudio,
  runUndoMovement,
} from "../../src/features/assistant/action-core.ts";
import { CURRENT_CONSENT_VERSION } from "../../src/features/assistant/consent.ts";
import { createMigratedTestDb } from "../helpers/pglite-db.mjs";

const USER_A = "user_actions_a";
const USER_B = "user_actions_b";
const NOW = new Date("2026-12-26T15:00:00-03:00");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WEBM_BYTES = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01]);

function validParticipant() {
  return {
    consented_at: "2026-12-26T10:00:00.000Z",
    consent_version: CURRENT_CONSENT_VERSION,
    monthly_budget_usd: "1.000000",
  };
}

function makeDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeUntouchedSupabaseTracker() {
  const calls = [];
  const client = {
    from(table) {
      calls.push({ kind: "from", table });
      throw new Error(`No debió consultar tabla ${table}`);
    },
    rpc(name, args) {
      calls.push({ kind: "rpc", name, args });
      throw new Error(`No debió invocar RPC ${name}`);
    },
  };
  return { client, calls };
}

function makePgliteClients(db, userId) {
  async function setRole(role) {
    if (role === "service_role") {
      await db.exec("reset role; set role service_role");
    } else {
      await db.exec("reset role; set role authenticated");
      await db.query("select set_config('request.jwt.claims', $1, false)", [
        JSON.stringify({ sub: userId, role: "authenticated" }),
      ]);
    }
  }

  function makeClient(role) {
    function from(table) {
      let action = "select";
      let selectCols = "*";
      let payload = null;
      const wheres = [];
      const orders = [];
      let limitN = null;
      let offsetN = null;

      // Return updated_at as exact ISO/text string so microsecond precision is preserved like PostgREST
      const normalizeSelect = (cols) => {
        if (table === "assistant_requests" && cols.trim() === "updated_at") {
          return "to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as updated_at";
        }
        return cols;
      };

      const buildWhere = (params) => {
        if (!wheres.length) return "";
        const clauses = wheres.map((w) => {
          if (w.op === "eq") { params.push(w.val); return `${w.col} = $${params.length}`; }
          if (w.op === "in") {
            if (!w.val.length) return "false";
            const ph = w.val.map((v) => { params.push(v); return `$${params.length}`; });
            return `${w.col} in (${ph.join(", ")})`;
          }
          if (w.op === "is") return w.val === null ? `${w.col} is null` : `${w.col} is ${w.val}`;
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
        await setRole(role);
        const params = [];
        try {
          if (action === "insert") {
            const entries = Object.entries(payload).filter(([, v]) => v !== undefined);
            const cols = entries.map(([k]) => k).join(", ");
            const vals = entries.map(([, v]) => { params.push(v); return `$${params.length}`; }).join(", ");
            const res = await db.query(`insert into ${table} (${cols}) values (${vals}) returning ${normalizeSelect(selectCols)}`, params);
            return { data: res.rows, error: null };
          }
          if (action === "update") {
            const entries = Object.entries(payload).filter(([, v]) => v !== undefined);
            const sets = entries.map(([k, v]) => { params.push(v); return `${k} = $${params.length}`; }).join(", ");
            const whereSql = buildWhere(params);
            const res = await db.query(`update ${table} set ${sets}${whereSql} returning ${normalizeSelect(selectCols)}`, params);
            return { data: res.rows, error: null };
          }
          if (action === "delete") {
            const whereSql = buildWhere(params);
            const res = await db.query(`delete from ${table}${whereSql} returning ${normalizeSelect(selectCols)}`, params);
            return { data: res.rows, error: null };
          }
          const whereSql = buildWhere(params);
          const orderSql = orders.length ? ` order by ${orders.map((o) => `${o.col} ${o.ascending ? "asc" : "desc"}`).join(", ")}` : "";
          const limitSql = limitN !== null ? ` limit ${limitN}` : "";
          const offsetSql = offsetN !== null ? ` offset ${offsetN}` : "";
          const res = await db.query(`select ${normalizeSelect(selectCols)} from ${table}${whereSql}${orderSql}${limitSql}${offsetSql}`, params);
          return { data: res.rows, error: null };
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
        then(resolve, reject) { return run().then(resolve, reject); },
      };
      return b;
    }

    async function rpc(name, args = {}) {
      await setRole(role);
      try {
        if (name === "assistant_claim_request") {
          const res = await db.query(
            "select claimed, status from public.assistant_claim_request($1, $2, $3)",
            [args.p_user_id, args.p_request_id, args.p_stale_seconds ?? 120],
          );
          return { data: res.rows, error: null };
        }
        if (name === "assistant_reserve_budget") {
          const res = await db.query(
            "select public.assistant_reserve_budget($1, $2, $3, $4, $5, $6) as ok",
            [
              args.p_user_id,
              args.p_month,
              args.p_reserve_usd,
              args.p_limit_usd ?? 1.0,
              args.p_reservation_id ?? null,
              args.p_stale_seconds ?? 300,
            ],
          );
          return { data: res.rows[0]?.ok ?? false, error: null };
        }
        if (name === "assistant_settle_budget") {
          await db.query(
            "select public.assistant_settle_budget($1, $2, $3, $4, $5, $6, $7, $8)",
            [
              args.p_user_id,
              args.p_month,
              args.p_reserved_usd,
              args.p_actual_cost_usd,
              args.p_prompt_tokens ?? 0,
              args.p_completion_tokens ?? 0,
              args.p_total_tokens ?? 0,
              args.p_reservation_id ?? null,
            ],
          );
          return { data: null, error: null };
        }
        return { data: null, error: { code: "42883", message: `Unknown RPC ${name}` } };
      } catch (err) {
        return { data: null, error: { code: err?.code ?? "P0001", message: String(err?.message ?? err) } };
      }
    }

    return { from, rpc };
  }

  return {
    client: makeClient("authenticated"),
    service: makeClient("service_role"),
  };
}

function makeGatedClient(client, started, gate) {
  let tripped = false;
  return {
    from(table) {
      const inner = client.from(table);
      if (tripped) return inner;
      tripped = true;
      const origMaybeSingle = inner.maybeSingle.bind(inner);
      const origSingle = inner.single.bind(inner);
      const origThen = inner.then.bind(inner);
      inner.maybeSingle = async () => { started.resolve(); await gate.promise; return origMaybeSingle(); };
      inner.single = async () => { started.resolve(); await gate.promise; return origSingle(); };
      inner.then = (res, rej) => {
        started.resolve();
        return gate.promise.then(() => origThen(res, rej));
      };
      return inner;
    },
    rpc: client.rpc,
  };
}

async function seedMovementWorld(db) {
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];
  const login = async (sub) => {
    await db.exec("reset role; set role authenticated");
    await q("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub, role: "authenticated" }),
    ]);
  };

  await login(USER_A);
  const accArs = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Mercado Pago','wallet','ARS',50000.00) returning id")).id;
  const accBank = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Galicia','bank','ARS',40000.00) returning id")).id;
  const catComida = (await one("insert into categories(name,kind) values('Comida','expense') returning id")).id;
  const catSuper = (await one("insert into categories(name,kind) values('Supermercado','expense') returning id")).id;

  const txFreshA = (await one(
    "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',4200.50,'Compra','2026-12-26T12:00:00-03:00') returning id",
    [accArs, catComida],
  )).id;
  const txManualA = (await one(
    "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',1500.00,'Manual','2026-12-26T11:00:00-03:00') returning id",
    [accArs, catComida],
  )).id;
  const txOldA = (await one(
    "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',2200.00,'Viejo','2026-12-24T10:00:00-03:00') returning id",
    [accArs, catComida],
  )).id;

  await login(USER_B);
  const accB = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Cuenta B','wallet','ARS',50000.00) returning id")).id;
  const catB = (await one("insert into categories(name,kind) values('Comida B','expense') returning id")).id;
  const txFreshB = (await one(
    "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',3300.00,'Ajeno','2026-12-26T12:00:00-03:00') returning id",
    [accB, catB],
  )).id;

  await db.exec("reset role; set role service_role");
  await q(
    "insert into assistant_operations(request_id,user_id,transaction_id,operation,created_at) values($1,$2,$3,'create',$4)",
    [randomUUID(), USER_A, txFreshA, new Date(NOW.getTime() - 3600 * 1000).toISOString()],
  );
  await q(
    "insert into assistant_operations(request_id,user_id,transaction_id,operation,created_at) values($1,$2,$3,'create',$4)",
    [randomUUID(), USER_A, txOldA, new Date(NOW.getTime() - 25 * 3600 * 1000).toISOString()],
  );
  await q(
    "insert into assistant_operations(request_id,user_id,transaction_id,operation,created_at) values($1,$2,$3,'create',$4)",
    [randomUUID(), USER_B, txFreshB, new Date(NOW.getTime() - 3600 * 1000).toISOString()],
  );

  return { accArs, accBank, catComida, catSuper, txFreshA, txManualA, txOldA, txFreshB };
}

test("consentimiento v5, AUDIO_RESERVE_USD y lockId determinista y distinto por persona y alcance", () => {
  assert.equal(CURRENT_CONSENT_VERSION, "2026-12-v5");
  assert.equal(AUDIO_RESERVE_USD, 0.005);

  const txId = randomUUID();
  const a1 = lockId(USER_A, "transcribe");
  const a2 = lockId(USER_A, "transcribe");
  const b1 = lockId(USER_B, "transcribe");
  const mA = lockId(USER_A, `movement:${txId}`);
  const mB = lockId(USER_B, `movement:${txId}`);

  assert.match(a1, UUID_RE);
  assert.match(b1, UUID_RE);
  assert.match(mA, UUID_RE);
  assert.equal(a1, a2, "lockId debe ser determinista");
  assert.notEqual(a1, b1, "lockId debe ser distinto por persona");
  assert.notEqual(mA, mB, "lockId de movimiento debe ser distinto por persona");
  assert.notEqual(a1, mA, "lockId debe ser distinto por scope");
});

test("controles de acceso: sin sesión, deshabilitado, no participante o sin consentimiento vigente bloquean transcribir, corregir y deshacer sin tocar DB ni proveedor", async () => {
  const deniedCases = [
    { name: "sin sesión", overrides: { userId: null } },
    { name: "asistente deshabilitado", overrides: { enabled: false } },
    { name: "no participante", overrides: { participant: null } },
    { name: "consentimiento anterior (v4)", overrides: { participant: { ...validParticipant(), consent_version: "2026-12-v4" } } },
    { name: "sin fecha de consentimiento", overrides: { participant: { ...validParticipant(), consented_at: null } } },
  ];

  for (const c of deniedCases) {
    const userTracker = makeUntouchedSupabaseTracker();
    const serviceTracker = makeUntouchedSupabaseTracker();
    let fetchCalls = 0;

    const deps = {
      userId: USER_A,
      now: NOW,
      enabled: true,
      participant: validParticipant(),
      client: userTracker.client,
      service: serviceTracker.client,
      apiKey: "sk-or-test-key",
      fetchImpl: async () => {
        fetchCalls++;
        throw new Error("no debe llamar al proveedor");
      },
      ...c.overrides,
    };

    const resAudio = await runTranscribeAudio(deps, { bytes: WEBM_BYTES, mime: "audio/webm" });
    assert.equal(resAudio.ok, false, `audio debió rechazarse en: ${c.name}`);
    assert.equal(fetchCalls, 0);

    const resFix = await runCorrectMovement(deps, { transactionId: randomUUID(), categoryId: randomUUID() });
    assert.equal(resFix.ok, false, `corrección debió rechazarse en: ${c.name}`);

    const resUndo = await runUndoMovement(deps, randomUUID());
    assert.equal(resUndo.ok, false, `deshacer debió rechazarse en: ${c.name}`);

    assert.equal(userTracker.calls.length, 0);
    assert.equal(serviceTracker.calls.length, 0);
  }
});

test("runTranscribeAudio: valida audio antes de reclamar/reservar; LOCK_STALE_SECONDS=90; falla si no puede leer updated_at", async () => {
  const rpcCalls = [];
  let fetchCalls = 0;
  let deleteCalls = 0;

  const makeService = (handlers, selectUpdatedAtResult = { data: { updated_at: "2026-12-26T18:00:00.123456Z" }, error: null }) => ({
    from(table) {
      if (table === "assistant_requests") {
        let isDelete = false;
        const b = {
          select: () => b,
          delete: () => { isDelete = true; deleteCalls++; return b; },
          eq: () => b,
          maybeSingle: () => Promise.resolve(selectUpdatedAtResult),
          then: (res) => Promise.resolve(isDelete ? { data: [], error: null } : selectUpdatedAtResult).then(res),
        };
        return b;
      }
      throw new Error(`transcribir no debe tocar tabla ${table}`);
    },
    async rpc(name, args) {
      rpcCalls.push({ name, args });
      return handlers[name] ? handlers[name](args) : { data: null, error: null };
    },
  });

  const baseDeps = {
    userId: USER_A,
    now: NOW,
    enabled: true,
    participant: validParticipant(),
    client: makeUntouchedSupabaseTracker().client,
    apiKey: "sk-or-test-key",
    fetchImpl: async () => {
      fetchCalls++;
      throw new Error("no debe llamar al proveedor");
    },
  };

  // 1. Invalid audio fails BEFORE claim/reserve
  const invalidRes = await runTranscribeAudio(
    { ...baseDeps, service: makeService({}) },
    { bytes: new Uint8Array(0), mime: "audio/webm" },
  );
  assert.equal(invalidRes.ok, false);
  assert.equal(rpcCalls.length, 0);
  assert.equal(fetchCalls, 0);

  // 2. Claim error -> no reserve, no provider call, p_stale_seconds === 90
  const claimErrRes = await runTranscribeAudio(
    {
      ...baseDeps,
      service: makeService({
        assistant_claim_request: () => ({ data: null, error: { message: "claim failed" } }),
      }),
    },
    { bytes: WEBM_BYTES, mime: "audio/webm" },
  );
  assert.equal(claimErrRes.ok, false);
  assert.deepEqual(rpcCalls.map((c) => c.name), ["assistant_claim_request"]);
  assert.equal(rpcCalls[0].args.p_stale_seconds, 90, "LOCK_STALE_SECONDS debe ser 90");
  assert.equal(fetchCalls, 0);

  // 3. Cannot read updated_at after claimed: true -> stops, ok: false, no reserve, no provider, no blind delete
  rpcCalls.length = 0;
  deleteCalls = 0;
  const noUpdatedAtRes = await runTranscribeAudio(
    {
      ...baseDeps,
      service: makeService(
        { assistant_claim_request: () => ({ data: [{ claimed: true, status: "processing" }], error: null }) },
        { data: null, error: { message: "read error" } },
      ),
    },
    { bytes: WEBM_BYTES, mime: "audio/webm" },
  );
  assert.equal(noUpdatedAtRes.ok, false, "si no se pudo leer updated_at no debe continuar");
  assert.deepEqual(rpcCalls.map((c) => c.name), ["assistant_claim_request"]);
  assert.equal(fetchCalls, 0);
  assert.equal(deleteCalls, 0, "si no se pudo leer updated_at no debe borrar el bloqueo a ciegas");

  // 4. Same guard on runCorrectMovement and runUndoMovement when updated_at cannot be read
  const noUpdatedAtCorrect = await runCorrectMovement(
    {
      ...baseDeps,
      service: makeService(
        { assistant_claim_request: () => ({ data: [{ claimed: true, status: "processing" }], error: null }) },
        { data: null, error: null },
      ),
    },
    { transactionId: randomUUID(), categoryId: randomUUID() },
  );
  assert.equal(noUpdatedAtCorrect.ok, false);
  assert.equal(deleteCalls, 0);

  const noUpdatedAtUndo = await runUndoMovement(
    {
      ...baseDeps,
      service: makeService(
        { assistant_claim_request: () => ({ data: [{ claimed: true, status: "processing" }], error: null }) },
        { data: null, error: { message: "read error" } },
      ),
    },
    randomUUID(),
  );
  assert.equal(noUpdatedAtUndo.ok, false);
  assert.equal(deleteCalls, 0);

  // 5. Budget exhausted (reserve returns false) -> no provider call, no settle
  rpcCalls.length = 0;
  const noBudgetRes = await runTranscribeAudio(
    {
      ...baseDeps,
      service: makeService({
        assistant_claim_request: () => ({ data: [{ claimed: true, status: "processing" }], error: null }),
        assistant_reserve_budget: () => ({ data: false, error: null }),
      }),
    },
    { bytes: WEBM_BYTES, mime: "audio/webm" },
  );
  assert.equal(noBudgetRes.ok, false);
  assert.deepEqual(rpcCalls.map((c) => c.name), ["assistant_claim_request", "assistant_reserve_budget"]);
  assert.equal(fetchCalls, 0);
});

test("runTranscribeAudio (PGlite): segundos solo duration/usage, ausentes o inválidos, >65s, AbortError y TimeoutError liquidan según contrato; orden liberar→liquidar incluso si liberar falla", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];

  try {
    const { client, service } = makePgliteClients(db, USER_A);
    const deps = (fetchImpl, svc = service) => ({
      userId: USER_A,
      now: NOW,
      enabled: true,
      participant: validParticipant(),
      client,
      service: svc,
      apiKey: "sk-or-test-key",
      fetchImpl,
    });

    const readUsage = async () => {
      await db.exec("reset role; set role service_role");
      return one(
        "select cost_usd::text, reserved_usd::text, requests_count from assistant_usage where user_id = $1 and month = '2026-12'",
        [USER_A],
      );
    };

    // 1. Happy path with seconds ONLY in usage.seconds + verify order: release lock BEFORE settle budget
    const order = [];
    const trackedService = {
      from(table) {
        const inner = service.from(table);
        if (table === "assistant_requests") {
          const origDelete = inner.delete.bind(inner);
          inner.delete = () => {
            order.push("release_lock");
            return origDelete();
          };
        }
        return inner;
      },
      async rpc(name, args) {
        if (name === "assistant_settle_budget") order.push("settle_budget");
        return service.rpc(name, args);
      },
    };

    const okRes = await runTranscribeAudio(
      deps(
        async () =>
          new Response(
            JSON.stringify({ text: "  Gasté cinco mil pesos en café  ", usage: { cost: 0.00012, seconds: 3 } }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        trackedService,
      ),
      { bytes: WEBM_BYTES, mime: "audio/webm" },
    );
    assert.deepEqual(okRes, { ok: true, text: "Gasté cinco mil pesos en café" });
    assert.deepEqual(order, ["release_lock", "settle_budget"], "debe liberar el bloqueo ANTES de liquidar el cupo");
    let usage = await readUsage();
    assert.equal(usage.reserved_usd, "0.000000");
    assert.equal(usage.cost_usd, "0.000120");

    // 2. Seconds ONLY in top-level duration (<=65s) -> accepted, real cost settled
    const durOnlyOk = await runTranscribeAudio(
      deps(async () =>
        new Response(
          JSON.stringify({ text: "Compré leche", duration: 5, usage: { cost: 0.00005 } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
      { bytes: WEBM_BYTES, mime: "audio/webm" },
    );
    assert.deepEqual(durOnlyOk, { ok: true, text: "Compré leche" });
    usage = await readUsage();
    assert.equal(usage.cost_usd, "0.000170");

    // 3. Seconds ONLY in top-level duration >65s (66s) -> text discarded, real cost settled
    const tooLongDurOnly = await runTranscribeAudio(
      deps(async () =>
        new Response(
          JSON.stringify({ text: "Texto largo a descartar", duration: 66, usage: { cost: 0.00025 } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
      { bytes: WEBM_BYTES, mime: "audio/webm" },
    );
    assert.equal(tooLongDurOnly.ok, false);
    usage = await readUsage();
    assert.equal(usage.reserved_usd, "0.000000");
    assert.equal(usage.cost_usd, "0.000420", "duration >65 debe descartar texto y liquidar costo real");

    // 4. Seconds MISSING (200 OK with cost, no seconds/duration) -> text discarded, real cost settled
    const missingSecRes = await runTranscribeAudio(
      deps(async () =>
        new Response(
          JSON.stringify({ text: "Sin segundos", usage: { cost: 0.00008 } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
      { bytes: WEBM_BYTES, mime: "audio/webm" },
    );
    assert.equal(missingSecRes.ok, false, "segundos ausentes deben descartar el texto");
    usage = await readUsage();
    assert.equal(usage.reserved_usd, "0.000000");
    assert.equal(usage.cost_usd, "0.000500", "segundos ausentes deben liquidar el costo real informado");

    // 5. Seconds INVALID and cost MISSING -> text discarded, FULL AUDIO_RESERVE_USD (0.005) settled
    const invalidSecNoCost = await runTranscribeAudio(
      deps(async () =>
        new Response(
          JSON.stringify({ text: "Segundos inválidos", duration: "abc" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
      { bytes: WEBM_BYTES, mime: "audio/webm" },
    );
    assert.equal(invalidSecNoCost.ok, false, "segundos inválidos deben descartar el texto");
    usage = await readUsage();
    assert.equal(usage.reserved_usd, "0.000000");
    assert.equal(usage.cost_usd, "0.005500", "sin costo informado debe liquidar la reserva completa");

    // 6. Valid seconds (4s) + 200 OK WITHOUT usage.cost -> text accepted AND FULL AUDIO_RESERVE_USD settled
    const noCostValidSec = await runTranscribeAudio(
      deps(async () =>
        new Response(
          JSON.stringify({ text: "Pagué luz", duration: 4 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
      { bytes: WEBM_BYTES, mime: "audio/webm" },
    );
    assert.deepEqual(noCostValidSec, { ok: true, text: "Pagué luz" });
    usage = await readUsage();
    assert.equal(usage.reserved_usd, "0.000000");
    assert.equal(usage.cost_usd, "0.010500");

    // 7. AbortError AND TimeoutError BOTH settle FULL AUDIO_RESERVE_USD (0.005 each)
    for (const [errName, expectedCost] of [
      ["AbortError", "0.015500"],
      ["TimeoutError", "0.020500"],
    ]) {
      const tRes = await runTranscribeAudio(
        deps(async () => { throw new DOMException("Timed out", errName); }),
        { bytes: WEBM_BYTES, mime: "audio/webm" },
      );
      assert.equal(tRes.ok, false);
      usage = await readUsage();
      assert.equal(usage.reserved_usd, "0.000000");
      assert.equal(usage.cost_usd, expectedCost, `${errName} debe liquidar AUDIO_RESERVE_USD completo`);
    }

    // 8. Non-timeout HTTP error (502): settles 0 cost
    const httpErrRes = await runTranscribeAudio(
      deps(async () => new Response(JSON.stringify({ error: { message: "bad gateway" } }), { status: 502 })),
      { bytes: WEBM_BYTES, mime: "audio/webm" },
    );
    assert.equal(httpErrRes.ok, false);
    usage = await readUsage();
    assert.equal(usage.reserved_usd, "0.000000");
    assert.equal(usage.cost_usd, "0.020500", "otros errores deben liquidar 0");

    // 9. Even if releasing lock THROWS/fails, settle_budget STILL runs afterwards!
    const releaseFailOrder = [];
    const releaseFailingSvc = {
      from(table) {
        const inner = service.from(table);
        if (table === "assistant_requests") {
          inner.delete = () => {
            releaseFailOrder.push("release_lock_failed");
            const errChain = {
              eq: () => errChain,
              then: (_res, rej) => Promise.reject(new Error("release db error")).then(_res, rej),
            };
            return errChain;
          };
        }
        return inner;
      },
      async rpc(name, args) {
        if (name === "assistant_settle_budget") releaseFailOrder.push("settle_budget");
        return service.rpc(name, args);
      },
    };

    const resReleaseFail = await runTranscribeAudio(
      deps(
        async () =>
          new Response(JSON.stringify({ text: "Compré yerba", duration: 2, usage: { cost: 0.00002 } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        releaseFailingSvc,
      ),
      { bytes: WEBM_BYTES, mime: "audio/webm" },
    );
    assert.deepEqual(resReleaseFail, { ok: true, text: "Compré yerba" });
    assert.deepEqual(releaseFailOrder, ["release_lock_failed", "settle_budget"], "si liberar falla igual debe liquidar el cupo después");
    usage = await readUsage();
    assert.equal(usage.reserved_usd, "0.000000", "la reserva debe quedar liquidada aunque falle liberar el bloqueo");

    // Clean up stuck lock row from the simulated release error before checking tables
    await db.exec("reset role; set role service_role");
    await q("delete from assistant_requests where user_id = $1", [USER_A]);

    // 10. Transcribing NEVER creates assistant_messages or transactions
    await db.exec("reset role");
    assert.equal((await q("select id from assistant_messages where user_id = $1", [USER_A])).length, 0);
    assert.equal((await q("select id from transactions where user_id = $1", [USER_A])).length, 0);
  } finally {
    await db.close();
  }
});

test("bloqueo con dueño en PGlite (transcripción): A vence, B toma el bloqueo y A termina sin borrar el bloqueo de B", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;

  try {
    const clientsA = makePgliteClients(db, USER_A);
    const lockReqId = lockId(USER_A, "transcribe");

    const startedA = makeDeferred();
    const releaseA = makeDeferred();
    const startedB = makeDeferred();
    const releaseB = makeDeferred();

    // 1. A acquires transcribe lock and pauses inside fetchImpl
    const pA = runTranscribeAudio(
      {
        userId: USER_A,
        now: NOW,
        enabled: true,
        participant: validParticipant(),
        client: clientsA.client,
        service: clientsA.service,
        apiKey: "sk-or-test-key",
        fetchImpl: async () => {
          startedA.resolve();
          await releaseA.promise;
          return new Response(
            JSON.stringify({ text: "Audio A", duration: 2, usage: { cost: 0.00002 } }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        },
      },
      { bytes: WEBM_BYTES, mime: "audio/webm" },
    );
    await startedA.promise;

    // 2. Expire A's lock in PGlite (> 90s stale threshold)
    await db.exec("reset role; set role service_role");
    await q(
      "update assistant_requests set updated_at = now() - interval '120 seconds' where user_id = $1 and request_id = $2",
      [USER_A, lockReqId],
    );

    // 3. B reclaims the expired lock via real SQL assistant_claim_request and pauses inside fetchImpl
    const pB = runTranscribeAudio(
      {
        userId: USER_A,
        now: NOW,
        enabled: true,
        participant: validParticipant(),
        client: clientsA.client,
        service: clientsA.service,
        apiKey: "sk-or-test-key",
        fetchImpl: async () => {
          startedB.resolve();
          await releaseB.promise;
          return new Response(
            JSON.stringify({ text: "Audio B", duration: 3, usage: { cost: 0.00003 } }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        },
      },
      { bytes: WEBM_BYTES, mime: "audio/webm" },
    );
    await startedB.promise;

    // 4. A finishes and runs releaseLock -> MUST NOT delete B's active lock!
    releaseA.resolve();
    assert.deepEqual(await pA, { ok: true, text: "Audio A" });

    await db.exec("reset role; set role service_role");
    const rowsAfterA = await q(
      "select request_id from assistant_requests where user_id = $1 and request_id = $2",
      [USER_A, lockReqId],
    );
    assert.equal(rowsAfterA.length, 1, "A al terminar NO debe borrar el bloqueo tomado por B");

    // 5. While B still holds the lock, a third request C MUST be rejected
    let fetchC = 0;
    const resC = await runTranscribeAudio(
      {
        userId: USER_A,
        now: NOW,
        enabled: true,
        participant: validParticipant(),
        client: clientsA.client,
        service: clientsA.service,
        apiKey: "sk-or-test-key",
        fetchImpl: async () => {
          fetchC++;
          return new Response(JSON.stringify({ text: "C", duration: 1, usage: { cost: 0.00001 } }), { status: 200 });
        },
      },
      { bytes: WEBM_BYTES, mime: "audio/webm" },
    );
    assert.equal(resC.ok, false, "C debe rechazarse porque el bloqueo de B sigue activo");
    assert.equal(fetchC, 0);

    // 6. B finishes and releases its own lock
    releaseB.resolve();
    assert.deepEqual(await pB, { ok: true, text: "Audio B" });

    await db.exec("reset role; set role service_role");
    assert.equal(
      (await q("select request_id from assistant_requests where user_id = $1 and request_id = $2", [USER_A, lockReqId])).length,
      0,
    );
  } finally {
    await db.close();
  }
});

test("bloqueo con dueño en PGlite (movimiento): A vence, B toma el bloqueo y A termina sin borrar el bloqueo de B", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;

  try {
    const w = await seedMovementWorld(db);
    const { client, service } = makePgliteClients(db, USER_A);
    const lockReqId = lockId(USER_A, `movement:${w.txFreshA}`);

    const startedA = makeDeferred();
    const releaseA = makeDeferred();
    const startedB = makeDeferred();
    const releaseB = makeDeferred();

    // 1. A (correct) acquires movement lock and pauses before querying DB
    const pA = runCorrectMovement(
      {
        userId: USER_A,
        now: NOW,
        enabled: true,
        participant: validParticipant(),
        client: makeGatedClient(client, startedA, releaseA),
        service,
        apiKey: "",
      },
      { transactionId: w.txFreshA, categoryId: w.catSuper },
    );
    await startedA.promise;

    // 2. Expire A's movement lock in PGlite (> 90s stale threshold)
    await db.exec("reset role; set role service_role");
    await q(
      "update assistant_requests set updated_at = now() - interval '120 seconds' where user_id = $1 and request_id = $2",
      [USER_A, lockReqId],
    );

    // 3. B (undo) reclaims the expired movement lock via real SQL assistant_claim_request and pauses
    const pB = runUndoMovement(
      {
        userId: USER_A,
        now: NOW,
        enabled: true,
        participant: validParticipant(),
        client: makeGatedClient(client, startedB, releaseB),
        service,
        apiKey: "",
      },
      w.txFreshA,
    );
    await startedB.promise;

    // 4. A finishes and runs releaseLock -> MUST NOT delete B's active lock!
    releaseA.resolve();
    await pA;

    await db.exec("reset role; set role service_role");
    const rowsAfterA = await q(
      "select request_id from assistant_requests where user_id = $1 and request_id = $2",
      [USER_A, lockReqId],
    );
    assert.equal(rowsAfterA.length, 1, "A al terminar NO debe borrar el bloqueo de movimiento tomado por B");

    // 5. While B still holds the movement lock, a third call C MUST be rejected
    const resC = await runCorrectMovement(
      { userId: USER_A, now: NOW, enabled: true, participant: validParticipant(), client, service, apiKey: "" },
      { transactionId: w.txFreshA, accountId: w.accBank },
    );
    assert.equal(resC.ok, false, "C debe rechazarse porque el bloqueo de B sigue activo");

    // 6. B finishes and releases its own lock
    releaseB.resolve();
    const resB = await pB;
    assert.equal(resB.ok, true);

    await db.exec("reset role; set role service_role");
    assert.equal(
      (await q("select request_id from assistant_requests where user_id = $1 and request_id = $2", [USER_A, lockReqId])).length,
      0,
    );
  } finally {
    await db.close();
  }
});

test("runTranscribeAudio (PGlite): bloqueo de una transcripción por persona y liberación ante cada falla", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;

  try {
    const clientsA = makePgliteClients(db, USER_A);
    const clientsB = makePgliteClients(db, USER_B);

    const startedA = makeDeferred();
    const releaseA = makeDeferred();
    let fetchCallsA2 = 0;

    const pA1 = runTranscribeAudio(
      {
        userId: USER_A,
        now: NOW,
        enabled: true,
        participant: validParticipant(),
        client: clientsA.client,
        service: clientsA.service,
        apiKey: "sk-or-test-key",
        fetchImpl: async () => {
          startedA.resolve();
          await releaseA.promise;
          return new Response(
            JSON.stringify({ text: "Primero", usage: { cost: 0.00002, seconds: 2 } }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        },
      },
      { bytes: WEBM_BYTES, mime: "audio/webm" },
    );

    await startedA.promise;

    const resA2 = await runTranscribeAudio(
      {
        userId: USER_A,
        now: NOW,
        enabled: true,
        participant: validParticipant(),
        client: clientsA.client,
        service: clientsA.service,
        apiKey: "sk-or-test-key",
        fetchImpl: async () => {
          fetchCallsA2++;
          return new Response(JSON.stringify({ text: "Segundo", duration: 2 }), { status: 200 });
        },
      },
      { bytes: WEBM_BYTES, mime: "audio/webm" },
    );
    assert.equal(resA2.ok, false, "segunda transcripción simultánea de la misma persona debe rechazarse");
    assert.equal(fetchCallsA2, 0);

    const resB = await runTranscribeAudio(
      {
        userId: USER_B,
        now: NOW,
        enabled: true,
        participant: validParticipant(),
        client: clientsB.client,
        service: clientsB.service,
        apiKey: "sk-or-test-key",
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ text: "Audio de B", duration: 2, usage: { cost: 0.00002 } }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      },
      { bytes: WEBM_BYTES, mime: "audio/webm" },
    );
    assert.deepEqual(resB, { ok: true, text: "Audio de B" });

    releaseA.resolve();
    assert.deepEqual(await pA1, { ok: true, text: "Primero" });

    await db.exec("reset role; set role service_role");
    assert.equal((await q("select request_id from assistant_requests where user_id = $1", [USER_A])).length, 0);

    const failScenarios = [
      {
        name: "sin cupo (reserve=false)",
        participant: { ...validParticipant(), monthly_budget_usd: "0.000001" },
        fetchImpl: async () => { throw new Error("no debe llamarse"); },
      },
      {
        name: "error HTTP 500",
        participant: validParticipant(),
        fetchImpl: async () => new Response(JSON.stringify({ error: { message: "err" } }), { status: 500 }),
      },
      {
        name: "timeout",
        participant: validParticipant(),
        fetchImpl: async () => { throw new DOMException("Timed out", "AbortError"); },
      },
      {
        name: "segundos > 65",
        participant: validParticipant(),
        fetchImpl: async () =>
          new Response(JSON.stringify({ text: "Largo", duration: 70, usage: { cost: 0.0001 } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      },
      {
        name: "segundos ausentes",
        participant: validParticipant(),
        fetchImpl: async () =>
          new Response(JSON.stringify({ text: "Sin duracion", usage: { cost: 0.00002 } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      },
      {
        name: "texto vacío",
        participant: validParticipant(),
        fetchImpl: async () =>
          new Response(JSON.stringify({ text: "   ", duration: 1, usage: { cost: 0.00001 } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      },
    ];

    for (const sc of failScenarios) {
      const r = await runTranscribeAudio(
        {
          userId: USER_A,
          now: NOW,
          enabled: true,
          participant: sc.participant,
          client: clientsA.client,
          service: clientsA.service,
          apiKey: "sk-or-test-key",
          fetchImpl: sc.fetchImpl,
        },
        { bytes: WEBM_BYTES, mime: "audio/webm" },
      );
      assert.equal(r.ok, false, `debió fallar en escenario: ${sc.name}`);
      await db.exec("reset role; set role service_role");
      const leftover = await q("select request_id from assistant_requests where user_id = $1", [USER_A]);
      assert.equal(leftover.length, 0, `el bloqueo debe liberarse tras falla: ${sc.name}`);
    }
  } finally {
    await db.close();
  }
});

test("runUndoMovement (PGlite + RLS): caso feliz, ajeno, manual, >24h y falla al guardar mensaje", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;

  try {
    const w = await seedMovementWorld(db);
    const { client, service } = makePgliteClients(db, USER_A);
    const baseDeps = {
      userId: USER_A,
      now: NOW,
      enabled: true,
      participant: validParticipant(),
      client,
      service,
      apiKey: "",
    };

    for (const [label, txId] of [
      ["UUID inválido", "not-a-uuid"],
      ["movimiento ajeno", w.txFreshB],
      ["movimiento manual", w.txManualA],
      ["movimiento >24h", w.txOldA],
    ]) {
      const res = await runUndoMovement(baseDeps, txId);
      assert.equal(res.ok, false, `debió rechazar deshacer: ${label}`);
    }

    await db.exec("reset role");
    assert.equal((await q("select id from transactions where id in ($1,$2,$3)", [w.txFreshB, w.txManualA, w.txOldA])).length, 3);
    assert.equal((await q("select id from assistant_messages where user_id = $1", [USER_A])).length, 0);

    const okRes = await runUndoMovement(baseDeps, w.txFreshA);
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.messageSaved, true);
      assert.ok(okRes.reply.length > 0);
    }

    await db.exec("reset role");
    assert.equal((await q("select id from transactions where id = $1", [w.txFreshA])).length, 0);
    assert.equal((await q("select id from assistant_messages where user_id = $1", [USER_A])).length, 1);
    assert.equal((await q("select request_id from assistant_requests where user_id = $1", [USER_A])).length, 0);

    await db.exec("reset role; set role authenticated");
    await q("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: USER_A, role: "authenticated" })]);
    const txFresh2 = (await q(
      "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',999.00,'Otro','2026-12-26T13:00:00-03:00') returning id",
      [w.accArs, w.catComida],
    ))[0].id;
    await db.exec("reset role; set role service_role");
    await q(
      "insert into assistant_operations(request_id,user_id,transaction_id,operation,created_at) values($1,$2,$3,'create',$4)",
      [randomUUID(), USER_A, txFresh2, new Date(NOW.getTime() - 1800 * 1000).toISOString()],
    );

    const failingService = {
      from(table) {
        if (table === "assistant_messages") {
          return { insert: () => Promise.resolve({ data: null, error: { code: "50000", message: "insert failed" } }) };
        }
        return service.from(table);
      },
      rpc: service.rpc,
    };

    const resMsgFail = await runUndoMovement({ ...baseDeps, service: failingService }, txFresh2);
    assert.equal(resMsgFail.ok, true);
    if (resMsgFail.ok) {
      assert.equal(resMsgFail.messageSaved, false);
    }
    await db.exec("reset role");
    assert.equal((await q("select id from transactions where id = $1", [txFresh2])).length, 0);
  } finally {
    await db.close();
  }
});

test("runCorrectMovement (PGlite): guarda aviso con tarjeta, maneja falla al guardar y corrección sin cambios no guarda mensaje extra", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];

  try {
    const w = await seedMovementWorld(db);
    const { client, service } = makePgliteClients(db, USER_A);
    const baseDeps = {
      userId: USER_A,
      now: NOW,
      enabled: true,
      participant: validParticipant(),
      client,
      service,
      apiKey: "",
    };

    const noopRes = await runCorrectMovement(baseDeps, { transactionId: w.txFreshA, categoryId: w.catComida });
    assert.equal(noopRes.ok, true);
    await db.exec("reset role");
    assert.equal((await q("select id from assistant_messages where user_id = $1", [USER_A])).length, 0, "corrección sin cambios no debe guardar mensaje extra");

    const res1 = await runCorrectMovement(baseDeps, { transactionId: w.txFreshA, categoryId: w.catSuper });
    assert.equal(res1.ok, true);
    if (res1.ok) {
      assert.equal(res1.messageSaved, true);
      assert.equal(res1.card.categoryId, w.catSuper);
      assert.equal(res1.card.amount, "4200.50");
    }

    await db.exec("reset role; set role service_role");
    const savedMsgs = await q("select role, content, metadata from assistant_messages where user_id = $1", [USER_A]);
    assert.equal(savedMsgs.length, 1);
    assert.equal(savedMsgs[0].role, "assistant");
    assert.equal(savedMsgs[0].metadata?.toolCalled, "corregir_movimiento");
    assert.equal(savedMsgs[0].metadata?.updatedTransactionId, w.txFreshA);
    assert.equal(savedMsgs[0].metadata?.cards?.length, 1);
    assert.equal(savedMsgs[0].metadata?.cards?.[0]?.transactionId, w.txFreshA);

    const failingService = {
      from(table) {
        if (table === "assistant_messages") {
          return { insert: () => Promise.resolve({ data: null, error: { code: "50000", message: "insert failed" } }) };
        }
        return service.from(table);
      },
      rpc: service.rpc,
    };

    const res2 = await runCorrectMovement({ ...baseDeps, service: failingService }, { transactionId: w.txFreshA, categoryId: w.catComida });
    assert.equal(res2.ok, true);
    if (res2.ok) {
      assert.equal(res2.messageSaved, false);
      assert.equal(res2.card.categoryId, w.catComida);
    }

    await db.exec("reset role");
    assert.equal((await one("select category_id from transactions where id = $1", [w.txFreshA])).category_id, w.catComida);
  } finally {
    await db.close();
  }
});

test("bloqueo compartido en PGlite: corregir y deshacer simultáneos sobre el mismo movimiento no se cruzan y liberan el bloqueo", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];

  try {
    const w = await seedMovementWorld(db);
    const { client, service } = makePgliteClients(db, USER_A);

    const started1 = makeDeferred();
    const gate1 = makeDeferred();
    const pCorrect = runCorrectMovement(
      {
        userId: USER_A,
        now: NOW,
        enabled: true,
        participant: validParticipant(),
        client: makeGatedClient(client, started1, gate1),
        service,
        apiKey: "",
      },
      { transactionId: w.txFreshA, categoryId: w.catSuper },
    );

    await started1.promise;

    const concurrentUndo = await runUndoMovement(
      { userId: USER_A, now: NOW, enabled: true, participant: validParticipant(), client, service, apiKey: "" },
      w.txFreshA,
    );
    assert.equal(concurrentUndo.ok, false);

    const concurrentCorrect = await runCorrectMovement(
      { userId: USER_A, now: NOW, enabled: true, participant: validParticipant(), client, service, apiKey: "" },
      { transactionId: w.txFreshA, accountId: w.accBank },
    );
    assert.equal(concurrentCorrect.ok, false);

    gate1.resolve();
    const resCorrect = await pCorrect;
    assert.equal(resCorrect.ok, true);

    await db.exec("reset role");
    const rowAfterCorrect = await one("select category_id, account_id from transactions where id = $1", [w.txFreshA]);
    assert.equal(rowAfterCorrect.category_id, w.catSuper);
    assert.equal(rowAfterCorrect.account_id, w.accArs);
    assert.equal((await q("select request_id from assistant_requests where user_id = $1", [USER_A])).length, 0);

    const started2 = makeDeferred();
    const gate2 = makeDeferred();
    const pUndo = runUndoMovement(
      {
        userId: USER_A,
        now: NOW,
        enabled: true,
        participant: validParticipant(),
        client: makeGatedClient(client, started2, gate2),
        service,
        apiKey: "",
      },
      w.txFreshA,
    );

    await started2.promise;

    const concurrentCorrectDuringUndo = await runCorrectMovement(
      { userId: USER_A, now: NOW, enabled: true, participant: validParticipant(), client, service, apiKey: "" },
      { transactionId: w.txFreshA, categoryId: w.catComida },
    );
    assert.equal(concurrentCorrectDuringUndo.ok, false);

    gate2.resolve();
    const resUndo = await pUndo;
    assert.equal(resUndo.ok, true);

    await db.exec("reset role");
    assert.equal((await q("select id from transactions where id = $1", [w.txFreshA])).length, 0);
    assert.equal((await q("select request_id from assistant_requests where user_id = $1", [USER_A])).length, 0);
  } finally {
    await db.close();
  }
});
