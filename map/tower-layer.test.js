import assert from "node:assert/strict";
import { test } from "node:test";
import { carrierChoices, siteKey, towerFeatures, towerLines } from "./public/towers.js";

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
  assert.deepEqual(carrierChoices(["72405", "72402"], [shared, timOnly], name), [
    ["72405", "Claro"], ["72402", "TIM"], ["Vivo", "Vivo"],
  ]);
  assert.deepEqual(towerFeatures([shared, timOnly], "Vivo").features.map((f) => f.properties.key), [siteKey(shared)]);
  assert.deepEqual(carrierChoices([], [timOnly], name), [["TIM", "TIM"]]);
});
