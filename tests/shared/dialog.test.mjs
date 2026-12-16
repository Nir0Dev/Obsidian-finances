import assert from "node:assert/strict";
import { test } from "node:test";
import { closeDialogOnBackdropClick } from "../../src/lib/dialog.ts";

function clickAt(x, y, targetIsDialog = true) {
  let closes = 0;
  const dialog = {
    getBoundingClientRect: () => ({ left: 100, top: 100, right: 300, bottom: 250 }),
    close: () => { closes += 1; },
  };

  closeDialogOnBackdropClick({
    currentTarget: dialog,
    target: targetIsDialog ? dialog : {},
    clientX: x,
    clientY: y,
  });

  return closes;
}

test("solo cierra cuando el clic cae fuera del rectángulo del modal", () => {
  assert.equal(clickAt(150, 150), 0);
  assert.equal(clickAt(100, 100), 0);
  assert.equal(clickAt(300, 250), 0);
  assert.equal(clickAt(99, 150), 1);
  assert.equal(clickAt(301, 150), 1);
  assert.equal(clickAt(150, 99), 1);
  assert.equal(clickAt(150, 251), 1);
});

test("no cierra al hacer clic en un control dentro del modal", () => {
  assert.equal(clickAt(99, 150, false), 0);
});
