import assert from "node:assert/strict";
import test from "node:test";
import { parseCardCents, cardUsage, summarizeCards, statementDatesFor, dayCountdown, statementReconciliation } from "../../src/features/credit-cards/domain.ts";

test("centavos: admite decimales válidos y rechaza precisión excesiva sin redondear", () => {
  assert.equal(parseCardCents("12.05"), 1205);
  assert.equal(parseCardCents("-0,01"), -1);
  for (const input of ["1.001", "NaN", "9999999999999999"]) assert.throws(() => parseCardCents(input));
});

test("el disponible nunca cae bajo cero; la etiqueta muestra el porcentaje real aun sobre el límite", () => {
  const u = cardUsage({debtCents: 31000, limitCents: 30000});
  assert.equal(u.debtCents, 31000); assert.equal(u.availableCents, 0);
  assert.equal(u.usedPercent, 103.3); assert.equal(u.fillPercent, 100); assert.equal(u.overLimitCents, 1000);
  assert.equal(cardUsage({debtCents: -200, limitCents: 500}).availableCents, 500);
  assert.equal(cardUsage({debtCents: 0, limitCents: 500}).usedPercent, 0);
  for (const limitCents of [0,null]) assert.equal(cardUsage({debtCents: 300,limitCents}).usedPercent, null);
});

const cards = [
  {currency:"ARS", debtCents:14850000, limitCents:50000000},
  {currency:"USD", debtCents:12000, limitCents:100000},
];
test("la misma cotización consolida deuda, disponible y límite sin cambiar importes propios", () => {
  const s = summarizeCards(cards, "ARS", "1417.0000");
  assert.equal(s.debtCents, 31854000); assert.equal(s.limitCents, 191700000); assert.equal(s.availableCents,159846000); assert.equal(s.usedPercent,16.6);
  assert.equal(s.native.USD.availableCents,88000); assert.equal(s.count,2); assert.equal(s.estimated,true);
  const usd = summarizeCards(cards, "USD", 1417);
  assert.equal(usd.debtCents,22480); assert.deepEqual(usd.native, s.native);
});

test("sin cotización no presenta un total mixto espurio; limitación se trata por métrica", () => {
  for (const rate of [null, 0, -1, NaN, Infinity, "foo"]) {
    const s = summarizeCards(cards, "ARS", rate);
    assert.equal(s.debtCents,null); assert.equal(s.limitCents,null); assert.equal(s.availableCents,null); assert.equal(s.usedPercent,null);
    assert.equal(s.native.ARS.debtCents,14850000); assert.equal(s.estimated,false);
  }
  const s = summarizeCards([cards[0], {...cards[1],debtCents:0,limitCents:null}],"ARS",null);
  assert.equal(s.debtCents,14850000); assert.equal(s.limitCents,50000000); assert.equal(s.partial,true); assert.equal(s.knownLimits,1);
});

test("sin límites no hay porcentaje y no se mezclan los excedentes y el disponible de otras tarjetas", () => {
  const s = summarizeCards([{currency:"ARS",debtCents:310,limitCents:300},{currency:"ARS",debtCents:1,limitCents:20},{currency:"ARS",debtCents:2,limitCents:null}], "ARS", null);
  assert.equal(s.availableCents,19); assert.equal(s.usedCents,311); assert.equal(s.limitCents,320);
  assert.equal(s.debtCents,313); assert.equal(s.knownLimits,2); assert.equal(s.usedPercent,97.2); assert.equal(s.partial,true);
  assert.equal(summarizeCards([{currency:"ARS",debtCents:100,limitCents:null}], "ARS", null).limitCents,null);
  assert.equal(summarizeCards([], "ARS", null).fillPercent,null);
});

test("la fecha de cierre se incluye en su ciclo; las fechas manuales sin patrón no se inventan", () => {
  assert.deepEqual(statementDatesFor("2026-12-24",24,6),{closeDate:"2026-12-24",dueDate:"2027-01-06"});
  assert.deepEqual(statementDatesFor("2026-12-25",24,6),{closeDate:"2027-01-24",dueDate:"2027-02-06"});
  assert.deepEqual(statementDatesFor("2026-12-24",null,6),{closeDate:null,dueDate:null});
  assert.deepEqual(statementDatesFor("2026-12-24",24,null),{closeDate:"2026-12-24",dueDate:null});
  assert.deepEqual(statementDatesFor("2026-12-24",24,28),{closeDate:"2026-12-24",dueDate:"2026-12-28"});
});

test("febrero, bisiesto y días de calendario sin depender del huso de la máquina", () => {
  assert.deepEqual(statementDatesFor("2027-02-12",31,30),{closeDate:"2027-02-28",dueDate:"2027-03-30"});
  assert.deepEqual(statementDatesFor("2028-02-29",31,31),{closeDate:"2028-02-29",dueDate:"2028-03-31"});
  assert.equal(dayCountdown("2027-01-01","2026-12-31"),1);
  assert.equal(dayCountdown("2027-01-01","2027-01-01"),0);
  assert.equal(dayCountdown("2027-01-01","2027-01-02"),-1);
  assert.equal(dayCountdown(null,"2027-01-02"),null);
  assert.throws(()=>statementDatesFor("2026-02-29",31,15)); assert.throws(()=>statementDatesFor("2026-02-28",32,15));
});

test("pagar el total oficial de 310 cuando la app registró 300 no borra la diferencia de 10 ni crea saldo a favor", () => {
  const fixture = {recordedCents:30000,officialCents:31000,paidCents:31000};
  const paid = statementReconciliation(fixture);
  assert.equal(paid.pendingCents,0); assert.equal(paid.differenceCents,1000); assert.equal(paid.paymentExcessCents,null);
  const explained = statementReconciliation({...fixture,adjustmentCents:1000});
  assert.equal(explained.recordedCents,31000); assert.equal(explained.differenceCents,0); assert.equal(explained.paymentExcessCents,0);
  assert.equal(statementReconciliation({...fixture,adjustmentCents:1000,paidCents:32000}).paymentExcessCents,1000);
  assert.equal(statementReconciliation({...fixture,paidCents:10000}).pendingCents,21000);
  assert.equal(statementReconciliation({...fixture,officialCents:null,paidCents:10000}).pendingCents,20000);
  assert.throws(()=>statementReconciliation({...fixture,paidCents:-1}));
});
