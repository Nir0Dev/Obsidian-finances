import assert from "node:assert/strict";
import test from "node:test";
import { bindInboxRefresh } from "../../src/features/alerts/inbox-refresh.ts";

test("opening, foreground and reconnect refresh the private inbox; hidden tabs wait", () => {
  const page = new EventTarget(), doc = new EventTarget(), calls = [];
  doc.visibilityState = "visible";
  const stop = bindInboxRefresh(page, doc, reconnect => calls.push(reconnect));
  page.dispatchEvent(new Event("focus"));
  page.dispatchEvent(new Event("online"));
  doc.visibilityState = "hidden";
  page.dispatchEvent(new Event("online"));
  assert.deepEqual(calls, [false, false, true]);
  doc.visibilityState = "visible";
  doc.dispatchEvent(new Event("visibilitychange"));
  page.dispatchEvent(new Event("pageshow"));
  assert.deepEqual(calls, [false, false, true, true, false]);
  stop();
  page.dispatchEvent(new Event("online"));
  assert.equal(calls.length, 5);
});
