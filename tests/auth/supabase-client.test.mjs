import assert from "node:assert/strict";
import { test } from "node:test";
import { createClerkSupabaseClient } from "../../src/lib/supabase/client.ts";

test("Supabase envía el token de sesión de Clerk y una clave pública", async () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const previousFetch = globalThis.fetch;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_synthetic";

  let calls = 0;
  globalThis.fetch = async (_input, init) => {
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), "Bearer synthetic-clerk-session-token");
    assert.equal(headers.get("apikey"), "sb_publishable_synthetic");
    calls += 1;
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const client = createClerkSupabaseClient(async () => "synthetic-clerk-session-token");
    const { error } = await client.from("accounts").select("id");
    assert.equal(error, null);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = previousKey;
  }
});
