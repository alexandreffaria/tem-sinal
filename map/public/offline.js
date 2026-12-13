// The page offline: the service worker answers from the network and, when that fails, from what
// the browser kept: the page itself, kept on every visit, and the areas saved with "Salvar esta
// área", each one a cache of its own. A plain module so the worker, the page and the tests share it.

/** The cache that holds the page and its scripts. */
export const SHELL_CACHE = "shell";

/** The page's files, relative to the page, and the libraries index.html loads. */
export const SHELL = [
  "./", "manifest.webmanifest", "icon.svg", "tower.svg", "carriers.json",
  "map.js", "label.js", "describe.js", "tiles.js", "loader.js", "towers.js", "nearest.js", "padding.js", "offline.js",
  "https://unpkg.com/maplibre-gl@5.24.0/dist/maplibre-gl.css",
  "https://unpkg.com/maplibre-gl@5.24.0/dist/maplibre-gl.js",
  "https://unpkg.com/h3-js@4.5.0/dist/h3-js.umd.js",
];

/**
 * The key [url] is kept under: a vector tile's without the version in its path
 * (`planet/<version>/14/x/y.pbf` is kept as `planet/14/x/y.pbf`), since the base map's version
 * changes about weekly and a tile of any version draws the same place.
 */
export const keyOf = (url) => url.replace(/\/[^/]+\/(\d+\/\d+\/\d+\.pbf)$/, "/$1");

/**
 * The copy of [url] kept in the newest cache that has one. Cache names sort by age: saved areas
 * are named by when they were saved, and "shell" (which shares no file with them) sorts after.
 */
async function kept(caches, url) {
  for (const name of (await caches.keys()).sort().reverse()) {
    const response = await (await caches.open(name)).match(keyOf(url), { ignoreVary: true });
    if (response) return response;
  }
  return undefined;
}

/**
 * The answer to [request] (a GET): the network's, and when the network fails, the newest kept
 * copy. A file of [shell] (absolute URLs) is kept again each time the network answers it; when
 * keeping it fails (a full quota, say), the older copy stays and the network's answer is returned.
 */
export async function respond(request, shell, caches, fetch) {
  const url = new URL(request.url);
  url.hash = "";
  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    const copy = await kept(caches, url.href);
    if (copy) return copy;
    throw error;
  }
  if (response.ok && shell.has(url.href)) {
    await caches.open(SHELL_CACHE).then((cache) => cache.put(url.href, response.clone())).catch(() => {});
  }
  return response;
}

/**
 * OpenFreeMap's terms for offline downloads: each at most 3,000 files and 50 MB, started by the
 * user, with at most 4 requests at a time. An area keeps at most MAX_BYTES in all.
 */
export const MAX_FILES = 3000;
export const MAX_BYTES = 50 * 1024 * 1024;
export const PARALLEL = 4;

/** The base map's deepest tiles: deeper zooms draw from these. */
export const MAX_ZOOM = 14;

/** A base-map tile's typical size, for the estimate shown before saving. */
export const TILE_BYTES = 30 * 1024;

/** The base map's glyph ranges an area keeps: Latin, Latin Extended and punctuation. */
export const GLYPH_RANGES = ["0-255", "256-511", "8192-8447"];

const rad = (degrees) => (degrees * Math.PI) / 180;

/**
 * The base map's tiles over [bounds] (degrees), for each zoom from [zoom] down to MAX_ZOOM, as
 * `{z, x: [first, last], y: [first, last]}` in Web Mercator tile numbers.
 */
export function tileRanges({ west, south, east, north }, zoom) {
  const ranges = [];
  for (let z = Math.min(Math.floor(zoom), MAX_ZOOM); z <= MAX_ZOOM; z++) {
    const n = 2 ** z;
    const clamp = (t) => Math.min(n - 1, Math.max(0, Math.floor(t * n)));
    const x = (lng) => clamp((lng + 180) / 360);
    const y = (lat) => clamp((1 - Math.log(Math.tan(rad(lat)) + 1 / Math.cos(rad(lat))) / Math.PI) / 2);
    ranges.push({ z, x: [x(west), x(east)], y: [y(north), y(south)] });
  }
  return ranges;
}

/** How many tiles [ranges] hold. */
export const tileCount = (ranges) => ranges.reduce((sum, { x, y }) => sum + (x[1] - x[0] + 1) * (y[1] - y[0] + 1), 0);

/** The URLs of [ranges]' tiles, from a `{z}/{x}/{y}` [template]. */
export function tileUrls(template, ranges) {
  const out = [];
  for (const { z, x, y } of ranges) {
    for (let tx = x[0]; tx <= x[1]; tx++) {
      for (let ty = y[0]; ty <= y[1]; ty++) out.push(template.replace("{z}", z).replace("{x}", tx).replace("{y}", ty));
    }
  }
  return out;
}

/** Where an area's cache keeps what it is: when it was saved, its size and its place. */
export const META = "area.json";
const AREA = "area-";

/**
 * Keeps the answers to [baseMap] (OpenFreeMap's files) and [own] (the page's), 200 or 404, each
 * under its keyOf, in a new cache named after [meta].savedAt, fetching at most PARALLEL at a
 * time, and then [meta] with the size; [progress] gets the share done. More than MAX_FILES in
 * [baseMap] is a RangeError before anything is fetched. A file that fails, or passing MAX_BYTES
 * (a RangeError), stops it and deletes what it kept.
 */
export async function saveArea(caches, fetch, baseMap, own, meta, progress) {
  if (baseMap.length > MAX_FILES) throw new RangeError(`over ${MAX_FILES} OpenFreeMap files`);
  const urls = [...baseMap, ...own];
  const name = `${AREA}${meta.savedAt}`;
  const cache = await caches.open(name);
  const queue = [...urls];
  let bytes = 0;
  let done = 0;
  async function worker() {
    for (let url = queue.shift(); url; url = queue.shift()) {
      try {
        const response = await fetch(url);
        if (!response.ok && response.status !== 404) throw new Error(`${url}: HTTP ${response.status}`);
        const body = await response.arrayBuffer();
        bytes += body.byteLength;
        if (bytes > MAX_BYTES) throw new RangeError(`over ${MAX_BYTES} bytes`);
        const type = response.headers.get("Content-Type");
        await cache.put(keyOf(url), new Response(body, { status: response.status, headers: type ? { "Content-Type": type } : {} }));
        progress(++done / urls.length);
      } catch (error) {
        queue.length = 0;
        throw error;
      }
    }
  }
  // Every worker stops before the cache goes, so none keeps a file in it afterwards.
  const failed = (await Promise.allSettled(Array.from({ length: PARALLEL }, worker))).find((r) => r.status === "rejected");
  if (failed) {
    await caches.delete(name);
    throw failed.reason;
  }
  await cache.put(META, Response.json({ ...meta, bytes }));
}

/** The saved areas, newest first, each its meta and its cache's `name`; one still saving isn't listed. */
export async function savedAreas(caches) {
  const names = (await caches.keys()).filter((name) => name.startsWith(AREA));
  const areas = await Promise.all(names.map(async (name) => {
    const meta = await (await caches.open(name)).match(META);
    return meta && { ...(await meta.json()), name };
  }));
  return areas.filter(Boolean).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}
