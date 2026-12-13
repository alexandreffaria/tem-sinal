import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import * as h3 from "h3-js";
import {
  BODY_LOSS_DB, BUILT_UP, EIRP_DBM, FADE_MARGIN_DB, MANGROVES, PHONE_GAIN_DBI, SHADOW_FADING_DB, TREE_COVER, clutterDb,
  estimate, geoTiff, sectorGainDb, strengthDbm, woodlandGamma,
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

const GRASSLAND = 30;
const cells = new Map(estimate(TILE, SITES, ridge, () => GRASSLAND).map((cell) => [cell.h3, cell.carriers]));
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
  assert.ok(Math.abs(strengthDbm(1000, 700, -Infinity, -3, GRASSLAND) - expected) < 1e-9);
  assert.ok(Math.abs(expected - -79.16) < 0.01);
});

test("woodland costs ITU-R P.833's excess loss, growing with depth to A_m for tropical trees", () => {
  const most = 0.18 * 700 ** 0.752;
  assert.ok(Math.abs(most - 24.8) < 0.1);
  // Equation (1), with γ read from Table 1 at 949 MHz and between its rows at 700 MHz.
  assert.equal(woodlandGamma(949), 0.17);
  assert.ok(woodlandGamma(700) > 0.12 && woodlandGamma(700) < 0.17);
  assert.equal(woodlandGamma(3500), 0.34);
  const at700 = (metres) => clutterDb(TREE_COVER, 1000, 700, metres);
  assert.ok(Math.abs(at700(100) - most * (1 - Math.exp((-100 * woodlandGamma(700)) / most))) < 1e-9);
  assert.ok(Math.abs(at700(15) - 15 * woodlandGamma(700)) < 0.2);
  assert.ok(at700(15) < at700(100) && at700(100) < at700(1000));
  assert.ok(Math.abs(at700(3000) - most) < 1e-6);
  assert.equal(clutterDb(MANGROVES, 5000, 850, 200), clutterDb(TREE_COVER, 1000, 850, 200));
});

test("open land costs nothing", () => {
  for (const open of [20, 30, 40, 60, 80, 90]) assert.equal(clutterDb(open, 1000, 700, 3000), 0);
});

test("buildings cost ITU-R P.2108's median terrestrial clutter loss, capped at 2 km", () => {
  // Equations (3a), (4a) and (5a) at 700 MHz and 2 km, worked by hand: Ll = 23.45, Ls = 39.71.
  assert.ok(Math.abs(clutterDb(BUILT_UP, 2000, 700) - 23.45) < 0.01);
  assert.equal(clutterDb(BUILT_UP, 20_000, 700), clutterDb(BUILT_UP, 2000, 700));
  assert.equal(clutterDb(BUILT_UP, 30, 700), clutterDb(BUILT_UP, 250, 700));
  assert.ok(clutterDb(BUILT_UP, 250, 700) < clutterDb(BUILT_UP, 1000, 700));
  assert.equal(clutterDb(BUILT_UP, 2000, 450), clutterDb(BUILT_UP, 2000, 500));
});

test("a phone in a forest gets less signal than one in the open the same distance away", () => {
  // A made-up forest covering everything south of the tower; the ridge is to the east.
  const north = (metres) => h3.latLngToCell(LAT + metres / ((6_371_000 * Math.PI) / 180), LNG, 11);
  const forest = new Map(estimate(TILE, SITES, ridge, (lat) => (lat < LAT ? TREE_COVER : GRASSLAND))
    .map((cell) => [cell.h3, cell.carriers.Vivo]));
  assert.equal(forest.get(north(3000)), cells.get(north(3000)).Vivo);
  assert.ok((forest.get(north(-3000)) ?? 0) < cells.get(north(-3000)).Vivo);
});

test("a phone at a forest's edge facing the site gets more signal than one deep in it", () => {
  // A made-up forest everything south of the tower, and another starting 2,980 m north of it.
  const metresNorth = (lat) => (lat - LAT) * ((6_371_000 * Math.PI) / 180);
  const north = (metres) => h3.latLngToCell(LAT + metres / ((6_371_000 * Math.PI) / 180), LNG, 11);
  const forest = new Map(estimate(TILE, SITES, ridge, (lat) => (lat < LAT || metresNorth(lat) >= 2980 ? TREE_COVER : GRASSLAND))
    .map((cell) => [cell.h3, cell.carriers.Vivo]));
  assert.ok(forest.get(north(3000)) > (forest.get(north(-3000)) ?? 0));
});

// A made-up 4 by 4 grid of 1-degree pixels from 20° S, 10° W, in four tiles of 2 by 2, each pixel's
// class ten times its row plus its column. The tag values that don't fit in a tag follow the
// directory, and the tiles come last, so cutting the end off cuts the last tile. The tag [omit] is
// left out, and the tag [short] loses its last value.
function geoTiffBytes({ compression = 8, pixels = 4, omit, short } = {}) {
  const tiles = [0, 1, 2, 3].map((t) => {
    const tile = Buffer.from([0, 1, 2, 3].slice(0, pixels).map((p) =>
      (2 * Math.floor(t / 2) + Math.floor(p / 2)) * 10 + 2 * (t % 2) + (p % 2)));
    return compression === 8 ? deflateSync(tile) : tile;
  });
  const size = { 3: 2, 4: 4, 12: 8 };
  const tags = (start) => [[256, 3, [4]], [257, 3, [4]], [258, 3, [8]], [259, 3, [compression]], [277, 3, [1]],
    [322, 3, [2]], [323, 3, [2]], [324, 4, tiles.map((tile) => (start += tile.length) - tile.length)],
    [325, 4, tiles.map((tile) => tile.length)], [33550, 12, [1, 1, 0]], [33922, 12, [0, 0, 0, -10, -16, 0]]]
    .filter(([tag]) => tag !== omit).map(([tag, type, list]) => [tag, type, tag === short ? list.slice(0, -1) : list]);
  const ifd = Buffer.alloc(2 + 12 * tags(0).length + 4);
  const values = tags(0).reduce((sum, [, type, list]) => sum + (list.length * size[type] > 4 ? list.length * size[type] : 0), 0);
  let end = 8 + ifd.length;
  const after = [];
  ifd.writeUInt16LE(tags(0).length, 0);
  tags(end + values).forEach(([tag, type, list], i) => {
    const bytes = Buffer.alloc(list.length * size[type]);
    list.forEach((value, k) => (size[type] === 2 ? bytes.writeUInt16LE(value, 2 * k)
      : size[type] === 4 ? bytes.writeUInt32LE(value, 4 * k) : bytes.writeDoubleLE(value, 8 * k)));
    ifd.writeUInt16LE(tag, 2 + 12 * i);
    ifd.writeUInt16LE(type, 4 + 12 * i);
    ifd.writeUInt32LE(list.length, 6 + 12 * i);
    if (bytes.length <= 4) bytes.copy(ifd, 10 + 12 * i);
    else {
      ifd.writeUInt32LE(end, 10 + 12 * i);
      after.push(bytes);
      end += bytes.length;
    }
  });
  return Buffer.concat([Buffer.from([0x49, 0x49, 42, 0, 8, 0, 0, 0]), ifd, ...after, ...tiles]);
}

/** The reader of [bytes] written to cover.tif in a temp folder, passed to [check]. */
function withGeoTiff(bytes, check) {
  const folder = mkdtempSync(join(tmpdir(), "estimate-"));
  try {
    const path = join(folder, "cover.tif");
    writeFileSync(path, bytes);
    check(() => geoTiff(path));
  } finally {
    rmSync(folder, { recursive: true });
  }
}

test("the land cover is read from a tiled, deflated or undeflated GeoTIFF of one byte per pixel", () => {
  for (const compression of [1, 8]) {
    withGeoTiff(geoTiffBytes({ compression }), (open) => {
      const cover = open();
      assert.equal(cover(-16.5, -9.5), 0);
      assert.equal(cover(-16.5, -6.5), 3);
      assert.equal(cover(-18.5, -8.5), 21);
      assert.equal(cover(-19.5, -6.5), 33);
      assert.throws(() => cover(-20.5, -9.5), /outside it/);
      assert.throws(() => cover(-15.5, -9.5), /outside it/);
    });
  }
});

test("a point on the GeoTIFF's south edge reads its last row", () => {
  withGeoTiff(geoTiffBytes(), (open) => assert.equal(open()(-20, -9.5), 30));
});

test("a GeoTIFF cut short throws, naming the file, instead of reading zeros", () => {
  const bytes = geoTiffBytes({ compression: 1 });
  withGeoTiff(bytes.subarray(0, bytes.length - 1), (open) => {
    const cover = open();
    assert.equal(cover(-16.5, -9.5), 0);
    assert.throws(() => cover(-19.5, -6.5), /cover\.tif: ends before byte/);
  });
  withGeoTiff(bytes.subarray(0, 6), (open) => assert.throws(open, /cover\.tif: ends before byte 8/));
});

test("a tile that inflates to fewer bytes than its pixels throws, naming the file", () => {
  withGeoTiff(geoTiffBytes({ pixels: 3 }), (open) =>
    assert.throws(() => open()(-16.5, -9.5), /cover\.tif: tile 0 is 3 bytes, not 4/));
});

test("a GeoTIFF missing a tag it needs throws, naming the file and the tag", () => {
  for (const tag of [256, 257, 323, 324, 325, 33550, 33922]) {
    withGeoTiff(geoTiffBytes({ omit: tag }), (open) => assert.throws(open, new RegExp(`cover\\.tif: no tag ${tag}$`)));
  }
});

test("a GeoTIFF with fewer tile offsets or byte counts than tiles throws, naming the file and the counts", () => {
  withGeoTiff(geoTiffBytes({ short: 324 }), (open) =>
    assert.throws(open, /cover\.tif: 4 tiles, but 3 offsets and 4 byte counts$/));
  withGeoTiff(geoTiffBytes({ short: 325 }), (open) =>
    assert.throws(open, /cover\.tif: 4 tiles, but 4 offsets and 3 byte counts$/));
});
