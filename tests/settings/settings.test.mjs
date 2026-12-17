import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { listAccountTemplates, parseAccountTemplate, saveAccountTemplate } from "../../src/features/settings/account-templates.ts";
import { AccountMethodError, accountMethodErrorMessage, createAccountMethod, deleteAccountMethod, listAccountMethods, parseAccountMethod, updateAccountMethod } from "../../src/features/settings/account-methods.ts";
import { iconChoices, iconColors, iconChipBackground } from "../../src/features/settings/appearance.ts";
import { updateOwnCategory } from "../../src/features/categories/categories.ts";
import { createClerkSupabaseClient } from "../../src/lib/supabase/client.ts";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("los iconos Tabler están incluidos localmente y la paleta contrasta con el panel oscuro", () => {
  const dir = new URL("../../public/icons/tabler/", import.meta.url);
  const files = readdirSync(dir).filter(name => name.endsWith(".svg"));
  assert.equal(files.length, 86);
  for (const name of files) assert.match(readFileSync(new URL(name, dir), "utf8"), /<svg[\s\S]*<\/svg>/);
  assert.equal(iconChoices.length, 84);
  assert.equal(new Set(iconChoices).size, 84);
  const mapping = readFileSync(new URL("../../src/features/settings/settings-icon.tsx", import.meta.url), "utf8")
    .split("const tablerFiles:")[1]?.split("};")[0];
  assert.ok(mapping);
  const svgNames = [...mapping.matchAll(/:\s*"([a-z0-9-]+)"/g)].map(match => match[1]);
  assert.equal(svgNames.length, 86);
  assert.equal(new Set(svgNames).size, 86);
  for (const name of svgNames) assert.ok(files.includes(`${name}.svg`), `Falta el SVG ${name}`);
  const luminance = hex => {
    const [r, g, b] = [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16) / 255)
      .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  assert.equal(iconColors.length, 24);
  assert.equal(new Set(iconColors).size, 24);
  const migration = readFileSync(new URL("../../supabase/migrations/20261206202040_baseline.sql", import.meta.url), "utf8");
  const sqlIcons = migration.match(/select p_icon in \(([\s\S]*?)\);/)?.[1];
  const sqlColors = migration.match(/select p_color in \(([\s\S]*?)\);/)?.[1];
  assert.ok(sqlIcons && sqlColors);
  assert.deepEqual([...sqlIcons.matchAll(/'([a-z0-9-]+)'/g)].map(match => match[1]), [...iconChoices]);
  assert.deepEqual([...sqlColors.matchAll(/'(#[0-9a-f]{6})'/g)].map(match => match[1]), [...iconColors]);
  for (const color of iconColors) {
    const background = iconChipBackground(color);
    const foregroundLuminance = luminance(color);
    const backgroundLuminance = luminance(background);
    const ratio = (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
      (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
    assert.ok(ratio >= 3, `${color} en ${background}: ${ratio.toFixed(2)}:1`);
  }
});

async function withMock(handler, run) {
  const previous = [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, globalThis.fetch];
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_synthetic";
  globalThis.fetch = async (source, init) => {
    const request = new Request(source, init);
    assert.equal(request.headers.get("authorization"), "Bearer synthetic-clerk-token");
    return handler(request);
  };
  try { return await run(createClerkSupabaseClient(async () => "synthetic-clerk-token")); }
  finally {
    if (previous[0] === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previous[0];
    if (previous[1] === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = previous[1];
    globalThis.fetch = previous[2];
  }
}

test("valida nombre, tipo, icono y color del método", () => {
  const form = new FormData();
  form.set("kind", "wallet"); form.set("name", " Mi billetera ");
  form.set("icon", "wallet"); form.set("icon_color", "#9085e9");
  assert.deepEqual(parseAccountTemplate(form).value, { kind: "wallet", name: "Mi billetera", icon: "wallet", icon_color: "#9085e9" });
  form.set("icon", "<script>"); assert.ok(parseAccountTemplate(form).error);
  form.set("icon", "wallet"); form.set("kind", "service_role"); assert.ok(parseAccountTemplate(form).error);
});

test("carga plantillas privadas y guarda un cambio con token Clerk", async () => {
  const requests = [];
  await withMock(async request => {
    const url = new URL(request.url); requests.push(request.method);
    if (request.method === "GET") {
      assert.equal(url.searchParams.get("user_id"), "eq.user_synthetic_a");
      return json([{ kind: "wallet", name: "Mi billetera", icon: "coffee", icon_color: "#3987e5" }]);
    }
    assert.equal(request.method, "POST");
    assert.deepEqual(await request.json(), { user_id: "user_synthetic_a", kind: "wallet", name: "Mi billetera", icon: "coffee", icon_color: "#3987e5" });
    return new Response(null, { status: 201 });
  }, async client => {
    const templates = await listAccountTemplates(client, "user_synthetic_a");
    assert.equal(templates.length, 4);
    assert.equal(templates.find(template => template.kind === "wallet").label, "Mi billetera");
    await saveAccountTemplate(client, "user_synthetic_a", { kind: "wallet", name: "Mi billetera", icon: "coffee", icon_color: "#3987e5" });
  });
  assert.deepEqual(requests, ["GET", "POST"]);
});

test("el cambio de tipo usa una RPC atómica y confirmación explícita", async () => {
  await withMock(async request => {
    assert.ok(new URL(request.url).pathname.endsWith("/rpc/update_category_with_movements"));
    assert.deepEqual(await request.json(), {
      p_category_id: "22222222-2222-4222-8222-222222222222",
      p_name: "Salario", p_kind: "income", p_icon: "salary",
      p_icon_color: "#1baf7a", p_confirm_type_change: true,
    });
    return json(3);
  }, async client => {
    assert.equal(await updateOwnCategory(client, "user_synthetic_a", "22222222-2222-4222-8222-222222222222", {
      name: "Salario", kind: "income", icon: "salary", icon_color: "#1baf7a",
    }, true), 3);
  });
});

test("valida nombre, tipo, icono y color de un método de pago personalizado", () => {
  const form = new FormData();
  form.set("name", " Brubank ");
  form.set("kind", "bank");
  form.set("icon", "landmark");
  form.set("icon_color", "#1565a8");
  assert.deepEqual(parseAccountMethod(form), {
    value: { name: "Brubank", kind: "bank", icon: "landmark", icon_color: "#1565a8" },
    id: undefined,
  });
  form.set("icon", "<script>");
  assert.ok(parseAccountMethod(form).error);
  form.set("icon", "landmark");
  form.set("kind", "credit");
  assert.ok(parseAccountMethod(form).error);
  form.set("kind", "other");
  form.set("name", "  ");
  assert.ok(parseAccountMethod(form).error);
  form.set("name", "Brubank");
  form.set("id", "33333333-3333-4333-8333-333333333333");
  assert.equal(parseAccountMethod(form, true).id, "33333333-3333-4333-8333-333333333333");
  form.set("id", "ajeno");
  assert.ok(parseAccountMethod(form, true).error);
});

const METHOD_ID = "33333333-3333-4333-8333-333333333333";
const METHOD_INPUT = { name: "Brubank", kind: "bank", icon: "landmark", icon_color: "#1565a8" };

test("lista, crea, edita y elimina métodos de pago propios con token Clerk", async () => {
  const requests = [];
  await withMock(async request => {
    const url = new URL(request.url);
    requests.push(request.method);
    if (request.method === "GET") {
      assert.equal(url.pathname, "/rest/v1/account_methods");
      assert.equal(url.searchParams.get("user_id"), "eq.user_synthetic_a");
      return json([{ id: METHOD_ID, ...METHOD_INPUT, created_at: "2026-12-17T00:00:00Z" }]);
    }
    if (request.method === "POST") {
      assert.equal(url.pathname, "/rest/v1/account_methods");
      const body = await request.json();
      assert.deepEqual(body, METHOD_INPUT);
      assert.ok(!Object.hasOwn(body, "user_id"));
      return json({ id: METHOD_ID, ...METHOD_INPUT, created_at: "2026-12-17T00:00:00Z" }, 201);
    }
    if (request.method === "PATCH") {
      assert.equal(url.searchParams.get("id"), `eq.${METHOD_ID}`);
      assert.equal(url.searchParams.get("user_id"), "eq.user_synthetic_a");
      assert.deepEqual(await request.json(), METHOD_INPUT);
      return json({ id: METHOD_ID });
    }
    assert.equal(request.method, "DELETE");
    assert.equal(url.searchParams.get("id"), `eq.${METHOD_ID}`);
    assert.equal(url.searchParams.get("user_id"), "eq.user_synthetic_a");
    return json({ id: METHOD_ID });
  }, async client => {
    const methods = await listAccountMethods(client, "user_synthetic_a");
    assert.equal(methods.length, 1);
    assert.equal(methods[0].name, "Brubank");
    const created = await createAccountMethod(client, METHOD_INPUT);
    assert.equal(created.id, METHOD_ID);
    await updateAccountMethod(client, "user_synthetic_a", METHOD_ID, METHOD_INPUT);
    await deleteAccountMethod(client, "user_synthetic_a", METHOD_ID);
  });
  assert.deepEqual(requests, ["GET", "POST", "PATCH", "DELETE"]);
});

test("los métodos personalizados toleran una migración pendiente y traducen errores", async () => {
  await withMock(() => json({ code: "PGRST205", message: "Could not find the table" }, 404), async client => {
    assert.deepEqual(await listAccountMethods(client, "user_synthetic_a"), []);
  });
  assert.match(accountMethodErrorMessage(new AccountMethodError("23505")), /ese nombre/);
  assert.match(accountMethodErrorMessage(new AccountMethodError("PGRST205")), /migración/);
  assert.match(accountMethodErrorMessage(new Error("offline")), /No pudimos conectar/);
});
