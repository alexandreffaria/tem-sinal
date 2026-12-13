// Estimates, offline, which of the map's cells each tower site's signal reaches over the terrain.
// Reads the tower files `towers.js` writes and SRTM elevation tiles in the .hgt format (1 by 1
// degree, 3601 by 3601 heights in metres, from AWS Terrain Tiles' "skadi" folder, gzipped or not),
// and writes, for each map tile given, <tile>.json into the output folder: the cells where some
// carrier is estimated to have signal, each with that carrier's estimated level, 1 to 4.
//   node estimate.js public/towers <hgt folder> public/estimate <tile>...
// An estimate is a guess from geometry and assumed radio figures; it is never mixed with what
// phones measured.
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import * as h3 from "h3-js";
import { LEVEL_THRESHOLDS } from "./public/label.js";

/** The resolution of the map's cells: CELL_RESOLUTION in functions/src/aggregate.ts. */
const CELL_RESOLUTION = 11;

/** Metres per degree of latitude on a sphere of the Earth's mean radius. */
const METRES_PER_DEGREE = (6_371_000 * Math.PI) / 180;

/** The Earth's effective radius for radio paths in a standard atmosphere: 4/3 of the real one. */
const EFFECTIVE_RADIUS_M = (4 / 3) * 6_371_000;

/** Assumed heights above the ground: a tower's antenna and a phone in a hand. */
export const ANTENNA_M = 30;
export const PHONE_M = 1.5;

/**
 * Assumed power of one LTE reference signal resource element leaving a macro sector, antenna gain
 * included: 46 dBm over the 1,200 subcarriers of 20 MHz is about 15 dBm each, plus about 17 dBi of
 * gain less 2 dB of cable.
 */
export const EIRP_DBM = 30;

/** No site is estimated to reach farther than this, whatever the model says. */
export const MAX_RANGE_M = 30_000;

/** The spacing of the terrain profile: about one SRTM 1 arc-second sample. */
const STEP_M = 30;

/** The number of directions each site's terrain is sampled in. */
const RAYS = 2048;

/** Metres east and north of [lat0], [lng0] to [lat], [lng], on a plane: close enough within MAX_RANGE_M. */
function offset(lat0, lng0, lat, lng) {
  return [(lng - lng0) * Math.cos((lat0 * Math.PI) / 180) * METRES_PER_DEGREE, (lat - lat0) * METRES_PER_DEGREE];
}

/**
 * The terrain around [site] out to [range] metres, from [elevation] (lat, lng to metres), as a
 * function of a phone [x] metres east and [y] north of the site: the obstruction of the path to
 * it, or undefined past the range. The obstruction is the height h of the highest horizon between
 * them (the point of greatest elevation angle seen from the antenna, with the Earth's bulge) above
 * the straight path, as h·sqrt(2d / (d1·d2)): the knife-edge parameter v times sqrt(wavelength),
 * -Infinity where nothing stands between them. The terrain is sampled every STEP_M along RAYS
 * directions, each the first time a phone in it asks.
 */
export function terrain(site, elevation, range = MAX_RANGE_M) {
  const steps = Math.floor(range / STEP_M);
  const antenna = elevation(site.lat, site.lng) + ANTENNA_M;
  const degreesEast = 1 / (Math.cos((site.lat * Math.PI) / 180) * METRES_PER_DEGREE);
  const rays = new Array(RAYS);
  const sample = (ray) => {
    const obstruction = new Float32Array(steps);
    const azimuth = (2 * Math.PI * ray) / RAYS;
    const north = (Math.cos(azimuth) * STEP_M) / METRES_PER_DEGREE;
    const east = Math.sin(azimuth) * STEP_M * degreesEast;
    let horizonSlope = -Infinity;
    let horizonM = 0;
    for (let k = 1; k <= steps; k++) {
      const d = k * STEP_M;
      const ground = elevation(site.lat + north * k, site.lng + east * k) - (d * d) / (2 * EFFECTIVE_RADIUS_M);
      const toPhone = (ground + PHONE_M - antenna) / d;
      obstruction[k - 1] = horizonSlope === -Infinity
        ? -Infinity
        : (horizonSlope - toPhone) * horizonM * Math.sqrt((2 * d) / (horizonM * (d - horizonM)));
      const toGround = (ground - antenna) / d;
      if (toGround > horizonSlope) {
        horizonSlope = toGround;
        horizonM = d;
      }
    }
    return obstruction;
  };
  return (x, y) => {
    const k = Math.max(1, Math.round(Math.hypot(x, y) / STEP_M));
    if (k > steps) return undefined;
    const ray = (Math.round((Math.atan2(x, y) / (2 * Math.PI)) * RAYS) + RAYS) % RAYS;
    return (rays[ray] ??= sample(ray))[k - 1];
  };
}

/** Knife-edge diffraction loss in dB for parameter [v] (ITU-R P.526). */
export function diffractionDb(v) {
  return v > -0.78 ? 6.9 + 20 * Math.log10(Math.sqrt((v - 0.1) ** 2 + 1) + v - 0.1) : 0;
}

/**
 * The estimated reference signal strength in dBm at [d] metres on [mhz] behind an obstruction as
 * `terrain` gives it: free-space loss, or plane-earth loss past the distance where that is
 * greater, plus the diffraction loss of the one obstruction.
 */
export function strengthDbm(d, mhz, obstruction) {
  const freeSpace = 20 * Math.log10(d) + 20 * Math.log10(mhz) - 27.55;
  const planeEarth = 40 * Math.log10(d) - 20 * Math.log10(ANTENNA_M * PHONE_M);
  const v = obstruction / Math.sqrt(299.792458 / mhz);
  return EIRP_DBM - Math.max(freeSpace, planeEarth) - diffractionDb(v);
}

/** The Android level, 0 to 4, of an LTE reference signal of [dbm]. */
export function levelOf(dbm) {
  let level = 0;
  for (const threshold of LEVEL_THRESHOLDS.LTE) if (dbm >= threshold) level++;
  return level;
}

/**
 * The estimated cells of map tile [tile] from [sites] (as `towers.js` writes them) over
 * [elevation]: each cell where some operator reaches level 1 or more, with each such operator's
 * best level from any site. An operator is estimated on the lowest band it licenses at a site,
 * the one that reaches farthest; one with no band listed is left out.
 */
export function estimate(tile, sites, elevation) {
  const cells = h3.cellToChildren(tile, CELL_RESOLUTION);
  const lats = new Float64Array(cells.length);
  const lngs = new Float64Array(cells.length);
  cells.forEach((cell, i) => ([lats[i], lngs[i]] = h3.cellToLatLng(cell)));
  const [lat0, lng0] = h3.cellToLatLng(tile);
  const tileRadius = Math.max(...h3.cellToBoundary(tile).map(([lat, lng]) => Math.hypot(...offset(lat0, lng0, lat, lng))));
  // The best level so far of each operator in each cell. Nearer sites go first, so a farther site
  // that couldn't beat them even unobstructed is skipped in a cell without sampling its terrain.
  const levels = new Map();
  const near = sites
    .map((site) => ({ site, fromCentre: Math.hypot(...offset(lat0, lng0, site.lat, site.lng)) }))
    .filter(({ fromCentre }) => fromCentre <= MAX_RANGE_M + tileRadius)
    .sort((a, b) => a.fromCentre - b.fromCentre);
  for (const { site, fromCentre } of near) {
    const operators = site.operators
      .filter((operator) => operator.bands.length > 0)
      .map((operator) => {
        if (!levels.has(operator.name)) levels.set(operator.name, new Uint8Array(cells.length));
        return { mhz: Math.min(...operator.bands), best: levels.get(operator.name) };
      });
    if (operators.length === 0) continue;
    const obstructionAt = terrain(site, elevation, Math.min(MAX_RANGE_M, fromCentre + tileRadius));
    const metresEast = Math.cos((site.lat * Math.PI) / 180) * METRES_PER_DEGREE;
    for (let i = 0; i < cells.length; i++) {
      const x = (lngs[i] - site.lng) * metresEast;
      const y = (lats[i] - site.lat) * METRES_PER_DEGREE;
      const d = Math.max(STEP_M, Math.hypot(x, y));
      if (operators.every(({ mhz, best }) => levelOf(strengthDbm(d, mhz, -Infinity)) <= best[i])) continue;
      const obstruction = obstructionAt(x, y);
      if (obstruction === undefined) continue;
      for (const { mhz, best } of operators) best[i] = Math.max(best[i], levelOf(strengthDbm(d, mhz, obstruction)));
    }
  }
  const out = [];
  cells.forEach((cell, i) => {
    const carriers = {};
    for (const [name, best] of levels) if (best[i] > 0) carriers[name] = best[i];
    if (Object.keys(carriers).length > 0) out.push({ h3: cell, carriers });
  });
  return out;
}

/** Heights from the .hgt files in [folder] (named like S23W044.hgt or .hgt.gz), loaded as needed. */
function hgtElevation(folder) {
  const grids = new Map();
  return (lat, lng) => {
    const south = Math.floor(lat);
    const west = Math.floor(lng);
    let grid = grids.get(south * 1000 + west);
    if (grid === undefined) {
      const name = `${south < 0 ? "S" : "N"}${String(Math.abs(south)).padStart(2, "0")}` +
        `${west < 0 ? "W" : "E"}${String(Math.abs(west)).padStart(3, "0")}.hgt`;
      const file = [join(folder, name), join(folder, `${name}.gz`)].find((path) => existsSync(path));
      if (!file) throw new Error(`no elevation for ${name}: fetch https://s3.amazonaws.com/elevation-tiles-prod/skadi/${name.slice(0, 3)}/${name}.gz`);
      const bytes = file.endsWith(".gz") ? gunzipSync(readFileSync(file)) : readFileSync(file);
      grid = new Int16Array(bytes.length / 2);
      for (let i = 0; i < grid.length; i++) grid[i] = bytes.readInt16BE(2 * i);
      grids.set(south * 1000 + west, grid);
    }
    const size = Math.round(Math.sqrt(grid.length));
    const row = Math.round((south + 1 - lat) * (size - 1));
    const column = Math.round((lng - west) * (size - 1));
    const height = grid[row * size + column];
    // SRTM marks a void with -32768; AWS's tiles are filled, so one left is taken as sea level.
    return height === -32768 ? 0 : height;
  };
}

/** The sites in the tower files of [folder] that are near enough to [tile] to reach it. */
function sitesAround(folder, tile) {
  return h3.gridDisk(tile, 3).flatMap((near) => {
    const file = join(folder, `${near}.json`);
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  });
}

async function main(towers, hgt, out, ...tiles) {
  const elevation = hgtElevation(hgt);
  await mkdir(out, { recursive: true });
  for (const tile of tiles) {
    const started = Date.now();
    const sites = sitesAround(towers, tile);
    const json = JSON.stringify(estimate(tile, sites, elevation));
    await writeFile(join(out, `${tile}.json`), json);
    console.log(`${tile}: ${sites.length} sites read, ${Buffer.byteLength(json)} bytes, ${Math.round((Date.now() - started) / 1000)} s`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(...process.argv.slice(2));
