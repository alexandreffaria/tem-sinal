import assert from "node:assert/strict";
import { test } from "node:test";
import * as h3 from "h3-js";
import {
  BODY_LOSS_DB, EIRP_DBM, FADE_MARGIN_DB, PHONE_GAIN_DBI, SHADOW_FADING_DB, estimate, sectorGainDb, strengthDbm,
} from "./estimate.js";
import { RELIABLE_SHARE } from "./public/label.js";
import { TILE_RESOLUTION } from "./public/tiles.js";

// A made-up place: one tile, a tower at its centre on flat ground at sea level, and a ridge 1,000 m
// high running north to south between 1.8 and 2.2 km east of the tower.
const TILE = h3.latLngToCell(-15, -47, TILE_RESOLUTION);
const [LAT, LNG] = h3.cellToLatLng(TILE);
const METRES_EAST = (6_371_000 * Math.PI) / 180 * Math.cos((LAT * Math.PI) / 180);
const east = (metres) => LNG + metres / METRES_EAST;
const ridge = (lat, lng) => {
  const metres = (lng - LNG) * METRES_EAST;
  return metres >= 1800 && metres <= 2200 ? 1000 : 0;
};
const SITES = [{ lat: LAT, lng: LNG, source: "Anatel", operators: [
  { name: "Vivo", generations: ["4G"], bands: [700, 1800] },
  { name: "Made-up", generations: ["2G"], bands: [] },
] }];

const cells = new Map(estimate(TILE, SITES, ridge).map((cell) => [cell.h3, cell.carriers]));
const at = (lng) => cells.get(h3.latLngToCell(LAT, lng, 11));

test("the valley behind the ridge gets no estimated signal", () => {
  assert.equal(at(east(6000)), undefined);
});

test("the same distance with nothing in the way gets signal", () => {
  assert.ok(at(east(-6000)).Vivo >= 1);
});

test("the slope in front of the ridge gets strong signal", () => {
  assert.equal(at(east(1000)).Vivo, 4);
});

test("an operator with no band listed is left out", () => {
  assert.ok([...cells.values()].every((carriers) => !("Made-up" in carriers)));
});

test("a sector is strongest along its beam, 3 degrees down, and weaker above and below it", () => {
  // 30 degrees off the sector's axis, along the beam: 12·(30/65)² dB down (ITU-R F.1336).
  assert.ok(Math.abs(sectorGainDb(-3) + 12 * (30 / 65) ** 2) < 0.01);
  assert.ok(sectorGainDb(-3) > sectorGainDb(0));
  assert.ok(sectorGainDb(0) > sectorGainDb(20));
  assert.ok(sectorGainDb(-3) > sectorGainDb(-30));
  assert.ok(sectorGainDb(-90) < -19);
});

test("the phone's gain and the body cost 7 dB", () => {
  assert.equal(BODY_LOSS_DB - PHONE_GAIN_DBI, 7);
});

test("the fade margin is what a normal spread of SHADOW_FADING_DB exceeds in 10% of places", () => {
  // The share of a standard normal below -FADE_MARGIN_DB / SHADOW_FADING_DB, by the midpoint rule.
  const z = FADE_MARGIN_DB / SHADOW_FADING_DB;
  let below = 0;
  for (let t = -10; t < -z; t += 0.001) below += (Math.exp(-((t + 0.0005) ** 2) / 2) / Math.sqrt(2 * Math.PI)) * 0.001;
  assert.ok(Math.abs(below - (1 - RELIABLE_SHARE)) < 0.001);
});

test("the strength 1 km away in the open counts every loss once", () => {
  const freeSpace = 20 * Math.log10(1000) + 20 * Math.log10(700) - 27.55;
  const expected = EIRP_DBM + sectorGainDb(-3) + PHONE_GAIN_DBI - freeSpace - BODY_LOSS_DB - FADE_MARGIN_DB;
  assert.ok(Math.abs(strengthDbm(1000, 700, -Infinity, -3) - expected) < 1e-9);
  assert.ok(Math.abs(expected - -79.16) < 0.01);
});
