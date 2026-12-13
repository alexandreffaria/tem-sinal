// The public map: from TILE_ZOOM on, fetches the published tiles in view and colours each cell by
// the chosen carrier's label, cells with signal by how strong it is, and marks that carrier's
// towers; below it, shows the overview at the resolution that fits the zoom.
// maplibregl and h3 are the globals of the scripts index.html loads.
import { coarseShade, shade } from "./label.js";
import { VERDICTS, carrierLines, carrierName, measuredWhen } from "./describe.js";
import { TILE_ZOOM, overviewResolution, tilesInView } from "./tiles.js";
import { tileLoader } from "./loader.js";
import { siteKey, towerFeatures, towerLines } from "./towers.js";

const BUCKET = "cellsignalmapper-a9da1.firebasestorage.app";
/** Served by `node serve.js` with the fixtures when the page runs on this machine. */
const STORAGE = ["localhost", "127.0.0.1"].includes(location.hostname)
  ? location.origin
  : "https://firebasestorage.googleapis.com";

const css = getComputedStyle(document.documentElement);
const colour = (name) => css.getPropertyValue(`--${name}`).trim();

const select = document.getElementById("carrier");
const zoomedOut = document.getElementById("zoomed-out");
const status = document.getElementById("status");
const showTowers = document.getElementById("towers");

/** The published file at [path]; one not published (404) is an empty array. */
async function fetchPublic(path) {
  const response = await fetch(`${STORAGE}/v0/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media`);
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

/** The tiles that cover the map's current view. */
function viewTiles(map) {
  const b = map.getBounds();
  return tilesInView(h3, {
    west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth(),
  });
}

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

function updateCarriers() {
  const seen = new Set();
  for (const cell of [...cells.values(), ...overview.cells.values()]) for (const plmn of Object.keys(cell.carriers)) seen.add(plmn);
  if (seen.size === 0) return;
  const current = select.disabled ? null : select.value;
  const plmns = [...seen].sort((a, b) => carrierName(a).localeCompare(carrierName(b)));
  select.replaceChildren(...plmns.map((plmn) => new Option(carrierName(plmn), plmn)));
  select.value = plmns.includes(current) ? current : plmns[0];
  select.disabled = false;
}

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
  map.getSource("towers").setData(towerFeatures(sites, carrierName(select.value)));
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
  if (showTowers.checked) towers.load(view).then(() => renderTowers(map));
  const loaded = Promise.all([loadTiles(view), overview.load(resolution === null ? [] : [resolution])]);
  if (view.some((tile) => fetching.has(tile)) || overview.fetching.has(resolution)) setStatus("Carregando… · Loading…");
  // Each load asks both loaders, so either one's latest load is this page's latest.
  const outcomes = await loaded;
  const latest = outcomes.every((outcome) => outcome.latest);
  const failed = outcomes.some((outcome) => outcome.failed);
  updateCarriers();
  render(map);
  if (!latest) return;
  if (failed) {
    setStatus("Não foi possível carregar os dados. Tente de novo mais tarde. · Couldn't load the data. Try again later.");
    return;
  }
  explain(map, view);
}

/** The operators at [site], the chosen carrier first, and where the site comes from. */
function towerPopup(site) {
  const root = document.createElement("div");
  for (const line of towerLines(site, carrierName(select.value))) {
    const row = document.createElement("p");
    const name = document.createElement("strong");
    name.textContent = line.name;
    row.append(name, ` ${line.generations}`);
    root.append(row);
  }
  const note = document.createElement("p");
  note.className = "when";
  note.textContent = site.source === "OpenCelliD"
    ? "Posição estimada pelo OpenCelliD a partir de medições; pode estar a centenas de metros. Não indica cobertura."
    : "Torre licenciada pela Anatel. Não indica cobertura.";
  root.append(note);
  return root;
}

/** The cell's carriers, one line each, best first, and when it was last measured. */
function popup(cell) {
  const root = document.createElement("div");
  for (const line of carrierLines(cell, overview.cells.has(cell.h3))) {
    const row = document.createElement("p");
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = colour(line.shade);
    const name = document.createElement("strong");
    name.textContent = line.name;
    row.append(swatch, name, ` ${line.verdict}`);
    root.append(row);
  }
  const when = document.createElement("p");
  when.className = "when";
  when.textContent = measuredWhen(cell.lastSeen, new Date());
  root.append(when);
  return root;
}

const map = new maplibregl.Map({
  container: "map",
  // OpenFreeMap: free, no key, no limit on map views, commercial use allowed, attribution kept.
  style: "https://tiles.openfreemap.org/styles/liberty",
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
  await towerIcon.decode();
  map.addImage("tower", towerIcon, { pixelRatio: 2 });
  map.addSource("cells", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  const byShade = ["match", ["get", "shade"],
    ...Object.keys(VERDICTS).filter((name) => name !== "none").flatMap((name) => [name, colour(name)]), colour("none")];
  map.addLayer({ id: "cells-fill", type: "fill", source: "cells", paint: { "fill-color": byShade, "fill-opacity": 0.7 } });
  // A line keeps cells visible as dots at zooms where a 50 m hexagon is under a pixel.
  map.addLayer({
    id: "cells-line", type: "line", source: "cells",
    paint: { "line-color": byShade, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 3, 15, 1] },
  });
  map.addSource("towers", {
    type: "geojson", data: { type: "FeatureCollection", features: [] }, attribution: 'Torres: Anatel, <a href="https://opencellid.org">OpenCelliD</a> ' +
      '(<a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>)',
  });
  map.addLayer({
    id: "towers", type: "symbol", source: "towers",
    layout: {
      "icon-image": "tower", "icon-anchor": "bottom", "icon-allow-overlap": true, "icon-ignore-placement": true,
      "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 15, 1],
    },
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
  map.on("moveend", () => load(map));
  select.addEventListener("change", () => {
    render(map);
    explain(map, tilesShown(map));
  });
  showTowers.addEventListener("change", () => load(map));
  load(map);
});
