import assert from "node:assert/strict";
import { test } from "node:test";
import { carrierLines, carrierNamer, measuredWhen } from "./public/describe.js";
import { opencellid } from "./towers.js";

// As map/towers.js writes carriers.json, cut down.
const NAMES = {
  "72402": "TIM", "72405": "Claro", "72406": "Vivo", "72410": "Vivo",
  "23415": "Vodafone UK", "26202": "Vodafone (Alemanha)", "73003": "Claro (Chile)", "310410": "AT&T (Estados Unidos)",
};

const figures = (serviceN, emergencyN, noServiceN, median = -100) =>
  ({ best: median, median, tech: "LTE", serviceN, emergencyN, noServiceN });

test("a public cell's carriers read as name and verdict, best first", () => {
  const cell = {
    carriers: { "72405": figures(0, 0, 10), "72406": figures(10, 0, 0), "72402": figures(0, 10, 0), "72499": figures(10, 0, 0, null) },
  };
  assert.deepEqual(carrierLines(cell, false, carrierNamer(NAMES)).map(({ name, verdict }) => `${name}: ${verdict.pt} · ${verdict.en}`), [
    "Vivo: Sinal bom · Good signal",
    "Operadora 724-99: Tem sinal · Has signal",
    "TIM: Só chamadas de emergência · Emergency calls only",
    "Claro: Sem sinal · No signal",
  ]);
});

test("an overview cell says when only part of the area has its verdict", () => {
  const cell = { carriers: { "72406": [2, 0, 3, 0, 0, 2, 0, 0], "72405": [0, 4, 0, 0, 0, 0, 0, 0], "72402": [0, 0, 5, 0, 0, 0, 0, 0] } };
  assert.deepEqual(carrierLines(cell, true, carrierNamer(NAMES)).map(({ name, verdict }) => `${name}: ${verdict.pt} · ${verdict.en}`), [
    "Vivo: Sinal médio em parte da área · Fair signal in part of the area",
    "Claro: Só chamadas de emergência · Emergency calls only",
    "TIM: Sem sinal · No signal",
  ]);
});

test("carriers in any country are named without their codes", () => {
  const carrierName = carrierNamer(NAMES);
  assert.equal(carrierName("72410"), "Vivo");
  assert.equal(carrierName("23415"), "Vodafone UK");
  assert.equal(carrierName("26202"), "Vodafone (Alemanha)");
  assert.equal(carrierName("73003"), "Claro (Chile)");
  assert.equal(carrierName("310410"), "AT&T (Estados Unidos)");
});

test("a carrier not listed is named by its code, as its OpenCelliD towers are", () => {
  const carrierName = carrierNamer(NAMES);
  assert.equal(carrierName("73404"), "Operadora 734-4");
  assert.equal(carrierName("310260"), "Operadora 310-260");
  const cell = { carriers: { "73404": figures(10, 0, 0), "90188": figures(10, 0, 0), "72406": figures(10, 0, 0) } };
  assert.deepEqual(carrierLines(cell, false, carrierName).map(({ name }) => name), ["Operadora 734-4", "Operadora 901-88", "Vivo"]);
  assert.equal(carrierNamer({})("72406"), "Operadora 724-6");

  // A made-up cell in OpenCelliD's columns (radio,mcc,net,area,cell,unit,lon,lat,...).
  const towers = opencellid(Object.entries(NAMES));
  towers.add("UMTS,734,04,1,1,0,-69.5,-12.5,1000,5,1,1700000000,1700000000,0");
  const [site] = towers.sites();
  assert.deepEqual(site.operators.map(({ name }) => name), [carrierName("73404")]);
});

test("the measured month reads as words in both languages", () => {
  const today = new Date(2026, 11, 13);
  assert.deepEqual(measuredWhen("2026-12", today), { pt: "Medido este mês", en: "Measured this month" });
  assert.deepEqual(measuredWhen("2026-10", today), { pt: "Medido em outubro de 2026", en: "Measured in October 2026" });
  assert.deepEqual(measuredWhen("2025-12", today), { pt: "Medido em dezembro de 2025", en: "Measured in December 2025" });
});
