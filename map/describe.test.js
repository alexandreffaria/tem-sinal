import assert from "node:assert/strict";
import { test } from "node:test";
import { carrierLines, carrierName, measuredWhen } from "./public/describe.js";

const figures = (serviceN, emergencyN, noServiceN, median = -100) =>
  ({ best: median, median, tech: "LTE", serviceN, emergencyN, noServiceN });

test("a public cell's carriers read as name and verdict, best first", () => {
  const cell = {
    carriers: { "72405": figures(0, 0, 10), "72406": figures(10, 0, 0), "72402": figures(0, 10, 0), "72499": figures(10, 0, 0, null) },
  };
  assert.deepEqual(carrierLines(cell, false).map(({ name, verdict }) => `${name}: ${verdict}`), [
    "Vivo: Sinal bom",
    "Outra operadora: Tem sinal",
    "TIM: Só chamadas de emergência",
    "Claro: Sem sinal",
  ]);
});

test("an overview cell says when only part of the area has its verdict", () => {
  const cell = { carriers: { "72406": [2, 0, 3, 0, 0, 2, 0, 0], "72405": [0, 4, 0, 0, 0, 0, 0, 0], "72402": [0, 0, 5, 0, 0, 0, 0, 0] } };
  assert.deepEqual(carrierLines(cell, true).map(({ name, verdict }) => `${name}: ${verdict}`), [
    "Vivo: Sinal médio em parte da área",
    "Claro: Só chamadas de emergência",
    "TIM: Sem sinal",
  ]);
});

test("carriers are named without their codes", () => {
  assert.equal(carrierName("72410"), "Vivo");
  assert.equal(carrierName("72499"), "Outra operadora");
});

test("the measured month reads as words", () => {
  const today = new Date(2026, 11, 13);
  assert.equal(measuredWhen("2026-12", today), "Medido este mês");
  assert.equal(measuredWhen("2026-10", today), "Medido em outubro de 2026");
  assert.equal(measuredWhen("2025-12", today), "Medido em dezembro de 2025");
});
