// The public map: from TILE_ZOOM on, fetches the published tiles in view and colours each cell by
// the chosen carrier's label, cells with signal by how strong it is, and marks that carrier's
// towers; below it, shows the overview at the resolution that fits the zoom.
// maplibregl and h3 are the globals of the scripts index.html loads.
import { coarseShade, shade } from "./label.js";
import { VERDICTS, carrierLines, carrierNamer, measuredWhen } from "./describe.js";
import { OVERVIEW_RESOLUTIONS, TILE_RESOLUTION, TILE_ZOOM, overviewResolution, tilesInView } from "./tiles.js";
import { tileLoader } from "./loader.js";
import { carrierChoice, carrierChoices, siteKey, towerFeatures, towerLines } from "./towers.js";
import { nearest, nearestLines } from "./nearest.js";
import { padding } from "./padding.js";
import { GLYPH_RANGES, MAX_FILES, TILE_BYTES, saveArea, savedAreas, tileCount, tileRanges, tileUrls } from "./offline.js";

const BUCKET = "cellsignalmapper-a9da1.firebasestorage.app";
/** Served by `node serve.js` with the fixtures when the page runs on this machine. */
const STORAGE = ["localhost", "127.0.0.1"].includes(location.hostname)
  ? location.origin
  : "https://firebasestorage.googleapis.com";
/** OpenFreeMap: free, no key, no limit on map views, commercial use allowed, attribution kept. */
const STYLE = "https://tiles.openfreemap.org/styles/liberty";

const css = getComputedStyle(document.documentElement);
const colour = (name) => css.getPropertyValue(`--${name}`).trim();

const panel = document.querySelector(".panel");
const foldButton = document.getElementById("fold");
const select = document.getElementById("carrier");
const zoomedOut = document.getElementById("zoomed-out");
const status = document.getElementById("status");
const showTowers = document.getElementById("towers");
const nearestButton = document.getElementById("nearest");
const nearestResult = document.getElementById("nearest-result");
const saveButton = document.getElementById("save");
const saveResult = document.getElementById("save-result");
const saved = document.getElementById("saved");

/** Opens the panel or folds it to the carrier and nearest signal; only a narrow or short screen shows the fold. */
function openPanel(open) {
  panel.classList.toggle("open", open);
  foldButton.setAttribute("aria-expanded", String(open));
}
foldButton.addEventListener("click", () => openPanel(!panel.classList.contains("open")));

// Saved areas open with no connection only through the service worker, a module script, and the
// Cache API; where either is missing or the worker can't register, the page offers no saving.
if ("caches" in window && navigator.serviceWorker) {
  navigator.serviceWorker.register("sw.js", { type: "module" }).then(() => {
    saveButton.hidden = false;
    saveResult.hidden = false;
    listSaved();
  }, () => {});
}

/** The URL of the published file at [path]. */
const publicUrl = (path) => `${STORAGE}/v0/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media`;

/** The published file at [path]; one not published (404) is an empty array. */
async function fetchPublic(path) {
  const response = await fetch(publicUrl(path));
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

const { tiles, cells, fetching, load: loadTiles } = tileLoader((tile) => fetchPublic(`tiles/${tile}.json`));
/** The overview, by resolution as its "tiles". */
const overview = tileLoader((resolution) => fetchPublic(`overview/${resolution}.json`));

/** The tower sites, published next to the page by the Pages workflow; a tile with none is a 404. */
const towers = tileLoader(async (tile) => {
  const response = await fetch(`towers/${tile}.json`);
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`towers/${tile}: HTTP ${response.status}`);
  return response.json();
}, siteKey);

/**
 * Carrier names by PLMN, published next to the page by the Pages workflow. When they can't be
 * loaded, every carrier is named by its code, as "Operadora 724-6".
 */
const carrierNames = fetch("carriers.json")
  .then((response) => (response.ok ? response.json() : {}))
  .catch(() => ({}));
/** Names a carrier by its PLMN, from carrierNames once the map has loaded. */
let carrierName = carrierNamer({});

/** The map's current view, in degrees. */
function viewBounds(map) {
  const b = map.getBounds();
  return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
}

/** The tiles that cover the map's current view. */
const viewTiles = (map) => tilesInView(h3, viewBounds(map));

/** The overview resolution the map shows now, or null when it shows the tiles. */
const coarse = (map) => overviewResolution(map.getZoom());

/** The cells the map shows now: the overview's at its resolution, or every fetched tile's. */
function shown(map) {
  const resolution = coarse(map);
  return resolution === null ? [...cells.values()] : overview.tiles.get(resolution) ?? [];
}

function setStatus(text) {
  status.textContent = text;
}

/** Whether the person has chosen a carrier from the menu. */
let picked = false;

/** Fills the carrier menu: every measured carrier loaded, and the operators of the towers in view. */
function updateCarriers(map) {
  const seen = new Set();
  for (const cell of [...cells.values(), ...overview.cells.values()]) for (const plmn of Object.keys(cell.carriers)) seen.add(plmn);
  const current = select.disabled ? null : select.value;
  const sites = tilesShown(map).flatMap((tile) => towers.tiles.get(tile) ?? []);
  const choices = carrierChoices(seen, sites, carrierName, picked ? current : null);
  if (choices.length === 0) return;
  select.replaceChildren(...choices.map(([value, name]) => new Option(name, value)));
  select.value = carrierChoice(choices, seen, current, picked);
  select.disabled = false;
}

/** The chosen carrier's name, as the towers name it. */
const chosenName = () => select.selectedOptions[0].text;

function features(map, plmn) {
  const shadeOf = coarse(map) === null ? shade : coarseShade;
  const out = [];
  for (const cell of shown(map)) {
    const counts = cell.carriers[plmn];
    if (!counts) continue;
    out.push({
      type: "Feature",
      properties: { h3: cell.h3, shade: shadeOf(counts) },
      geometry: { type: "Polygon", coordinates: [h3.cellToBoundary(cell.h3, true)] },
    });
  }
  return { type: "FeatureCollection", features: out };
}

function render(map) {
  map.getSource("cells").setData(features(map, select.value));
  zoomedOut.hidden = coarse(map) === null;
  renderTowers(map);
}

/** Marks the chosen carrier's towers in view, from TILE_ZOOM on and while the toggle is on. */
function renderTowers(map) {
  const view = showTowers.checked && !select.disabled ? tilesShown(map) : [];
  const sites = view.flatMap((tile) => towers.tiles.get(tile) ?? []);
  map.getSource("towers").setData(towerFeatures(sites, chosenName()));
}

/** Says why nothing shows, when nothing does. */
function explain(map, view) {
  const resolution = coarse(map);
  if (resolution !== null) {
    if (overview.fetching.has(resolution)) return setStatus("Carregando… · Loading…");
    const all = overview.tiles.get(resolution) ?? [];
    if (all.length === 0) return setStatus("Ainda não há medições. · No readings yet.");
    if (!all.some((cell) => cell.carriers[select.value])) {
      return setStatus("Nenhuma medição desta operadora ainda. · No readings for this carrier yet.");
    }
    return setStatus("");
  }
  if (view.some((tile) => fetching.has(tile))) return setStatus("Carregando… · Loading…");
  const here = view.flatMap((tile) => tiles.get(tile) ?? []);
  if (here.length === 0) return setStatus("Ainda não há medições aqui. · No readings here yet.");
  if (!here.some((cell) => cell.carriers[select.value])) {
    return setStatus("Nenhuma medição desta operadora aqui. · No readings for this carrier here.");
  }
  setStatus("");
}

/** The tiles of the view when the map shows tiles; none when it shows the overview. */
const tilesShown = (map) => (coarse(map) === null ? viewTiles(map) : []);

/**
 * Loads what the view shows, the overview at its resolution or the view's tiles, and draws it;
 * only the latest load sets the status.
 */
async function load(map) {
  const resolution = coarse(map);
  const view = tilesShown(map);
  // Towers load on their own: a tower file that fails leaves the measurements' status alone.
  if (showTowers.checked) {
    towers.load(view).then(() => {
      updateCarriers(map);
      render(map);
    });
  }
  const loaded = Promise.all([loadTiles(view), overview.load(resolution === null ? [] : [resolution])]);
  if (view.some((tile) => fetching.has(tile)) || overview.fetching.has(resolution)) setStatus("Carregando… · Loading…");
  // Each load asks both loaders, so either one's latest load is this page's latest.
  const outcomes = await loaded;
  const latest = outcomes.every((outcome) => outcome.latest);
  const failed = outcomes.some((outcome) => outcome.failed);
  updateCarriers(map);
  render(map);
  if (!latest) return;
  if (failed) {
    setStatus("Não foi possível carregar os dados. Tente de novo mais tarde. · Couldn't load the data. Try again later.");
    return;
  }
  explain(map, view);
}

/** The browser's position, asked for once; it stays on this page. */
function position() {
  return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
    ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude }), reject,
    { enableHighAccuracy: true, timeout: 30000, maximumAge: 60000 }));
}

/** The line from [here] to [found], and a dot at [found], for the "nearest" layers, coloured as [shade]. */
const way = (here, found, shade) => [
  { type: "Feature", properties: { colour: colour(shade) }, geometry: { type: "LineString", coordinates: [[here.lng, here.lat], [found.lng, found.lat]] } },
  { type: "Feature", properties: { colour: colour(shade) }, geometry: { type: "Point", coordinates: [found.lng, found.lat] } },
];

/** Room around fitted bounds that keeps them clear of the panel as it is now. */
function clearOfPanel() {
  return padding(panel.getBoundingClientRect(), window.innerWidth, window.innerHeight);
}

/**
 * Finds, around the browser's position, the nearest cell where the chosen carrier has signal and
 * the nearest where emergency calls get through, draws the way to each and says how far and which
 * way. Loads the tiles around the position first, so it searches about a tile in every direction;
 * with no connection it searches what is already loaded.
 */
async function showNearest(map) {
  // Folded, the panel leaves the most room for the way; clearOfPanel measures it so. While an
  // area is being saved it stays open, and the move below leaves the save's message, so the
  // save's progress and outcome stay in view.
  const moved = { keepSaveResult: saving };
  if (!saving) openPanel(false);
  nearestButton.disabled = true;
  nearestResult.hidden = false;
  nearestResult.textContent = "Procurando sua posição… · Finding your position…";
  try {
    const here = await position();
    const { failed } = await loadTiles(h3.gridDisk(h3.latLngToCell(here.lat, here.lng, TILE_RESOLUTION), 1));
    updateCarriers(map);
    const found = nearest(cells.values(), select.value, here, h3.cellToLatLng);
    const lines = nearestLines(found, here);
    if (failed) lines.push({ pt: "Sem conexão: só com o que já foi carregado", en: "No connection: only what was already loaded" });
    nearestResult.replaceChildren(...lines.flatMap((line, i) => {
      const text = bilingual({ pt: `${line.pt}.`, en: `${line.en}.` });
      return i ? [" ", text] : [text];
    }));
    const ways = [{ type: "Feature", properties: { colour: "#1a1a1a" }, geometry: { type: "Point", coordinates: [here.lng, here.lat] } }];
    if (found.emergency) ways.push(...way(here, found.emergency, "emergency"));
    if (found.signal) ways.push(...way(here, found.signal, "signal-3"));
    map.getSource("nearest").setData({ type: "FeatureCollection", features: ways });
    const bounds = new maplibregl.LngLatBounds([here.lng, here.lat], [here.lng, here.lat]);
    for (const { geometry } of ways) if (geometry.type === "Point") bounds.extend(geometry.coordinates);
    // Below TILE_ZOOM the map shows the overview instead of the cells the way leads to. The way
    // stays within about a tile of here, which fits in view at TILE_ZOOM on a phone.
    const fit = { padding: clearOfPanel(), maxZoom: 15, animate: false };
    if (map.cameraForBounds(bounds, fit)?.zoom >= TILE_ZOOM) map.fitBounds(bounds, fit, moved);
    else map.jumpTo({ center: bounds.getCenter(), zoom: TILE_ZOOM }, moved);
    // The tiles loaded above made this the loader's latest load, so a load already running
    // reports nothing; load again, which draws them and sets the status, moved or not.
    load(map);
  } catch {
    nearestResult.textContent = "Não foi possível saber sua posição. · Couldn't get your position.";
  } finally {
    nearestButton.disabled = false;
  }
}

/** "4,2 MB". */
const megabytes = (bytes) => `${Math.max(0.1, bytes / 2 ** 20).toFixed(1).replace(".", ",")} MB`;

/** The base map's files besides its tiles: the style, its TileJSON, its sprites and the glyphs its labels use. */
function baseMapFiles(map) {
  const style = map.getStyle();
  const fonts = new Set(style.layers.map((layer) => layer.layout?.["text-font"]?.join(",")).filter(Boolean));
  return [
    STYLE, style.sources.openmaptiles.url,
    ...["", "@2x"].flatMap((scale) => [`${style.sprite}${scale}.json`, `${style.sprite}${scale}.png`]),
    ...[...fonts].flatMap((font) => GLYPH_RANGES.map((range) => style.glyphs.replace("{fontstack}", font).replace("{range}", range))),
  ];
}

/** Whether an area is being saved. */
let saving = false;

/** The number of base map tiles in the view. */
const viewMapTiles = (map) => tileCount(tileRanges(viewBounds(map), map.getZoom()));

/** Whether the view needs more base map files than an area may hold. */
const tooLarge = (map) => viewMapTiles(map) + baseMapFiles(map).length > MAX_FILES;

/** Says what saving the view would take, or that it is too large to save. */
function updateSave(map) {
  if (saving) return;
  const tiles = viewMapTiles(map);
  saveButton.disabled = tooLarge(map);
  saveResult.textContent = saveButton.disabled
    ? "Aproxime o mapa para salvar a área. · Zoom in to save the area."
    : `Esta área: cerca de ${megabytes(tiles * TILE_BYTES)}. · This area: about ${megabytes(tiles * TILE_BYTES)}.`;
}

/**
 * Keeps the view for use with no connection: the base map from its zoom on, its measured tiles
 * and towers, and the overview.
 */
async function save(map) {
  saving = true;
  saveButton.disabled = true;
  navigator.storage.persist();
  const view = viewTiles(map);
  const baseMap = [
    ...baseMapFiles(map),
    ...tileUrls(map.getSource("openmaptiles").tiles[0], tileRanges(viewBounds(map), map.getZoom())),
  ];
  const own = [
    ...view.map((tile) => publicUrl(`tiles/${tile}.json`)),
    ...OVERVIEW_RESOLUTIONS.map((resolution) => publicUrl(`overview/${resolution}.json`)),
    ...view.map((tile) => new URL(`towers/${tile}.json`, location.href).href),
  ];
  try {
    await saveArea(caches, fetch, baseMap, own, { savedAt: new Date().toISOString(), view: location.hash }, (share) => {
      saveResult.textContent = `Salvando… ${Math.round(share * 100)}% · Saving…`;
    });
    saveResult.textContent = "Área salva. · Area saved.";
  } catch (error) {
    saveResult.textContent = error instanceof RangeError
      ? "Área grande demais: aproxime o mapa. · Too large an area: zoom in."
      : "Não foi possível salvar a área. Tente de novo. · Couldn't save the area. Try again.";
  } finally {
    // The save's message stays until the next move; the button follows the view, so a view too
    // large to save can't be saved again.
    saving = false;
    saveButton.disabled = tooLarge(map);
    listSaved();
  }
}

/** Lists the saved areas, each with a link to it and a button that deletes it. */
async function listSaved() {
  const areas = await savedAreas(caches);
  saved.hidden = areas.length === 0;
  saved.querySelector("ul").replaceChildren(...areas.map((area) => {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = area.view;
    link.textContent = `${new Date(area.savedAt).toLocaleDateString("pt-BR")} · ${megabytes(area.bytes)}`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Apagar · Delete";
    remove.addEventListener("click", () => caches.delete(area.name).then(listSaved));
    item.append(link, remove);
    return item;
  }));
}

/** The operators at [site], the chosen carrier first, and where the site comes from. */
function towerPopup(site) {
  const root = document.createElement("div");
  for (const line of towerLines(site, chosenName())) {
    const row = document.createElement("p");
    const name = document.createElement("strong");
    name.textContent = line.name;
    row.append(name, ` ${line.generations}`);
    root.append(row);
  }
  const note = document.createElement("p");
  note.className = "when";
  note.append(bilingual(site.source === "OpenCelliD"
    ? {
      pt: "Posição estimada pelo OpenCelliD a partir de medições; pode estar a centenas de metros. Não indica cobertura.",
      en: "Position estimated by OpenCelliD from measurements; it may be hundreds of metres off. Doesn't indicate coverage.",
    }
    : { pt: "Torre licenciada pela Anatel. Não indica cobertura.", en: "Tower licensed by Anatel. Doesn't indicate coverage." }));
  root.append(note);
  return root;
}

/** [text] (`{pt, en}`): the Portuguese, then the English in the page's `.en` style. */
function bilingual(text) {
  const root = document.createElement("span");
  const en = document.createElement("span");
  en.className = "en";
  en.textContent = `· ${text.en}`;
  root.append(`${text.pt} `, en);
  return root;
}

/** The cell's carriers, one line each, best first, and when it was last measured. */
function popup(cell) {
  const root = document.createElement("div");
  for (const line of carrierLines(cell, overview.cells.has(cell.h3), carrierName)) {
    const row = document.createElement("p");
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = colour(line.shade);
    const name = document.createElement("strong");
    name.textContent = line.name;
    row.append(swatch, name, bilingual(line.verdict));
    root.append(row);
  }
  const when = document.createElement("p");
  when.className = "when";
  when.append(bilingual(measuredWhen(cell.lastSeen, new Date())));
  root.append(when);
  return root;
}

const map = new maplibregl.Map({
  container: "map",
  style: STYLE,
  center: [-51.9, -14.2],
  zoom: 3.5,
  hash: true,
});
map.addControl(new maplibregl.NavigationControl(), "top-right");
map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true } }), "top-right");

/** The tower icon, drawn at twice its size so it stays sharp on high-density screens. */
const towerIcon = new Image(56, 70);
towerIcon.src = "tower.svg";

map.on("load", async () => {
  carrierName = carrierNamer(await carrierNames);
  // An icon that fails to load or decode leaves the towers undrawn; the measurements still show.
  if (await towerIcon.decode().then(() => true, () => false)) map.addImage("tower", towerIcon, { pixelRatio: 2 });
  map.addSource("cells", {
    type: "geojson", data: { type: "FeatureCollection", features: [] }, attribution: 'Operadoras <span class="en">· Carriers</span>: ' +
      '<a href="https://en.wikipedia.org/wiki/Mobile_country_code">Wikipedia</a> (<a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>)',
  });
  const byShade = ["match", ["get", "shade"],
    ...Object.keys(VERDICTS).filter((name) => name !== "none").flatMap((name) => [name, colour(name)]), colour("none")];
  map.addLayer({ id: "cells-fill", type: "fill", source: "cells", paint: { "fill-color": byShade, "fill-opacity": 0.7 } });
  // A line keeps cells visible as dots at zooms where a 50 m hexagon is under a pixel.
  map.addLayer({
    id: "cells-line", type: "line", source: "cells",
    paint: { "line-color": byShade, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 3, 15, 1] },
  });
  map.addSource("towers", {
    type: "geojson", data: { type: "FeatureCollection", features: [] }, attribution: 'Torres <span class="en">· Towers</span>: Anatel; ' +
      '<a href="https://opencellid.org">OpenCelliD</a>, agrupado <span class="en">· grouped</span> ' +
      '(<a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>)',
  });
  map.addLayer({
    id: "towers", type: "symbol", source: "towers",
    layout: {
      "icon-image": "tower", "icon-anchor": "bottom", "icon-allow-overlap": true, "icon-ignore-placement": true,
      "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 15, 1],
    },
  });
  map.addSource("nearest", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: "nearest", type: "line", source: "nearest", filter: ["==", ["geometry-type"], "LineString"],
    layout: { "line-cap": "round" },
    paint: { "line-color": ["get", "colour"], "line-width": 4, "line-dasharray": [1, 2] },
  });
  map.addLayer({
    id: "nearest-ends", type: "circle", source: "nearest", filter: ["==", ["geometry-type"], "Point"],
    paint: { "circle-color": ["get", "colour"], "circle-radius": 7, "circle-stroke-color": "#fff", "circle-stroke-width": 2 },
  });
  map.on("click", (e) => {
    const [tower] = map.queryRenderedFeatures(e.point, { layers: ["towers"] });
    if (tower) {
      const site = towers.cells.get(tower.properties.key);
      new maplibregl.Popup({ maxWidth: "340px" }).setLngLat(e.lngLat).setDOMContent(towerPopup(site)).addTo(map);
      return;
    }
    const [hit] = map.queryRenderedFeatures(e.point, { layers: ["cells-fill", "cells-line"] });
    if (!hit) return;
    const cell = cells.get(hit.properties.h3) ?? overview.cells.get(hit.properties.h3);
    new maplibregl.Popup({ maxWidth: "340px" }).setLngLat(e.lngLat).setDOMContent(popup(cell)).addTo(map);
  });
  for (const layer of ["cells-fill", "cells-line", "towers"]) {
    map.on("mouseenter", layer, () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", layer, () => { map.getCanvas().style.cursor = ""; });
  }
  map.on("moveend", (e) => {
    load(map);
    if (!e.keepSaveResult) updateSave(map);
  });
  select.addEventListener("change", () => {
    picked = true;
    render(map);
    explain(map, tilesShown(map));
  });
  showTowers.addEventListener("change", () => load(map));
  nearestButton.addEventListener("click", () => showNearest(map));
  saveButton.addEventListener("click", () => save(map));
  load(map);
  updateSave(map);
});
