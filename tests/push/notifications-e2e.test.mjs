import assert from "node:assert/strict";
import { generateVAPIDKeys } from "web-push";
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import { validateVapidConfig } from "../../src/features/push/config.ts";
import { parsePushSubscription, trustedPushEndpoint } from "../../src/features/push/subscription.ts";
import { describePushError, PushActionError, subscriptionMatchesKey } from "../../src/features/pwa/push-device.ts";

const realRequire = createRequire(import.meta.url);

async function loadTsModule(relativePath, stubs = {}, env = {}) {
  const code = await readFile(new URL(relativePath, import.meta.url), "utf8");
  const compiled = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  const mod = { exports };
  const logs = [];
  runInNewContext(compiled, {
    exports,
    module: mod,
    require: (name) => {
      if (name === "server-only") return {};
      if (name in stubs) return stubs[name];
      return realRequire(name);
    },
    process: { env },
    Buffer,
    URL,
    Request,
    Response,
    TextDecoder,
    console: {
      warn: (...args) => logs.push(args),
      error: (...args) => logs.push(args),
      log: (...args) => logs.push(args),
    },
  });
  return { exports: mod.exports, logs };
}

async function createMigratedDb() {
  const db = new PGlite();
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls; " +
    "create schema auth; " +
    "create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims',true)::jsonb$$; " +
    "grant usage on schema auth to authenticated;",
  );
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  for (const name of (await readdir(dir)).filter((n) => n.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(name, dir), "utf8"));
  }
  return db;
}

function makeSupabaseAdapter(db, role = "service_role", jwtSub = null) {
  const withRole = async (fn) => {
    await db.exec(`reset role; set role ${role}`);
    if (jwtSub) {
      await db.exec(`set request.jwt.claims = '${JSON.stringify({ sub: jwtSub })}'`);
    }
    try {
      return await fn();
    } finally {
      await db.exec("reset role");
    }
  };
  return {
    async rpc(name, params = {}) {
      try {
        return await withRole(async () => {
          const entries = Object.entries(params);
          const args = entries.map(([k], i) => `${k} => $${i + 1}`).join(", ");
          const res = await db.query(`select * from public.${name}(${args})`, entries.map(([, v]) => v));
          if (res.rows.length === 1 && Object.keys(res.rows[0]).length === 1 && Object.keys(res.rows[0])[0] === name) {
            return { data: res.rows[0][name], error: null };
          }
          return { data: res.rows, error: null };
        });
      } catch (err) {
        return { data: null, error: { code: err.code ?? "P0001", message: err.message } };
      }
    },
    from(table) {
      const filters = [];
      let orderClause = "";
      let limitCount = null;
      let op = "select";
      let cols = "*";
      let patch = null;
      const buildWhere = () => {
        const values = [];
        const parts = filters.map((f) => {
          if (f.kind === "is" && f.val === null) return `${f.col} is null`;
          values.push(f.val);
          return `${f.col} ${f.op} $${values.length}`;
        });
        return { clause: parts.length ? ` where ${parts.join(" and ")}` : "", values };
      };
      const exec = async (singleMode = null) => {
        try {
          return await withRole(async () => {
            const { clause, values } = buildWhere();
            if (op === "delete") {
              await db.query(`delete from public.${table}${clause}`, values);
              return { data: null, error: null };
            }
            if (op === "update") {
              const sets = Object.entries(patch).map(([k, v]) => {
                values.push(v);
                return `${k} = $${values.length}`;
              });
              await db.query(`update public.${table} set ${sets.join(", ")}${clause}`, values);
              return { data: null, error: null };
            }
            const limitSql = limitCount != null ? ` limit ${limitCount}` : "";
            const res = await db.query(`select ${cols} from public.${table}${clause}${orderClause}${limitSql}`, values);
            if (singleMode === "maybeSingle") return { data: res.rows[0] ?? null, error: null };
            return { data: res.rows, error: null };
          });
        } catch (err) {
          return { data: null, error: { code: err.code ?? "P0001", message: err.message } };
        }
      };
      const builder = {
        select(c = "*") { op = "select"; cols = c; return builder; },
        delete() { op = "delete"; return builder; },
        update(values) { op = "update"; patch = values; return builder; },
        eq(col, val) { filters.push({ col, op: "=", val }); return builder; },
        gt(col, val) { filters.push({ col, op: ">", val }); return builder; },
        is(col, val) { filters.push({ col, kind: "is", val }); return builder; },
        order(col, { ascending = true } = {}) { orderClause = ` order by ${col} ${ascending ? "asc" : "desc"}`; return builder; },
        limit(n) { limitCount = n; return builder; },
        maybeSingle() { return exec("maybeSingle"); },
        then(resolve, reject) { return exec().then(resolve, reject); },
      };
      return builder;
    },
  };
}

test("VAPID config validation trims values, checks keypair match, and rejects localhost contact", () => {
  const keys = generateVAPIDKeys();
  const other = generateVAPIDKeys();
  const baseEnv = {
    PUSH_VAPID_PUBLIC_KEY: `  ${keys.publicKey}\r\n`,
    PUSH_VAPID_PRIVATE_KEY: ` ${keys.privateKey} `,
    PUSH_VAPID_CONTACT: " mailto:soporte@obsidian-finances.com ",
    SUPABASE_SERVICE_ROLE_KEY: "service-role",
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  };
  const valid = validateVapidConfig(baseEnv);
  assert.equal(valid.ok, true);
  assert.equal(valid.config.publicKey, keys.publicKey);
  assert.equal(valid.config.privateKey, keys.privateKey);
  assert.equal(valid.config.contact, "mailto:soporte@obsidian-finances.com");

  assert.deepEqual(validateVapidConfig({ ...baseEnv, PUSH_VAPID_PRIVATE_KEY: other.privateKey }), { ok: false, issue: "key_mismatch" });
  assert.deepEqual(validateVapidConfig({ ...baseEnv, PUSH_VAPID_CONTACT: "https://localhost/contact" }), { ok: false, issue: "invalid_contact" });
  assert.deepEqual(validateVapidConfig({ ...baseEnv, PUSH_VAPID_CONTACT: "not-a-uri" }), { ok: false, issue: "invalid_contact" });
});

test("trustedPushEndpoint supports Chrome /wp/, Edge WNS, Firefox, and Apple while rejecting spoofed URLs", () => {
  assert.equal(trustedPushEndpoint("https://fcm.googleapis.com/wp/d-abc_123:XYZ"), true);
  assert.equal(trustedPushEndpoint("https://fcm.googleapis.com/fcm/send/device-test"), true);
  assert.equal(trustedPushEndpoint("https://wns2-bl2p.notify.windows.com/w/?token=BQYAAA%2Babc1234567890_-%3D"), true);
  assert.equal(trustedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/token-abc"), true);
  assert.equal(trustedPushEndpoint("https://web.push.apple.com/QAbcDef123_-"), true);

  for (const bad of [
    "https://wns2-bl2p.notify.windows.com/w/?token=BQYAAA12345678901234&extra=1",
    "https://wns2-bl2p.notify.windows.com/other/?token=BQYAAA12345678901234",
    "https://evil.notify.windows.com.attacker.test/w/?token=BQYAAA12345678901234",
    "https://fcm.googleapis.com/wp/abc?x=1",
  ]) {
    assert.equal(trustedPushEndpoint(bad), false, bad);
  }
});

test("Buenos Aires day rollover computes today and tomorrow correctly around 00:00 ART", async () => {
  const { exports } = await loadTsModule("../../src/features/alerts/current-alerts-server.ts", {
    react: { cache: (fn) => fn },
    "next/server": { connection: async () => {} },
    "@/features/accounts/accounts": {},
    "@/features/movements/transactions/transactions": {},
    "@/features/planning/planning": { localDay: (now = new Date()) => new Date(now.getTime() - 3 * 3600000).toISOString().slice(0, 10) },
    "@/lib/supabase/server": {},
    "./current-alerts": {},
  });
  // 2026-12-20T02:59:59Z is 2026-12-19 23:59:59 in Buenos Aires (UTC-3)
  assert.deepEqual({ ...exports.computeAlertDays(new Date("2026-12-20T02:59:59Z")) }, {
    today: "2026-12-19",
    tomorrow: "2026-12-20",
  });
  // 2026-12-20T03:00:00Z is 2026-12-20 00:00:00 in Buenos Aires (UTC-3)
  assert.deepEqual({ ...exports.computeAlertDays(new Date("2026-12-20T03:00:00Z")) }, {
    today: "2026-12-20",
    tomorrow: "2026-12-21",
  });
});

test("deliverPush identifies known Apple HTTP 400 reasons, handles empty/unknown bodies, and never leaks secrets", async () => {
  const keys = generateVAPIDKeys();
  const env = {
    PUSH_VAPID_PUBLIC_KEY: keys.publicKey,
    PUSH_VAPID_PRIVATE_KEY: keys.privateKey,
    PUSH_VAPID_CONTACT: "mailto:soporte@obsidian-finances.com",
    SUPABASE_SERVICE_ROLE_KEY: "service-role",
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  };
  const { exports, logs } = await loadTsModule("../../src/features/push/server.ts", {
    "@supabase/supabase-js": { createClient: () => ({}) },
    "web-push": { sendNotification: async () => {} },
    "./config": { getVapidConfig: () => ({ publicKey: keys.publicKey, privateKey: keys.privateKey, contact: env.PUSH_VAPID_CONTACT }) },
    "./subscription": { trustedPushEndpoint },
  }, env);

  const sub = { endpoint: "https://web.push.apple.com/secret-token-12345", p256dh: "B" + "A".repeat(86), auth_secret: "A".repeat(22) };
  const fcmSub = { endpoint: "https://fcm.googleapis.com/wp/token-fcm-1", p256dh: "B" + "A".repeat(86), auth_secret: "A".repeat(22) };

  let appleOptions = null;
  const appleOk = await exports.deliverPush(sub, "test", "obsidian-test", async (_s, _p, opts) => {
    appleOptions = opts;
  });
  assert.equal(appleOk.outcome, "sent");
  assert.equal("topic" in appleOptions, false);

  let fcmOptions = null;
  const fcmOk = await exports.deliverPush(fcmSub, "test", "obsidian-test", async (_s, _p, opts) => {
    fcmOptions = opts;
  });
  assert.equal(fcmOk.outcome, "sent");
  assert.equal(fcmOptions.topic, "obsidian-test");

  const badJwt = await exports.deliverPush(sub, "test", "obsidian-test", async () => {
    throw Object.assign(new Error("400"), { statusCode: 400, body: JSON.stringify({ reason: "BadJwtToken" }) });
  });
  assert.deepEqual({ ...badJwt }, { outcome: "failed", provider: "web.push.apple.com", providerStatus: 400, reason: "BadJwtToken" });

  const emptyBody = await exports.deliverPush(sub, "test", "obsidian-test", async () => {
    throw Object.assign(new Error("400"), { statusCode: 400, body: "" });
  });
  assert.deepEqual({ ...emptyBody }, { outcome: "failed", provider: "web.push.apple.com", providerStatus: 400, reason: null });

  const unknownBody = await exports.deliverPush(sub, "test", "obsidian-test", async () => {
    throw Object.assign(new Error("400"), { statusCode: 400, body: JSON.stringify({ reason: "BrandNewSecretReason" }) });
  });
  assert.deepEqual({ ...unknownBody }, { outcome: "failed", provider: "web.push.apple.com", providerStatus: 400, reason: "unknown" });

  const gone = await exports.deliverPush(sub, "test", "obsidian-test", async () => {
    throw Object.assign(new Error("410"), { statusCode: 410, body: JSON.stringify({ reason: "Unregistered" }) });
  });
  assert.deepEqual({ ...gone }, { outcome: "expired", provider: "web.push.apple.com", providerStatus: 410, reason: "Unregistered" });

  const timeout = await exports.deliverPush(sub, "due", "obsidian-2026-12-20", async () => {
    throw Object.assign(new Error("Request timed out"), { code: "ETIMEDOUT" });
  });
  assert.deepEqual({ ...timeout }, { outcome: "retry", provider: "web.push.apple.com", providerStatus: null, reason: "timeout" });

  const serializedLogs = JSON.stringify(logs);
  assert.equal(serializedLogs.includes("secret-token-12345"), false);
  assert.equal(serializedLogs.includes("BrandNewSecretReason"), false);
  assert.equal(serializedLogs.includes(keys.privateKey), false);
});

test("/api/push route: auth 401/403, subscribe dedup, expired re-activation, 429 retry-after, Apple 400, provider 410 cleanup, and 503/504", async () => {
  const db = await createMigratedDb();
  const keys = generateVAPIDKeys();
  const vapid = { publicKey: keys.publicKey, privateKey: keys.privateKey, contact: "mailto:soporte@obsidian-finances.com" };
  let session = { userId: "alice", sessionId: "sess-1" };
  let deliveryResult = { outcome: "sent", provider: "web.push.apple.com", providerStatus: 201, reason: null };
  let deliveryCount = 0;

  try {
    const { exports: route } = await loadTsModule("../../src/app/api/push/route.ts", {
      "@clerk/nextjs/server": { auth: async () => session },
      "@/features/push/config": { getVapidConfig: () => vapid },
      "@/features/push/server": {
        pushDatabase: () => makeSupabaseAdapter(db, "service_role"),
        deliverPush: async () => { deliveryCount += 1; return deliveryResult; },
      },
      "@/features/push/subscription": { parsePushSubscription },
    });

    const subJson = {
      endpoint: "https://web.push.apple.com/device-apple-1",
      keys: { p256dh: "B" + "A".repeat(86), auth: "A".repeat(22) },
    };
    const makeReq = (body, headers = {}) => new Request("https://obsidian-finances.com/api/push", {
      method: "POST",
      headers: {
        origin: "https://obsidian-finances.com",
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    });

    // 401 unauthenticated
    session = { userId: null, sessionId: null };
    assert.equal((await route.GET()).status, 401);
    assert.equal((await route.POST(makeReq({ action: "subscribe", subscription: subJson }))).status, 401);
    assert.equal((await db.query("select count(*)::int c from web_push_subscriptions")).rows[0].c, 0);

    // 403 cross-site / bad origin
    session = { userId: "alice", sessionId: "sess-1" };
    assert.equal((await route.POST(makeReq({ action: "subscribe", subscription: subJson }, { origin: "https://evil.test" }))).status, 403);
    assert.equal((await route.POST(makeReq({ action: "subscribe", subscription: subJson }, { "sec-fetch-site": "cross-site" }))).status, 403);
    assert.equal(deliveryCount, 0);

    // GET config
    const cfg = await route.GET();
    assert.equal(cfg.status, 200);
    assert.deepEqual(await cfg.json(), { enabled: true, publicKey: keys.publicKey });

    // Subscribe + duplicate subscribe -> single valid row
    const s1 = await route.POST(makeReq({ action: "subscribe", subscription: subJson }));
    assert.equal(s1.status, 200);
    await db.query("delete from web_push_rate");
    const s2 = await route.POST(makeReq({ action: "subscribe", subscription: subJson }));
    assert.equal(s2.status, 200);
    assert.equal((await db.query("select count(*)::int c from web_push_subscriptions")).rows[0].c, 1);

    // Test accepted (200)
    const t1 = await route.POST(makeReq({ action: "test", subscription: subJson }));
    assert.equal(t1.status, 200);
    assert.equal((await t1.json()).accepted, true);

    // Rate limit (429) with Retry-After
    const t2 = await route.POST(makeReq({ action: "test", subscription: subJson }));
    assert.equal(t2.status, 429);
    assert.equal(t2.headers.get("retry-after"), "120");
    assert.equal((await t2.json()).retryAfterSeconds, 120);

    // Clear rate limit to test provider error responses
    await db.query("delete from web_push_rate");

    // Apple HTTP 400 -> API 502 distinguishing providerStatus 400 & reason
    deliveryResult = { outcome: "failed", provider: "web.push.apple.com", providerStatus: 400, reason: "BadJwtToken" };
    const t3 = await route.POST(makeReq({ action: "test", subscription: subJson }));
    assert.equal(t3.status, 502);
    assert.deepEqual(await t3.json(), {
      ok: false,
      code: "provider_rejected",
      provider: "web.push.apple.com",
      providerStatus: 400,
      reason: "BadJwtToken",
    });

    // Timeout -> API 504
    await db.query("delete from web_push_rate");
    deliveryResult = { outcome: "retry", provider: "web.push.apple.com", providerStatus: null, reason: "timeout" };
    const t4 = await route.POST(makeReq({ action: "test", subscription: subJson }));
    assert.equal(t4.status, 504);

    // Provider 503 -> API 503
    await db.query("delete from web_push_rate");
    deliveryResult = { outcome: "retry", provider: "web.push.apple.com", providerStatus: 503, reason: "ServiceUnavailable" };
    const t5 = await route.POST(makeReq({ action: "test", subscription: subJson }));
    assert.equal(t5.status, 503);

    // Provider 410 -> deletes subscription and returns 410, then device can re-subscribe
    await db.query("delete from web_push_rate");
    deliveryResult = { outcome: "expired", provider: "web.push.apple.com", providerStatus: 410, reason: "Unregistered" };
    const t6 = await route.POST(makeReq({ action: "test", subscription: subJson }));
    assert.equal(t6.status, 410);
    assert.equal((await db.query("select count(*)::int c from web_push_subscriptions")).rows[0].c, 0);

    await db.query("delete from web_push_rate");
    const s3 = await route.POST(makeReq({ action: "subscribe", subscription: subJson }));
    assert.equal(s3.status, 200);
    assert.equal((await db.query("select count(*)::int c from web_push_subscriptions")).rows[0].c, 1);

    // Expired subscription in DB can be re-activated
    await db.query("update web_push_subscriptions set expires_at = now() - interval '1 hour'");
    const st = await route.POST(makeReq({ action: "status", subscription: subJson }));
    assert.deepEqual(await st.json(), { ok: true, subscribed: false });
    await db.query("delete from web_push_rate");
    const s4 = await route.POST(makeReq({ action: "subscribe", subscription: subJson }));
    assert.equal(s4.status, 200);
    const st2 = await route.POST(makeReq({ action: "status", subscription: subJson }));
    assert.deepEqual(await st2.json(), { ok: true, subscribed: true });
  } finally {
    await db.close();
  }
});

test("/api/push/cron: retry on 503/timeout, no duplicate send same day, and revokes old session on user switch", async () => {
  const db = await createMigratedDb();
  try {
    const adapter = makeSupabaseAdapter(db, "service_role");
    const [{ id: subId }] = (await db.query(
      "insert into web_push_subscriptions(owner_id,session_id,endpoint,p256dh,auth_secret,expires_at) " +
      "values('alice','sess-active','https://fcm.googleapis.com/wp/tok1',$1,$2,now()+interval '1 day') returning id",
      ["B" + "A".repeat(86), "A".repeat(22)],
    )).rows;
    const today = "2028-03-01";
    await db.query("insert into web_push_delivery(subscription_id,local_day,next_at) values($1,$2,now()-interval '1 minute')", [subId, today]);

    let clerkSession = { status: "active", userId: "alice" };
    let deliveryQueue = [
      { outcome: "retry", provider: "fcm.googleapis.com", providerStatus: 503, reason: "ServiceUnavailable" },
      { outcome: "sent", provider: "fcm.googleapis.com", providerStatus: 201, reason: null },
    ];
    let deliveries = 0;

    // Wrap adapter so alert_inbox_claim/recheck bypass clock window in deterministic test
    const deterministicDb = {
      from: (t) => adapter.from(t),
      async rpc(name, params) {
        if (name === "alert_inbox_generate") return { data: 1, error: null };
        if (name === "alert_inbox_claim") {
          const rows = (await db.query(
            "with rows as (" +
            "  select d.subscription_id, d.local_day from web_push_delivery d " +
            "  where d.local_day=$1 and d.next_at<=now() and not d.done and d.attempts<3 " +
            "  limit 15" +
            ") update web_push_delivery d set lease_id=gen_random_uuid(), attempts=d.attempts+1, next_at=now()+interval '10 minutes' " +
            "from rows where d.subscription_id=rows.subscription_id and d.local_day=rows.local_day " +
            "returning d.subscription_id, d.local_day::text as day, d.lease_id as token, d.attempts as attempt",
            [today],
          )).rows;
          return { data: rows, error: null };
        }
        if (name === "alert_inbox_recheck") {
          const rows = (await db.query(
            "select s.endpoint, s.p256dh, s.auth_secret, s.owner_id, s.session_id " +
            "from web_push_subscriptions s join web_push_delivery d on d.subscription_id=s.id " +
            "where s.id=$1 and d.local_day=$2 and d.lease_id=$3 and not d.done",
            [params.p_id, params.p_day, params.p_token],
          )).rows;
          return { data: rows, error: null };
        }
        return adapter.rpc(name, params);
      },
    };

    const env = {
      CRON_SECRET: "s".repeat(32),
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-role",
    };
    const { exports: cron } = await loadTsModule("../../src/app/api/push/cron/route.ts", {
      "@clerk/nextjs/server": {
        clerkClient: async () => ({ sessions: { getSession: async () => clerkSession } }),
      },
      "@/features/push/config": { isPushEnabled: () => true },
      "@/features/push/server": {
        pushDatabase: () => deterministicDb,
        deliverPush: async () => { deliveries += 1; return deliveryQueue.shift(); },
      },
    }, env);

    const req = () => new Request("https://obsidian-finances.com/api/push/cron", {
      headers: { authorization: "Bearer " + env.CRON_SECRET },
    });

    // Run 1: temporary 503 -> leaves done=false, attempts=1
    assert.equal((await cron.GET(req())).status, 200);
    assert.equal(deliveries, 1);
    const after1 = (await db.query("select done, attempts from web_push_delivery where subscription_id=$1", [subId])).rows[0];
    assert.deepEqual(after1, { done: false, attempts: 1 });

    // Advance next_at to simulate next cron run -> succeeds and sets done=true
    await db.query("update web_push_delivery set next_at = now() - interval '1 minute' where subscription_id=$1", [subId]);
    assert.equal((await cron.GET(req())).status, 200);
    assert.equal(deliveries, 2);
    const after2 = (await db.query("select done, attempts from web_push_delivery where subscription_id=$1", [subId])).rows[0];
    assert.deepEqual(after2, { done: true, attempts: 2 });

    // Run 3 (repeated cron same day): does NOT send again
    assert.equal((await cron.GET(req())).status, 200);
    assert.equal(deliveries, 2);

    // Session changed / revoked -> deletes subscription and sends nothing
    const [{ id: sub2 }] = (await db.query(
      "insert into web_push_subscriptions(owner_id,session_id,endpoint,p256dh,auth_secret,expires_at) " +
      "values('alice','sess-old','https://fcm.googleapis.com/wp/tok2',$1,$2,now()+interval '1 day') returning id",
      ["B" + "B".repeat(86), "B".repeat(22)],
    )).rows;
    await db.query("insert into web_push_delivery(subscription_id,local_day,next_at) values($1,$2,now()-interval '1 minute')", [sub2, today]);
    clerkSession = { status: "revoked", userId: "alice" };
    assert.equal((await cron.GET(req())).status, 200);
    assert.equal(deliveries, 2);
    assert.equal((await db.query("select count(*)::int c from web_push_subscriptions where id=$1", [sub2])).rows[0].c, 0);
  } finally {
    await db.close();
  }
});

test("/api/alerts/inbox: user isolation, read marking without payment change, and 401 protection", async () => {
  const db = await createMigratedDb();
  try {
    const [{ id: acc }] = (await db.query("insert into accounts(user_id,name,kind,currency_code) values('alice','Banco','bank','ARS') returning id")).rows;
    const [{ id: cat }] = (await db.query("insert into categories(user_id,name,kind) values('alice','Casa','expense') returning id")).rows;
    await db.query("insert into fixed_expenses(user_id,name,amount,currency_code,due_day,start_month,account_id,category_id) values('alice','Luz',50,'ARS',1,'2028-02-01',$1,$2)", [acc, cat]);
    await db.exec("set role service_role");
    await db.query("select alert_inbox_generate('alice','2028-02-29')");
    await db.exec("reset role");

    let currentUser = null;
    const { exports: inbox } = await loadTsModule("../../src/app/api/alerts/inbox/route.ts", {
      "@clerk/nextjs/server": { auth: async () => ({ userId: currentUser }) },
      "@/lib/supabase/server": { createServerSupabaseClient: () => makeSupabaseAdapter(db, "authenticated", currentUser) },
    });

    assert.equal((await inbox.GET(new Request("https://obsidian-finances.com/api/alerts/inbox"))).status, 401);

    // Bob cannot see Alice's notice
    currentUser = "bob";
    const bobRes = await inbox.GET(new Request("https://obsidian-finances.com/api/alerts/inbox?after=00000000-0000-0000-0000-000000000000"));
    assert.equal(bobRes.status, 200);
    assert.deepEqual((await bobRes.json()).items, []);

    // Alice sees her notice and marks it read
    currentUser = "alice";
    const aliceRes = await inbox.GET(new Request("https://obsidian-finances.com/api/alerts/inbox?after=00000000-0000-0000-0000-000000000000"));
    const aliceBody = await aliceRes.json();
    assert.equal(aliceBody.items.length, 1);
    const noticeId = aliceBody.items[0].id;

    // Bob cannot mark Alice's notice as read
    currentUser = "bob";
    const bobMark = await inbox.POST(new Request("https://obsidian-finances.com/api/alerts/inbox", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: noticeId }),
    }));
    assert.equal(bobMark.status, 404);

    // Alice marks read -> persisted without creating a transaction
    currentUser = "alice";
    const aliceMark = await inbox.POST(new Request("https://obsidian-finances.com/api/alerts/inbox", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: noticeId }),
    }));
    assert.equal(aliceMark.status, 200);
    assert.equal((await db.query("select count(*)::int c from transactions")).rows[0].c, 0);
    assert.ok((await db.query("select read_at from alert_inbox where id=$1", [noticeId])).rows[0].read_at);
  } finally {
    await db.close();
  }
});

test("Service Worker lifecycle, push notification copy, and click focusing/opening Alertas", async () => {
  const swCode = await readFile(new URL("../../public/obsidian-worker.js", import.meta.url), "utf8");
  const listeners = new Map();
  const shown = [];
  const actions = [];
  let windows = [];
  let skipWaitingCalled = false;
  let claimed = false;

  const self = {
    location: { origin: "https://obsidian-finances.com" },
    addEventListener: (type, fn) => listeners.set(type, fn),
    skipWaiting: () => { skipWaitingCalled = true; },
    registration: {
      showNotification: async (title, opts) => { shown.push({ title, opts }); },
    },
    clients: {
      claim: async () => { claimed = true; },
      matchAll: async () => windows,
      openWindow: async (url) => { actions.push({ open: url }); },
    },
  };
  runInNewContext(swCode, { self, URL, Response, fetch: async () => new Response("ok") });

  const wait = [];
  listeners.get("install")({ waitUntil: (p) => wait.push(p) });
  listeners.get("activate")({ waitUntil: (p) => wait.push(p) });
  await Promise.all(wait);
  assert.equal(skipWaitingCalled, true);
  assert.equal(claimed, true);

  // Push event (test & due)
  const pushWaits = [];
  listeners.get("push")({ data: { json: () => ({ kind: "test", amount: "$99999" }) }, waitUntil: (p) => pushWaits.push(p) });
  listeners.get("push")({ data: { json: () => ({ kind: "due", title: "Secret Card $120000" }) }, waitUntil: (p) => pushWaits.push(p) });
  await Promise.all(pushWaits);
  assert.equal(shown[0].opts.tag, "obsidian-test");
  assert.equal(shown[1].opts.tag, "obsidian-deadline");
  assert.equal(JSON.stringify(shown).includes("99999"), false);
  assert.equal(JSON.stringify(shown).includes("120000"), false);

  // Notification click opens Alertas when no tab exists
  let closed = 0;
  const clickWaits = [];
  listeners.get("notificationclick")({ notification: { close: () => { closed += 1; } }, waitUntil: (p) => clickWaits.push(p) });
  await Promise.all(clickWaits);
  assert.equal(closed, 1);
  assert.deepEqual(actions, [{ open: "https://obsidian-finances.com/dashboard/alerts" }]);

  // Notification click focuses existing Alertas tab (even with query string)
  let focused = 0;
  windows = [{ url: "https://obsidian-finances.com/dashboard/alerts?from=nav", focus: async () => { focused += 1; } }];
  const clickWaits2 = [];
  listeners.get("notificationclick")({ notification: { close: () => { closed += 1; } }, waitUntil: (p) => clickWaits2.push(p) });
  await Promise.all(clickWaits2);
  assert.equal(focused, 1);
});

test("Client push helpers map each failure mode to a specific message and detect VAPID key mismatch", () => {
  const keysA = generateVAPIDKeys();
  const keysB = generateVAPIDKeys();
  const keyBytes = Uint8Array.from(Buffer.from(keysA.publicKey, "base64url"));
  assert.equal(subscriptionMatchesKey({ options: { applicationServerKey: keyBytes.buffer } }, keysA.publicKey), true);
  assert.equal(subscriptionMatchesKey({ options: { applicationServerKey: keyBytes.buffer } }, keysB.publicKey), false);

  assert.match(describePushError("test", new PushActionError(401)), /sesión venció/i);
  assert.match(describePushError("test", new PushActionError(403)), /seguridad/i);
  assert.match(describePushError("subscribe", new PushActionError(400, { code: "invalid_subscription" })), /compatible/i);
  assert.match(describePushError("test", new PushActionError(410, { code: "subscription_expired" })), /ya no está activo/i);
  assert.match(describePushError("test", new PushActionError(429, { retryAfterSeconds: 120 })), /dos minutos/i);
  assert.match(describePushError("test", new PushActionError(502, { code: "provider_rejected", reason: "BadJwtToken" })), /VAPID/i);
  assert.match(describePushError("test", new PushActionError(502, { code: "provider_rejected", reason: "BadDeviceToken" })), /inválido/i);
  assert.match(describePushError("test", new PushActionError(504, { code: "provider_timeout", reason: "timeout" })), /tardó demasiado/i);
  assert.match(describePushError("subscribe", new Error("Worker timeout")), /Service Worker/i);
});
