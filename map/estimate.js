// Estimates, offline, which of the map's cells each tower site's signal reaches over the terrain.
// Reads the tower files `towers.js` writes, SRTM elevation tiles in the .hgt format (1 by 1
// degree, 3601 by 3601 heights in metres, from AWS Terrain Tiles' "skadi" folder, gzipped or not)
// and ESA WorldCover land-cover tiles (3 by 3 degrees, 10 m, GeoTIFF), and writes, for each map
// tile given, <tile>.json into the output folder: the cells where some carrier is estimated to
// have signal, each with that carrier's estimated level, 1 to 4.
//   node estimate.js public/towers <hgt folder> <worldcover folder> public/estimate <tile>...
// An estimate is a guess from geometry and radio figures published for planning (ITU-R, 3GPP), not
// fitted to what phones measured, and it is never mixed with what they measured.
import { existsSync, openSync, readFileSync, readSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, inflateSync } from "node:zlib";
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

/** The ESA WorldCover classes that cost a clutter loss at the phone; every other class is open land. */
export const TREE_COVER = 10;
export const BUILT_UP = 50;
export const MANGROVES = 95;

/**
 * The most woodland adds to the loss of a phone inside it, A_m = A1·f^α with f in MHz: ITU-R P.833
 * (section 2.1, equation (2)), from measurements among tropical trees in Rio de Janeiro from 900 to
 * 1800 MHz, so the loss at 700 MHz and below is extrapolated.
 */
const WOODLAND_A1_DB = 0.18;
const WOODLAND_ALPHA = 0.752;

/**
 * The specific attenuation γ of woodland in dB per metre, by frequency in MHz: ITU-R P.833-10
 * (09/2021), section 2.1, Table 1, measured in mixed forest near St. Petersburg, in slant
 * polarization from 466 MHz up. P.833 gives no γ for the tropical trees A_m comes from, and its
 * Figure 2 gives typical values only as curves.
 */
const WOODLAND_GAMMA = [[105.9, 0.04], [466.475, 0.12], [949, 0.17], [1852.2, 0.3], [2117.5, 0.34]];

/** γ on [mhz]: WOODLAND_GAMMA interpolated linearly in the logarithm of frequency, and its end rows beyond them. */
export function woodlandGamma(mhz) {
  const above = WOODLAND_GAMMA.findIndex(([f]) => f >= mhz);
  if (above === 0) return WOODLAND_GAMMA[0][1];
  if (above === -1) return WOODLAND_GAMMA.at(-1)[1];
  const [[f0, g0], [f1, g1]] = [WOODLAND_GAMMA[above - 1], WOODLAND_GAMMA[above]];
  return g0 + ((g1 - g0) * Math.log(mhz / f0)) / Math.log(f1 / f0);
}

/** Whether WorldCover class [cover] is woodland: tree cover or mangroves. */
const isWoodland = (cover) => cover === TREE_COVER || cover === MANGROVES;

/**
 * The median loss of a phone among buildings [d] metres from the site on [mhz]: ITU-R P.2108-1
 * (09/2021; section 3.2, equations (3a), (4a) and (5a), numbered as in that version) at 50% of
 * locations, as FADE_MARGIN_DB covers the spread. The distance is held between the model's shortest
 * path, 0.25 km, and 2 km, where equation (6) caps the loss, and the frequency at the model's
 * lowest, 0.5 GHz, or above.
 */
function builtUpDb(d, mhz) {
  const ghz = Math.max(0.5, mhz / 1000);
  const km = Math.min(2, Math.max(0.25, d / 1000));
  const long = -2 * Math.log10(10 ** (-5 * Math.log10(ghz) - 12.5) + 10 ** -16.5);
  const short = 32.98 + 23.9 * Math.log10(km) + 3 * Math.log10(ghz);
  return -5 * Math.log10(10 ** (-0.2 * long) + 10 ** (-0.2 * short));
}

/**
 * The clutter loss in dB of a phone on land of WorldCover class [cover], [d] metres from the site
 * on [mhz], with the last [woodlandM] metres of the path to it in woodland: in woodland, the
 * excess loss of ITU-R P.833, section 2.1, equation (1), A_m·(1 − exp(−woodlandM·γ/A_m)).
 */
export function clutterDb(cover, d, mhz, woodlandM) {
  if (isWoodland(cover)) {
    const most = WOODLAND_A1_DB * mhz ** WOODLAND_ALPHA;
    return most * (1 - Math.exp((-woodlandM * woodlandGamma(mhz)) / most));
  }
  if (cover === BUILT_UP) return builtUpDb(d, mhz);
  return 0;
}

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
 * The terrain around [site] out to [range] metres, from [elevation] (lat, lng to metres) and
 * [cover] (lat, lng to a WorldCover class), as a function of a phone [x] metres east and [y] north
 * of the site: the path to it, or undefined past the range. The path's obstruction is the height h
 * of the highest horizon between them (the point of greatest elevation angle seen from the
 * antenna, with the Earth's bulge) above the straight path, as h·sqrt(2d / (d1·d2)): the knife-edge
 * parameter v times sqrt(wavelength), -Infinity where nothing stands between them. Its woodlandM is
 * the length of the path just before the phone that lies in woodland, the woodland's edge taken
 * halfway between the samples on either side of it, so at least STEP_M / 2. The terrain is
 * sampled every STEP_M along RAYS directions, each the first time a phone in it asks.
 */
export function terrain(site, elevation, cover, range = MAX_RANGE_M) {
  const steps = Math.floor(range / STEP_M);
  const antenna = elevation(site.lat, site.lng) + ANTENNA_M;
  const degreesEast = 1 / (Math.cos((site.lat * Math.PI) / 180) * METRES_PER_DEGREE);
  const rays = new Array(RAYS);
  const sample = (ray) => {
    const obstruction = new Float32Array(steps);
    // The number of samples in woodland in a row, ending at each one.
    const woodland = new Uint16Array(steps);
    const azimuth = (2 * Math.PI * ray) / RAYS;
    const north = (Math.cos(azimuth) * STEP_M) / METRES_PER_DEGREE;
    const east = Math.sin(azimuth) * STEP_M * degreesEast;
    let horizonSlope = -Infinity;
    let horizonM = 0;
    for (let k = 1; k <= steps; k++) {
      const d = k * STEP_M;
      const [lat, lng] = [site.lat + north * k, site.lng + east * k];
      woodland[k - 1] = isWoodland(cover(lat, lng)) ? (k > 1 ? woodland[k - 2] : 0) + 1 : 0;
      const ground = elevation(lat, lng) - (d * d) / (2 * EFFECTIVE_RADIUS_M);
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
    return { obstruction, woodland };
  };
  return (x, y) => {
    const k = Math.max(1, Math.round(Math.hypot(x, y) / STEP_M));
    if (k > steps) return undefined;
    const ray = (Math.round((Math.atan2(x, y) / (2 * Math.PI)) * RAYS) + RAYS) % RAYS;
    const { obstruction, woodland } = (rays[ray] ??= sample(ray));
    return { obstruction: obstruction[k - 1], woodlandM: ((k > 1 ? woodland[k - 2] : 0) + 0.5) * STEP_M };
  };
}

/** Knife-edge diffraction loss in dB for parameter [v] (ITU-R P.526). */
export function diffractionDb(v) {
  return v > -0.78 ? 6.9 + 20 * Math.log10(Math.sqrt((v - 0.1) ** 2 + 1) + v - 0.1) : 0;
}

/**
 * The reference signal strength in dBm estimated to hold in RELIABLE_SHARE of places at [d] metres
 * on [mhz], [elevation] degrees above the antenna (as `sectorGainDb` takes it), behind an
 * obstruction as `terrain` gives it, on land of WorldCover class [cover], the last [woodlandM]
 * metres of the path in woodland: the EIRP, the sector's gain toward the phone and the phone's
 * gain, less free-space loss or plane-earth loss past the distance where that is greater, the
 * diffraction loss of the one obstruction, the clutter loss, the body loss and the fade margin.
 */
export function strengthDbm(d, mhz, obstruction, elevation, cover, woodlandM) {
  const freeSpace = 20 * Math.log10(d) + 20 * Math.log10(mhz) - 27.55;
  const planeEarth = 40 * Math.log10(d) - 20 * Math.log10(ANTENNA_M * PHONE_M);
  const v = obstruction / Math.sqrt(299.792458 / mhz);
  return EIRP_DBM + sectorGainDb(elevation) + PHONE_GAIN_DBI - Math.max(freeSpace, planeEarth) - diffractionDb(v) -
    clutterDb(cover, d, mhz, woodlandM) - BODY_LOSS_DB - FADE_MARGIN_DB;
}

/** The Android level, 0 to 4, of an LTE reference signal of [dbm]. */
export function levelOf(dbm) {
  let level = 0;
  for (const threshold of LEVEL_THRESHOLDS.LTE) if (dbm >= threshold) level++;
  return level;
}

/**
 * The estimated cells of map tile [tile] from [sites] (as `towers.js` writes them) over
 * [elevation] (lat, lng to metres) and [cover] (lat, lng to a WorldCover class): each cell where some operator reaches level 1 or more, with each such operator's
 * best level from any site. An operator is estimated on the lowest band it licenses at a site,
 * the one that reaches farthest; one with no band listed is left out.
 */
export function estimate(tile, sites, elevation, cover) {
  const cells = h3.cellToChildren(tile, CELL_RESOLUTION);
  const lats = new Float64Array(cells.length);
  const lngs = new Float64Array(cells.length);
  const covers = new Uint8Array(cells.length);
  cells.forEach((cell, i) => {
    [lats[i], lngs[i]] = h3.cellToLatLng(cell);
    covers[i] = cover(lats[i], lngs[i]);
  });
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
    const pathTo = terrain(site, elevation, cover, Math.min(MAX_RANGE_M, fromCentre + tileRadius));
    const antenna = elevation(site.lat, site.lng) + ANTENNA_M;
    const metresEast = Math.cos((site.lat * Math.PI) / 180) * METRES_PER_DEGREE;
    for (let i = 0; i < cells.length; i++) {
      const x = (lngs[i] - site.lng) * metresEast;
      const y = (lats[i] - site.lat) * METRES_PER_DEGREE;
      const d = Math.max(STEP_M, Math.hypot(x, y));
      // Along the main beam, unobstructed and at a woodland's edge is the best a site can do.
      if (operators.every(({ mhz, best }) =>
        levelOf(strengthDbm(d, mhz, -Infinity, -TILT_DEG, covers[i], STEP_M / 2)) <= best[i])) continue;
      const path = pathTo(x, y);
      if (path === undefined) continue;
      const rise = elevation(lats[i], lngs[i]) + PHONE_M - antenna - (d * d) / (2 * EFFECTIVE_RADIUS_M);
      const angle = (Math.atan2(rise, d) * 180) / Math.PI;
      for (const { mhz, best } of operators) {
        best[i] = Math.max(best[i], levelOf(strengthDbm(d, mhz, path.obstruction, angle, covers[i], path.woodlandM)));
      }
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

/**
 * The class of the pixel at lat, lng in the GeoTIFF at [path]: one byte per pixel, in tiles
 * deflated or not, on a grid of degrees, as ESA WorldCover writes it. Tiles are read as needed.
 */
export function geoTiff(path) {
  const fd = openSync(path, "r");
  const read = (offset, length) => {
    const bytes = Buffer.alloc(length);
    if (readSync(fd, bytes, 0, length, offset) !== length) throw new Error(`${path}: ends before byte ${offset + length}`);
    return bytes;
  };
  const head = read(0, 8);
  if (head.toString("latin1", 0, 4) !== "II*\0") throw new Error(`${path}: not a little-endian TIFF`);
  const ifd = head.readUInt32LE(4);
  const entries = read(ifd + 2, 12 * read(ifd, 2).readUInt16LE(0));
  // Each tag's values, from the SHORT (3), LONG (4) and DOUBLE (12) tags; the others aren't needed.
  const tags = new Map();
  for (let at = 0; at < entries.length; at += 12) {
    const size = { 3: 2, 4: 4, 12: 8 }[entries.readUInt16LE(at + 2)];
    if (size === undefined) continue;
    const n = entries.readUInt32LE(at + 4);
    const bytes = n * size <= 4 ? entries.subarray(at + 8, at + 12) : read(entries.readUInt32LE(at + 8), n * size);
    tags.set(entries.readUInt16LE(at), Array.from({ length: n }, (_, k) =>
      size === 2 ? bytes.readUInt16LE(2 * k) : size === 4 ? bytes.readUInt32LE(4 * k) : bytes.readDoubleLE(8 * k)));
  }
  const one = (tag, otherwise) => (tags.get(tag) ?? [otherwise])[0];
  const compression = one(259, 1);
  if (one(258) !== 8 || one(277, 1) !== 1 || one(317, 1) !== 1 || ![1, 8].includes(compression) || !tags.has(322)) {
    throw new Error(`${path}: not tiles of one undeflated or deflated byte per pixel`);
  }
  const missing = [256, 257, 323, 324, 325, 33550, 33922].filter((tag) => !tags.has(tag));
  if (missing.length > 0) throw new Error(`${path}: no tag ${missing.join(", ")}`);
  const [width, height, tileWidth, tileHeight] = [one(256), one(257), one(322), one(323)];
  const [offsets, lengths] = [tags.get(324), tags.get(325)];
  const [scaleX, scaleY] = tags.get(33550);
  const [, , , left, top] = tags.get(33922);
  const across = Math.ceil(width / tileWidth);
  const count = across * Math.ceil(height / tileHeight);
  if (offsets.length !== count || lengths.length !== count) {
    throw new Error(`${path}: ${count} tiles, but ${offsets.length} offsets and ${lengths.length} byte counts`);
  }
  const tiles = new Map();
  return (lat, lng) => {
    // The south edge reads the last row, so a latitude on the line between two files reads the
    // file north of it, which is the one named after that latitude.
    const y = (top - lat) / scaleY;
    const row = Math.abs(y - height) < 1e-6 ? height - 1 : Math.floor(y);
    const column = Math.floor((lng - left) / scaleX);
    if (row < 0 || row >= height || column < 0 || column >= width) throw new Error(`${path}: ${lat}, ${lng} is outside it`);
    const index = Math.floor(row / tileHeight) * across + Math.floor(column / tileWidth);
    let tile = tiles.get(index);
    if (tile === undefined) {
      const bytes = read(offsets[index], lengths[index]);
      tile = compression === 8 ? inflateSync(bytes) : bytes;
      if (tile.length !== tileWidth * tileHeight) {
        throw new Error(`${path}: tile ${index} is ${tile.length} bytes, not ${tileWidth * tileHeight}`);
      }
      tiles.set(index, tile);
    }
    return tile[(row % tileHeight) * tileWidth + (column % tileWidth)];
  };
}

/** Land cover from the ESA WorldCover 2021 tiles in [folder], named after their south-west corner, loaded as needed. */
function worldCover(folder) {
  const files = new Map();
  return (lat, lng) => {
    const south = Math.floor(lat / 3) * 3;
    const west = Math.floor(lng / 3) * 3;
    let file = files.get(south * 1000 + west);
    if (file === undefined) {
      const name = `ESA_WorldCover_10m_2021_v200_${south < 0 ? "S" : "N"}${String(Math.abs(south)).padStart(2, "0")}` +
        `${west < 0 ? "W" : "E"}${String(Math.abs(west)).padStart(3, "0")}_Map.tif`;
      const path = join(folder, name);
      if (!existsSync(path)) throw new Error(`no land cover for ${name}: fetch https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/${name}`);
      file = geoTiff(path);
      files.set(south * 1000 + west, file);
    }
    return file(lat, lng);
  };
}

/** The sites in the tower files of [folder] that are near enough to [tile] to reach it. */
function sitesAround(folder, tile) {
  return h3.gridDisk(tile, 3).flatMap((near) => {
    const file = join(folder, `${near}.json`);
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  });
}

async function main(towers, hgt, worldcover, out, ...tiles) {
  const elevation = hgtElevation(hgt);
  const cover = worldCover(worldcover);
  await mkdir(out, { recursive: true });
  for (const tile of tiles) {
    const started = Date.now();
    const sites = sitesAround(towers, tile);
    const json = JSON.stringify(estimate(tile, sites, elevation, cover));
    await writeFile(join(out, `${tile}.json`), json);
    console.log(`${tile}: ${sites.length} sites read, ${Buffer.byteLength(json)} bytes, ${Math.round((Date.now() - started) / 1000)} s`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(...process.argv.slice(2));
