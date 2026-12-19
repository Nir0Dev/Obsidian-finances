import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const code = await readFile(new URL("../../public/obsidian-worker.js", import.meta.url), "utf8");
function worker({ fetch, existing = [] } = {}) {
  const listeners = {}, opened = [], shown = [];
  const self = {
    location: { origin: "https://example.test" },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    registration: { showNotification: async (...args) => { shown.push(args); } },
    clients: { matchAll: async () => existing, openWindow: async url => { opened.push(url); } },
  };
  vm.runInNewContext(code, { self, URL, Response, fetch });
  return { listeners, shown, opened };
}

test("push uses generic copy and ignores private or untrusted fields", async () => {
  const { listeners, shown } = worker();
  let work;
  listeners.push({ waitUntil: promise => { work = promise; }, data: { json: () => ({
    kind: "deadline", body: "ARS 1000", url: "https://example.org/", title: "Tarjeta",
  }) } });
  await work;
  assert.equal(shown[0][0], "Obsidian Finances");
  assert.equal(shown[0][1].body, "Tenés un vencimiento próximo.");
  assert.equal(shown[0][1].data, undefined);
});

test("notifications open private Alertas only, without a supplied redirect", async () => {
  const { listeners, opened } = worker();
  let work;
  let closed = false;
  listeners.notificationclick({
    notification: { close: () => { closed = true; }, data: { url: "https://example.org/" } },
    waitUntil: promise => { work = promise; },
  });
  await work;
  assert.equal(closed, true);
  assert.deepEqual(opened, ["https://example.test/dashboard/alerts"]);
});

test("offline routes get a neutral no-store screen and do not cache private data", async () => {
  const { listeners } = worker({ fetch: async () => { throw new Error("offline"); } });
  function get(url, method = "GET") {
    let result;
    listeners.fetch({ request: { url, method, mode: "navigate" }, respondWith: response => { result = response; } });
    return result;
  }
  assert.equal(get("https://example.org/dashboard"), undefined);
  assert.equal(get("https://example.test/dashboard", "POST"), undefined);
  const response = await get("https://example.test/dashboard");
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.match(await response.text(), /sin conexión/);
});
