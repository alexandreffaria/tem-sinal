// Estimates, offline, which of the map's cells each tower site's signal reaches over the terrain.
// Reads the tower files `towers.js` writes and SRTM elevation tiles in the .hgt format (1 by 1
// degree, 3601 by 3601 heights in metres, from AWS Terrain Tiles' "skadi" folder, gzipped or not),
// and writes, for each map tile given, <tile>.json into the output folder: the cells where some
// carrier is estimated to have signal, each with that carrier's estimated level, 1 to 4.
//   node estimate.js public/towers <hgt folder> public/estimate <tile>...
// An estimate is a guess from geometry and radio figures published for planning (ITU-R, 3GPP), not
// fitted to what phones measured, and it is never mixed with what they measured.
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

/** Assumed heights above the ground: a tower's antenna (ITU-R M.2292, Table 2) and a phone in a hand. */
export const ANTENNA_M = 30;
export const PHONE_M = 1.5;

/**
 * Assumed power of one LTE reference signal resource element leaving a sector along its main beam:
 * ITU-R M.2292 (Table 2, macro rural below 1 GHz) gives 46 dBm in 10 MHz, 600 subcarriers, so
 * about 18 dBm each, plus 15 dBi of antenna gain less 3 dB of feeder loss.
 */
export const EIRP_DBM = 30;

/** The sector antenna's downtilt, its maximum gain and its 3 dB width across: ITU-R M.2292, Table 2. */
const TILT_DEG = 3;
const SECTOR_GAIN_DBI = 15;
const SECTOR_WIDTH_DEG = 65;

/**
 * How far off a sector's axis a phone is assumed to be. Sites have three sectors 120 degrees apart
 * (ITU-R M.2292) in directions the tower files don't give, so the nearest sector's axis is 0 to 60
 * degrees away; this is the median.
 */
const SECTOR_OFFSET_DEG = 30;

/** The phone's antenna gain and the loss of the body holding it: ITU-R M.2292, Table 2. */
export const PHONE_GAIN_DBI = -3;
export const BODY_LOSS_DB = 4;

/**
 * The spread of the path loss around its median from what the terrain model can't see (trees,
 * buildings, the ground's detail): 8 dB, the shadow fading of 3GPP TR 38.901 (Table 7.4.1-1) for
 * a rural macro path out of sight. The terrain is bare, so a path it leaves open may still be
 * blocked.
 */
export const SHADOW_FADING_DB = 8;

/**
 * The margin kept so the estimated level holds in RELIABLE_SHARE (90%) of places, the share the
 * map asks of measured readings to call a cell "signal": 1.2816, the standard normal 90th
 * percentile, times SHADOW_FADING_DB.
 */
export const FADE_MARGIN_DB = 1.2816 * SHADOW_FADING_DB;

/** The sector pattern's parameters for IMT base stations, from ITU-R M.2292 (Table 2). */
const KP = 0.7;
const KH = 0.7;
const KV = 0.3;

/** The pattern's 3 dB width in elevation, from its gain and width across: ITU-R F.1336, equation (3a). */
const ELEVATION_WIDTH_DEG = (31_000 * 10 ** (-0.1 * SECTOR_GAIN_DBI)) / SECTOR_WIDTH_DEG;

/** The pattern's floor relative to its maximum: ITU-R F.1336, equation (2b1). */
const FLOOR_DB = -12 + 10 * Math.log10(1 + 8 * KP) - 15 * Math.log10(180 / ELEVATION_WIDTH_DEG);

/** The pattern's relative gain in azimuth, [x] 3 dB widths off its axis: ITU-R F.1336, equation (2b2). */
function azimuthDb(x) {
  return Math.max(FLOOR_DB, x <= 0.5 ? -12 * x * x : -12 * x ** (2 - KH) - 3 * (1 - 0.5 ** -KH));
}

/** How much of the elevation pattern applies SECTOR_OFFSET_DEG off the axis: ITU-R F.1336, equation (2a2). */
const COMPRESSION = (azimuthDb(SECTOR_OFFSET_DEG / SECTOR_WIDTH_DEG) - azimuthDb(180 / SECTOR_WIDTH_DEG)) /
  (azimuthDb(0) - azimuthDb(180 / SECTOR_WIDTH_DEG));

/** The terms of the pattern's relative gain in elevation: ITU-R F.1336, equation (2b3). */
const ELEVATION_KNEE = Math.sqrt(1 - 0.36 * KV);
const INCLINE = 10 * Math.log10(((180 / ELEVATION_WIDTH_DEG) ** 1.5 * (4 ** -1.5 + KV)) / (1 + 8 * KP)) /
  Math.log10(22.5 / ELEVATION_WIDTH_DEG);
const ELEVATION_STEP = 12 - INCLINE * Math.log10(4) - 10 * Math.log10(4 ** -1.5 + KV);

/** The pattern's relative gain in elevation, [x] 3 dB widths off its axis: ITU-R F.1336, equation (2b3). */
function elevationDb(x) {
  if (x < ELEVATION_KNEE) return -12 * x * x;
  if (x < 4) return -12 + 10 * Math.log10(x ** -1.5 + KV);
  if (x < 90 / ELEVATION_WIDTH_DEG) return -ELEVATION_STEP - INCLINE * Math.log10(x);
  return FLOOR_DB;
}

/**
 * The gain in dB, relative to the main beam, of a sector antenna toward a phone [elevation]
 * degrees above the horizontal at the antenna (negative below it) and SECTOR_OFFSET_DEG off its
 * axis: the peak side-lobe pattern of ITU-R F.1336 (recommends 3.1.1), tilted down TILT_DEG
 * electrically (recommends 3.5, which applies equation (1e) of recommends 2.5).
 */
export function sectorGainDb(elevation) {
  const above = elevation + TILT_DEG;
  const tilted = (90 * above) / (above >= 0 ? 90 + TILT_DEG : 90 - TILT_DEG);
  return azimuthDb(SECTOR_OFFSET_DEG / SECTOR_WIDTH_DEG) + COMPRESSION * elevationDb(Math.abs(tilted) / ELEVATION_WIDTH_DEG);
}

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
 * The reference signal strength in dBm estimated to hold in RELIABLE_SHARE of places at [d] metres
 * on [mhz], [elevation] degrees above the antenna (as `sectorGainDb` takes it), behind an
 * obstruction as `terrain` gives it: the EIRP, the sector's gain toward the phone and the phone's
 * gain, less free-space loss or plane-earth loss past the distance where that is greater, the
 * diffraction loss of the one obstruction, the body loss and the fade margin.
 */
export function strengthDbm(d, mhz, obstruction, elevation) {
  const freeSpace = 20 * Math.log10(d) + 20 * Math.log10(mhz) - 27.55;
  const planeEarth = 40 * Math.log10(d) - 20 * Math.log10(ANTENNA_M * PHONE_M);
  const v = obstruction / Math.sqrt(299.792458 / mhz);
  return EIRP_DBM + sectorGainDb(elevation) + PHONE_GAIN_DBI - Math.max(freeSpace, planeEarth) - diffractionDb(v) -
    BODY_LOSS_DB - FADE_MARGIN_DB;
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
    const antenna = elevation(site.lat, site.lng) + ANTENNA_M;
    const metresEast = Math.cos((site.lat * Math.PI) / 180) * METRES_PER_DEGREE;
    for (let i = 0; i < cells.length; i++) {
      const x = (lngs[i] - site.lng) * metresEast;
      const y = (lats[i] - site.lat) * METRES_PER_DEGREE;
      const d = Math.max(STEP_M, Math.hypot(x, y));
      // Along the main beam and unobstructed is the best a site can do.
      if (operators.every(({ mhz, best }) => levelOf(strengthDbm(d, mhz, -Infinity, -TILT_DEG)) <= best[i])) continue;
      const obstruction = obstructionAt(x, y);
      if (obstruction === undefined) continue;
      const rise = elevation(lats[i], lngs[i]) + PHONE_M - antenna - (d * d) / (2 * EFFECTIVE_RADIUS_M);
      const angle = (Math.atan2(rise, d) * 180) / Math.PI;
      for (const { mhz, best } of operators) best[i] = Math.max(best[i], levelOf(strengthDbm(d, mhz, obstruction, angle)));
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
