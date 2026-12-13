import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import {
  MAX_BYTES, MAX_FILES, MAX_ZOOM, PARALLEL, SHELL, SHELL_CACHE, respond, saveArea, savedAreas, tileCount, tileRanges, tileUrls,
} from "./public/offline.js";

const PAGE = "https://example.org/map/";

/** A Cache Storage in memory: each cache a Map from URL to Response. */
function fakeCaches() {
  const stores = new Map();
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      put: async (url, response) => { store.set(new URL(url, PAGE).href, response); },
      match: async (url) => store.get(new URL(url, PAGE).href)?.clone(),
    };
  };
  return {
    stores,
    open,
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
  };
}

const offline = async () => { throw new TypeError("Failed to fetch"); };
const answering = (body, status = 200) => async () => new Response(body, { status });

test("the network's answer is used, and a shell file is kept again", async () => {
  const caches = fakeCaches();
  const shell = new Set([`${PAGE}map.js`]);
  const response = await respond(new Request(`${PAGE}map.js`), shell, caches, answering("new"));
  assert.equal(await response.text(), "new");
  assert.equal(await caches.stores.get(SHELL_CACHE).get(`${PAGE}map.js`).text(), "new");
});

test("when keeping a shell file fails, the network's answer is still returned", async () => {
  const caches = fakeCaches();
  await (await caches.open(SHELL_CACHE)).put(`${PAGE}map.js`, new Response("old"));
  const full = {
    ...caches,
    open: async (name) => ({ ...(await caches.open(name)), put: async () => { throw new DOMException("full", "QuotaExceededError"); } }),
  };
  const response = await respond(new Request(`${PAGE}map.js`), new Set([`${PAGE}map.js`]), full, answering("new"));
  assert.equal(await response.text(), "new");
  assert.equal(await caches.stores.get(SHELL_CACHE).get(`${PAGE}map.js`).text(), "old");
});

test("a file outside the shell is never kept without a tap", async () => {
  const caches = fakeCaches();
  await respond(new Request(`${PAGE}towers/85a8.json`), new Set(), caches, answering("[]"));
  assert.equal(caches.stores.size, 0);
});

test("with no network, the kept copy answers, from the shell or a saved area", async () => {
  const caches = fakeCaches();
  await (await caches.open(SHELL_CACHE)).put(`${PAGE}`, new Response("page"));
  await (await caches.open("area-1")).put(`${PAGE}towers/85a8.json`, new Response("towers"));
  assert.equal(await (await respond(new Request(`${PAGE}#13/-20/-45`), new Set([PAGE]), caches, offline)).text(), "page");
  assert.equal(await (await respond(new Request(`${PAGE}towers/85a8.json`), new Set(), caches, offline)).text(), "towers");
});

test("with no network, the newest area answers, and a tile of another base-map version stands in", async () => {
  const caches = fakeCaches();
  const OFM = "https://tiles.example/";
  const files = (version, cells) => async (url) => new Response(
    url === `${OFM}planet` ? `{"tiles":["${OFM}planet/${version}/{z}/{x}/{y}.pbf"]}` : url.endsWith("cells") ? cells : `tile ${version}`);
  await saveArea(caches, files("v1", "old cells"), [`${OFM}planet`, `${OFM}planet/v1/14/1/2.pbf`, `${OFM}planet/v1/14/1/3.pbf`], [`${PAGE}cells`],
    { savedAt: "2026-12-01T00:00:00.000Z", view: "#1" }, () => {});
  await saveArea(caches, files("v2", "new cells"), [`${OFM}planet`, `${OFM}planet/v2/14/1/2.pbf`], [`${PAGE}cells`],
    { savedAt: "2026-12-13T00:00:00.000Z", view: "#2" }, () => {});
  const answer = async (url) => (await respond(new Request(url), new Set(), caches, offline)).text();
  assert.match(await answer(`${OFM}planet`), /planet\/v2\//);
  assert.equal(await answer(`${PAGE}cells`), "new cells");
  assert.equal(await answer(`${OFM}planet/v2/14/1/2.pbf`), "tile v2");
  assert.equal(await answer(`${OFM}planet/v2/14/1/3.pbf`), "tile v1");
});

test("with no network and no copy, the request fails", async () => {
  await assert.rejects(respond(new Request(`${PAGE}tiles/1.json`), new Set(), fakeCaches(), offline), TypeError);
});

test("the shell names every script of the page and every library index.html loads", async () => {
  const dir = new URL("./public/", import.meta.url).pathname;
  const scripts = (await readdir(dir)).filter((name) => name.endsWith(".js") && name !== "sw.js");
  for (const script of scripts) assert.ok(SHELL.includes(script), `${script} is not in SHELL`);
  const html = await readFile(join(dir, "index.html"), "utf8");
  for (const [, url] of html.matchAll(/(?:href|src)="(https:\/\/unpkg\.com\/[^"]+)"/g)) assert.ok(SHELL.includes(url), url);
});

test("an area's tiles go from the view's zoom down to MAX_ZOOM, over the view", () => {
  const ranges = tileRanges({ west: -45.01, south: -20.01, east: -44.99, north: -19.99 }, 12.6);
  assert.deepEqual(ranges.map(({ z }) => z), [12, 13, 14]);
  // At zoom 12, -45° is the edge of tiles x 1535 and 1536, and -20° is inside tile y 2280 (2280.6).
  assert.deepEqual(ranges[0], { z: 12, x: [1535, 1536], y: [2280, 2280] });
  assert.equal(tileCount(ranges), ranges.reduce((sum, { x, y }) => sum + (x[1] - x[0] + 1) * (y[1] - y[0] + 1), 0));
  assert.deepEqual(tileRanges({ west: -45, south: -20, east: -45, north: -20 }, 16).map(({ z }) => z), [MAX_ZOOM]);
});

test("tile URLs fill the template", () => {
  const urls = tileUrls("https://tiles.example/{z}/{x}/{y}.pbf", [{ z: 3, x: [1, 2], y: [4, 4] }]);
  assert.deepEqual(urls, ["https://tiles.example/3/1/4.pbf", "https://tiles.example/3/2/4.pbf"]);
});

test("saving keeps every file, 404s included, with at most PARALLEL fetches at a time", async () => {
  const caches = fakeCaches();
  let running = 0;
  let most = 0;
  const fetch = async (url) => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, 1));
    running--;
    return url.endsWith("missing") ? new Response("", { status: 404 }) : new Response(`body of ${url}`);
  };
  const urls = Array.from({ length: 10 }, (_, i) => `${PAGE}${i}`).concat(`${PAGE}missing`);
  const shares = [];
  await saveArea(caches, fetch, [], urls, { savedAt: "2026-12-13T10:00:00.000Z", view: "#13/-20/-45" }, (share) => shares.push(share));
  assert.equal(most, PARALLEL);
  assert.equal(shares.at(-1), 1);
  const store = caches.stores.get("area-2026-12-13T10:00:00.000Z");
  assert.equal(await store.get(`${PAGE}3`).text(), `body of ${PAGE}3`);
  assert.equal(store.get(`${PAGE}missing`).status, 404);
  const [area] = await savedAreas(caches);
  assert.equal(area.view, "#13/-20/-45");
  assert.equal(area.bytes, 10 * `body of ${PAGE}0`.length);
});

test("a failed file or passing MAX_BYTES keeps nothing", async () => {
  const caches = fakeCaches();
  const meta = { savedAt: "2026-12-13T10:00:00.000Z", view: "#13/-20/-45" };
  await assert.rejects(saveArea(caches, answering("x", 503), [], [`${PAGE}a`, `${PAGE}b`], meta, () => {}), /HTTP 503/);
  const big = async () => new Response(new Uint8Array(MAX_BYTES / 2 + 1));
  await assert.rejects(saveArea(caches, big, [], [`${PAGE}a`, `${PAGE}b`, `${PAGE}c`], meta, () => {}), RangeError);
  assert.equal(caches.stores.size, 0);
  assert.deepEqual(await savedAreas(caches), []);
});

test("more than MAX_FILES OpenFreeMap files fetches nothing and keeps nothing", async () => {
  const caches = fakeCaches();
  let fetched = 0;
  const fetch = async () => { fetched++; return new Response("x"); };
  const baseMap = Array.from({ length: MAX_FILES + 1 }, (_, i) => `https://tiles.example/${i}.pbf`);
  const meta = { savedAt: "2026-12-13T10:00:00.000Z", view: "#13/-20/-45" };
  await assert.rejects(saveArea(caches, fetch, baseMap, [`${PAGE}a`], meta, () => {}), RangeError);
  assert.equal(fetched, 0);
  assert.equal(caches.stores.size, 0);
  // At MAX_FILES, with the page's own files besides, the area saves.
  await saveArea(caches, fetch, baseMap.slice(1), [`${PAGE}a`], meta, () => {});
  assert.equal(fetched, MAX_FILES + 1);
});

test("saved areas are listed newest first, and one still saving is not", async () => {
  const caches = fakeCaches();
  await saveArea(caches, answering("x"), [], [`${PAGE}a`], { savedAt: "2026-12-01T00:00:00.000Z", view: "#1" }, () => {});
  await saveArea(caches, answering("x"), [], [`${PAGE}a`], { savedAt: "2026-12-13T00:00:00.000Z", view: "#2" }, () => {});
  await caches.open("area-2026-12-14T00:00:00.000Z");
  assert.deepEqual((await savedAreas(caches)).map((area) => area.view), ["#2", "#1"]);
});
