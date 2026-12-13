import assert from "node:assert/strict";
import { test } from "node:test";
import * as h3 from "h3-js";
import { estimate } from "./estimate.js";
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
