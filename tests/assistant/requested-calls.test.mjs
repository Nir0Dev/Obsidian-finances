import assert from "node:assert/strict";
import test from "node:test";
import { keepRequestedCalls } from "../../src/features/assistant/requested-calls.ts";

const call = (name, args) => ({ id: name, type: "function", function: { name, arguments: JSON.stringify(args) } });
const save = (importe) => call("registrar_movimiento", { tipo: "expense", importe });
const search = call("buscar_movimientos", { query: "comida" });
const undo = call("deshacer_ultimo", {});
const keep = (message, calls) => keepRequestedCalls(message, calls, (name) => name === "buscar_movimientos");

test("descarta lo que la IA repite del historial en un gasto simple", () => {
  const wanted = save("3100");
  assert.deepEqual(keep("gasté 3100 en Kiosco en Comida con Billetera Faro", [wanted, save("2450.50")]), [wanted]);
  assert.deepEqual(keep("gasté 3100 en Kiosco en Comida con Billetera Faro", [save("2450.50"), wanted]), [wanted]);
  assert.deepEqual(keep("gasté 3100 en Kiosco en Comida con Billetera Faro", [wanted, search]), [wanted]);
});

test("ante cualquier duda no descarta nada, y el motor rechaza el mensaje", () => {
  const cases = [
    ["gasté 3100 en kiosco y 2450 en café", [save("3100"), save("2450")]],
    ["gasté 3100 en kiosco y mostrame mis saldos", [save("3100"), search]],
    ["gasté 3100 en kiosco y repetí el anterior", [save("3100"), save("2450.50")]],
    ["gasté 3100 en kiosco y lo mismo en café", [save("3100"), save("3100")]],
    ["gasté 3100 en kiosco, ¿cuánto llevo?", [save("3100"), search]],
    ["gasté 3100 en kiosco", [save("3100"), save("3100")]],
    ["gasté 3100 en kiosco", [save("3100"), undo]],
    ["gasté 3100 en kiosco", [save("2450.50"), search]],
    ["gasté 3100 en kiosco", [save("3100"), save("no es un número")]],
    ["anotá lo del café", [save("3100"), search]],
  ];
  for (const [message, calls] of cases) assert.equal(keep(message, calls), calls, message);
});
