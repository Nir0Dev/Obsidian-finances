import assert from "node:assert/strict";
import test from "node:test";
import { suggestsOwnTransfer } from "../../src/features/data-portability/import-owner.ts";

test("sugiere revisar una transferencia con nombre completo, incluso apellido primero", () => {
  assert.equal(suggestsOwnTransfer("TRANSF. PEREZ, JULIAN", "Julián Pérez"), true);
  for (const concept of ["Transferencia Pérez", "Transferencia Julián Pereyra", "Pago Julián Pérez"]) {
    assert.equal(suggestsOwnTransfer(concept, "Julián Pérez"), false);
  }
  assert.equal(suggestsOwnTransfer("Transferencia Pérez", "Pérez"), false);
});
