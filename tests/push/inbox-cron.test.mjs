import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

test("cron stores notices without VAPID and runs no sender after an inbox error", async () => {
  const code = await readFile(new URL("../../src/app/api/push/cron/route.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const calls = [];
  let failingRpc;
  const stub = {
    "@clerk/nextjs/server": { clerkClient() { assert.fail("no device job expected"); } },
    "@/features/push/config": { isPushEnabled: () => false },
    "@/features/push/server": {
      deliverPush() { assert.fail("no push expected"); },
      pushDatabase: () => ({ rpc: async name => { calls.push(name); return { data: 1, error: name === failingRpc ? { code: "synthetic" } : null }; } }),
    },
  };
  const env = { CRON_SECRET: "s".repeat(32), NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid", SUPABASE_SERVICE_ROLE_KEY: "fake" };
  const exports = {};
  const realRequire = createRequire(import.meta.url);
  runInNewContext(compiled, { exports, require: name => stub[name] ?? realRequire(name),
    process: { env }, Buffer, Request, Response, console: { warn() {} } });
  const request = () => new Request("https://example.invalid/api/push/cron", { headers: { authorization: "Bearer " + env.CRON_SECRET } });
  assert.equal((await exports.GET(new Request("https://example.invalid/api/push/cron"))).status, 401);
  assert.equal(calls.length, 0);
  const ok = await exports.GET(request());
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, generated: 1, push: false });
  failingRpc = "alert_inbox_generate";
  assert.equal((await exports.GET(request())).status, 503);
  assert.deepEqual(calls, ["sync_fixed_expense_periods_daily", "alert_inbox_generate", "sync_fixed_expense_periods_daily", "alert_inbox_generate"]);
});
