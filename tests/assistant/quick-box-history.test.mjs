import assert from "node:assert/strict";
import test from "node:test";
import {
  INITIAL_LAUNCHER_HISTORY_STATE,
  reduceLauncherHistory,
} from "../../src/features/assistant/quick-box-history.ts";

test("abrir, cerrar, reabrir y presionar Atrás cierra el recuadro correctamente", () => {
  // 1) Open mini -> pushes 1 entry
  let step = reduceLauncherHistory(INITIAL_LAUNCHER_HISTORY_STATE, { type: "open_mini" });
  assert.equal(step.state.mode, "mini");
  assert.deepEqual(step.effect, { type: "push", step: "mini" });

  // 2) Close via UI -> goes back -1 and increments pendingHistoryPops
  step = reduceLauncherHistory(step.state, { type: "close_ui" });
  assert.equal(step.state.mode, "closed");
  assert.deepEqual(step.effect, { type: "go", delta: -1 });
  assert.equal(step.state.pendingHistoryPops, 1);

  // 3) Async popstate from history.go(-1) arrives while closed -> consumed cleanly
  step = reduceLauncherHistory(step.state, { type: "popstate" });
  assert.equal(step.state.mode, "closed");
  assert.equal(step.state.pendingHistoryPops, 0);

  // 4) Reopen mini -> Back button now closes mini cleanly!
  step = reduceLauncherHistory(step.state, { type: "open_mini" });
  assert.equal(step.state.mode, "mini");
  step = reduceLauncherHistory(step.state, { type: "popstate" });
  assert.equal(step.state.mode, "closed");
  assert.equal(step.state.historyDepth, 0);
});

test("panel -> Atrás vuelve al recuadro -> Atrás cierra todo", () => {
  let step = reduceLauncherHistory(INITIAL_LAUNCHER_HISTORY_STATE, { type: "open_mini" });
  step = reduceLauncherHistory(step.state, { type: "expand_panel" });
  assert.equal(step.state.mode, "panel");
  assert.equal(step.state.historyDepth, 2);

  // First Back -> mini
  step = reduceLauncherHistory(step.state, { type: "popstate" });
  assert.equal(step.state.mode, "mini");
  assert.equal(step.state.historyDepth, 1);

  // Second Back -> closed
  step = reduceLauncherHistory(step.state, { type: "popstate" });
  assert.equal(step.state.mode, "closed");
  assert.equal(step.state.historyDepth, 0);
});

test("navigate_away (Abrir página o ir a /dashboard/assistant) cierra sin llamar history.go", () => {
  let step = reduceLauncherHistory(INITIAL_LAUNCHER_HISTORY_STATE, { type: "open_mini" });
  step = reduceLauncherHistory(step.state, { type: "expand_panel" });

  step = reduceLauncherHistory(step.state, { type: "navigate_away" });
  assert.equal(step.state.mode, "closed");
  assert.equal(step.state.historyDepth, 0);
  assert.equal(step.state.pendingHistoryPops, 0);
  assert.equal(step.effect, null);
});
