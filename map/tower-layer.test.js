import assert from "node:assert/strict";
import { test } from "node:test";
import { carrierChoice, carrierChoices, siteKey, towerFeatures, towerLines } from "./public/towers.js";

// Made-up sites.
const shared = {
  lat: -15.1, lng: -47.5,
  operators: [
    { name: "Claro", generations: ["3G", "4G"], bands: [850, 2600] },
    { name: "Vivo", generations: ["2G", "4G", "5G"], bands: [900, 700, 3500] },
  ],
};
const timOnly = { lat: -15.2, lng: -47.6, operators: [{ name: "TIM", generations: ["4G"], bands: [1800] }] };

test("a carrier choice shows only the towers where that carrier is licensed", () => {
  const keys = (carrier) => towerFeatures([shared, timOnly], carrier).features.map((f) => f.properties.key);
  assert.deepEqual(keys("Vivo"), [siteKey(shared)]);
  assert.deepEqual(keys("TIM"), [siteKey(timOnly)]);
  assert.deepEqual(keys("Oi"), []);
  assert.deepEqual(towerFeatures([timOnly], "TIM").features[0].geometry.coordinates, [-47.6, -15.2]);
});

test("a tower lists the chosen carrier first, with its generations in words", () => {
  assert.deepEqual(towerLines(shared, "Vivo"), [
    { name: "Vivo", generations: "2G, 4G e 5G" },
    { name: "Claro", generations: "3G e 4G" },
  ]);
  assert.deepEqual(towerLines(timOnly, "Vivo"), [{ name: "TIM", generations: "4G" }]);
});

test("a carrier with towers and no measured cells is a choice, by its name, and shows its towers", () => {
  const names = { 72402: "TIM", 72405: "Claro" };
  const name = (plmn) => names[plmn];
  assert.deepEqual(carrierChoices(["72405", "72402"], [shared, timOnly], name, null), [
    ["72405", "Claro"], ["72402", "TIM"], ["Vivo", "Vivo"],
  ]);
  assert.deepEqual(towerFeatures([shared, timOnly], "Vivo").features.map((f) => f.properties.key), [siteKey(shared)]);
  assert.deepEqual(carrierChoices([], [timOnly], name, null), [["TIM", "TIM"]]);
});

test("the menu starts on a measured carrier, and on one with only towers when nothing is measured", () => {
  const names = { 72405: "Claro" };
  const name = (plmn) => names[plmn];
  const choices = carrierChoices(["72405"], [timOnly], name, null);
  assert.equal(carrierChoice(choices, new Set(["72405"]), null, false), "72405");
  assert.equal(carrierChoice(carrierChoices([], [timOnly], name, null), new Set(), null, false), "TIM");
  // A carrier with only towers shown before any cell loaded gives way to a measured one.
  assert.equal(carrierChoice(choices, new Set(["72405"]), "TIM", false), "72405");
  assert.equal(carrierChoice(choices, new Set(["72405"]), "TIM", true), "TIM");
});

test("a chosen carrier with only towers stays chosen once its cells are measured", () => {
  const names = { 72405: "Claro", 72406: "Vivo" };
  const name = (plmn) => names[plmn];
  const plmns = new Set(["72405", "72406"]);
  const choices = carrierChoices(plmns, [shared, timOnly], name, null);
  assert.equal(carrierChoice(choices, plmns, "Vivo", true), "72406");
  assert.equal(carrierChoice(choices, plmns, "72405", false), "72405");
});

test("the menu offers the tower operators in view, and keeps the chosen one when its towers leave", () => {
  const names = { 72405: "Claro" };
  const name = (plmn) => names[plmn];
  // In view: the shared site only; TIM's site is out of view.
  assert.deepEqual(carrierChoices(["72405"], [shared], name, null), [["72405", "Claro"], ["Vivo", "Vivo"]]);
  // TIM was chosen while its towers were in view.
  const choices = carrierChoices(["72405"], [shared], name, "TIM");
  assert.deepEqual(choices, [["72405", "Claro"], ["TIM", "TIM"], ["Vivo", "Vivo"]]);
  assert.equal(carrierChoice(choices, new Set(["72405"]), "TIM", true), "TIM");
  // A kept measured PLMN, or a kept name a measured carrier has, isn't offered twice.
  assert.deepEqual(carrierChoices(["72405"], [], name, "72405"), [["72405", "Claro"]]);
  assert.deepEqual(carrierChoices(["72405"], [], name, "Claro"), [["72405", "Claro"]]);
});
