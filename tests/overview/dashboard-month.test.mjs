import assert from "node:assert/strict";
import { test } from "node:test";
import { dashboardMonth, dashboardMonths } from "../../src/features/overview/dashboard-month.ts";

test("usa el mes de Buenos Aires cuando UTC ya cambió de mes", () => {
  const now = new Date("2026-12-01T01:30:00Z");
  assert.deepEqual(dashboardMonth(undefined, now), {
    value: "2026-11", label: "noviembre de 2026",
    from: "2026-11-01T00:00:00-03:00", to: "2026-12-01T00:00:00-03:00",
  });
  assert.equal(dashboardMonth(undefined, new Date("2026-12-01T03:00:00Z")).value, "2026-12");
});

test("respeta diciembre, año bisiesto y límites del selector", () => {
  assert.equal(dashboardMonth("2026-12").to, "2027-01-01T00:00:00-03:00");
  const leap = dashboardMonth("2024-02");
  assert.equal(leap.label, "febrero de 2024");
  assert.equal((Date.parse(leap.to) - Date.parse(leap.from)) / 86400000, 29);
  assert.equal(dashboardMonth("1900-01").from, "1900-01-01T00:00:00-03:00");
  assert.equal(dashboardMonth("9998-12").to, "9999-01-01T00:00:00-03:00");
});

test("rechaza consultas malformadas y usa el mes actual de Argentina", () => {
  for (const raw of [null, [], ["2024-02"], {}, 202611, "", "2026-1", "2026-00", "2026-13", "1899-12", "9999-01", " 2026-11", "2026-11-01", "2026-11&user_id=other"]) {
    assert.equal(dashboardMonth(raw, new Date("2026-11-24T12:00:00Z")).value, "2026-11");
  }
});

test("lista solo meses con movimientos, sin duplicados y con el corte del resumen", () => {
  const movements = [
    { occurred_at: "2026-11-01T02:59:59Z" },
    { occurred_at: "2026-11-01T03:00:00Z" },
    { occurred_at: "2026-08-15T15:00:00Z" },
    { occurred_at: "2026-11-21T18:00:00Z" },
  ];

  assert.deepEqual(dashboardMonths(movements).map(({ value }) => value), ["2026-11", "2026-10", "2026-08"]);
  assert.deepEqual(dashboardMonths([]), []);
});

test("incluye el mes actual aunque solo haya movimientos anteriores o no haya ninguno", () => {
  const current = dashboardMonth(undefined, new Date("2026-12-07T12:00:00Z"));
  const movements = [{ occurred_at: "2026-11-15T15:00:00Z" }];
  assert.deepEqual(dashboardMonths(movements, [current.value]).map(({ value }) => value), ["2026-12", "2026-11"]);
  assert.deepEqual(dashboardMonths([], [current.value]), [current]);
  assert.equal(dashboardMonths(movements, [current.value])[0].value, current.value);
});

test("conserva el mes elegido sin movimientos y permite volver al actual sin duplicados", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const current = dashboardMonth(undefined, now);
  const selected = dashboardMonth("2026-10", now);
  const months = dashboardMonths([{ occurred_at: "2026-11-15T15:00:00Z" }], [current.value, selected.value, current.value]);
  assert.deepEqual(months.map(({ value }) => value), ["2026-12", "2026-11", "2026-10"]);
  assert.ok(months.some(({ value }) => value === selected.value));
});
