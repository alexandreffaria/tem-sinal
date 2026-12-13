// Builds the tower files the map fetches and the carrier names it shows. The towers: in Brazil,
// Anatel's licensed mobile base stations; outside it, OpenCelliD's crowd-located cells. Reads
// Estacoes_SMP.csv (from estacoes_smp.zip on Anatel's open data) on stdin, the wikitext of
// Wikipedia's "Mobile network codes in ITU region" pages, which name the networks, and, when
// given, OpenCelliD's cell_towers.csv.gz. Writes one JSON file per tile into the folder given as
// the first argument, as <tile>.json, each a list of sites, and the networks' names by PLMN into
// the file given as the second.
//   unzip -p estacoes_smp.zip | node towers.js public/towers public/carriers.json networks.wiki [cell_towers.csv.gz]
// OpenCelliD's part is left out, with a warning, when its file can't be read or the files would be
// too big for GitHub Pages; Anatel's part is written either way. Nothing is written when the
// wikitext names no Brazilian network, so a failed download never publishes the map unnamed.
import { createReadStream } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createGunzip } from "node:zlib";
import * as h3 from "h3-js";
import { unlistedName } from "./public/describe.js";
import { TILE_RESOLUTION } from "./public/tiles.js";

/** Anatel's company names as the map names carriers; any other is shown as Anatel writes it. */
const OPERATORS = {
  VIVO: "Vivo", TIM: "TIM", CLARO: "Claro", OI: "Oi", ALGAR: "Algar", BRISANET: "Brisanet",
  "UNIFIQUE TELECOMUNICACOES S/A": "Unifique", SERCOMTEL: "Sercomtel",
};

/** Brazil's bounding box, with a margin; a position outside it is a mistake in the data. */
const BRAZIL = { south: -34.5, north: 6, west: -74.5, east: -28.5 };

/** Brazil's mobile country code: its networks' sites come from Anatel only. */
const BRAZIL_MCC = "724";

/** OpenCelliD's radio types as generations; CDMA2000 is counted with 2G, as Android does. */
const GENERATIONS = { GSM: "2G", CDMA: "2G", UMTS: "3G", LTE: "4G", NR: "5G" };
const GENERATION_ORDER = ["2G", "3G", "4G", "5G"];

/**
 * The H3 resolution OpenCelliD's cells are grouped at: an operator's cells in one hexagon (about
 * 150 m across) are one site, at the hexagon's centre. Their positions are estimates, so a finer
 * position would claim more than the data knows.
 */
const SITE_RESOLUTION = 10;

/** GitHub Pages publishes sites up to 1 GB; the tower files keep room for the page under it. */
const MAX_BYTES = 900e6;

/** Coordinates are kept to 5 decimals, about a metre: rows of one site differ only past that. */
const round = (degrees) => Math.round(degrees * 1e5) / 1e5;

/** The fields of one line of Anatel's CSV: separated by ";", where a field in quotes may hold ";". */
export function fields(line) {
  const out = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ";") { out.push(field); field = ""; }
    else field += c;
  }
  out.push(field);
  return out;
}

/** The plain text of a wikitext table cell: no references, templates, links' targets or markup. */
const plain = (text) => text
  .replace(/<ref[^>]*\/>/g, "").replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, "").replace(/\{\{[^{}]*\}\}/g, "")
  .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, "$1").replace(/\[https?:\/\/\S+ ([^\]]*)\]/g, "$1")
  .replace(/'{2,}/g, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

/** The name in a wikitext table cell, or "" for a placeholder the tables use ("No name", "Local", "test", "Unknown"). */
const named = (cell) => {
  const text = plain(cell);
  return /^(no name|local|test|unknown)$/i.test(text) ? "" : text;
};

/** The name Anatel's sites give the Brazilian network Wikipedia calls [name] ("Algar Telecom" is "Algar"). */
const anatelName = (name) =>
  Object.values(OPERATORS).find((operator) => name.split(" ")[0].toLowerCase() === operator.toLowerCase()) ?? name;

const COUNTRIES = new Intl.DisplayNames(["pt-BR"], { type: "region" });

/** A country's name in Portuguese from its ISO code, or [fallback] for a code that isn't one ("GE-AB", "AU/CC/CX"). */
function countryName(code, fallback) {
  try {
    return COUNTRIES.of(code);
  } catch {
    return fallback;
  }
}

/**
 * Network names by PLMN (MCC and MNC as written: "72406", "310410"), from Wikipedia's MCC/MNC
 * tables, their country headings ("==== [[Chile]] – CL ====") and rows ("| MCC || MNC || Brand ||
 * Operator || ..."): the brand, or the operator when there is none; a PLMN with only placeholders
 * is left out. The first row of a PLMN wins.
 * Brazil's networks have the names Anatel's sites have. A name that networks of more than one
 * country have is followed by the country, except in Brazil ("Claro", "Claro (Chile)").
 */
export function networkNames(wikitext) {
  const rows = new Map();
  let country = "";
  for (const line of wikitext.split("\n")) {
    const heading = /^={2,}(.*)\s–\s*([A-Z]{2}(?:[-/][A-Z]{2})*)\s*={2,}\s*$/.exec(line);
    if (heading) country = countryName(heading[2], plain(heading[1]).replace(/\s*\(.*\)$/, ""));
    const row = /^\|\s*(\d{3})\s*\|\|\s*(\d{2,3})\s*\|\|(.*)$/.exec(line);
    if (!row) continue;
    const [brand = "", operator = ""] = row[3].split("||");
    const name = named(brand) || named(operator);
    const brazil = row[1] === BRAZIL_MCC;
    const plmn = row[1] + row[2];
    if (name && !rows.has(plmn)) rows.set(plmn, { name: brazil ? anatelName(name) : name, country, brazil });
  }
  const countries = new Map();
  for (const { name, country } of rows.values()) countries.set(name, (countries.get(name) ?? new Set()).add(country));
  return new Map([...rows].map(([plmn, { name, country, brazil }]) =>
    [plmn, brazil || countries.get(name).size === 1 ? name : `${name} (${country})`]));
}

/**
 * Collects Anatel's rows (objects keyed by the CSV's header) into sites, one per position: each
 * site's operators, sorted by name, with the generations and bands (MHz) each one licenses there.
 */
export function anatel() {
  const sites = new Map();
  return {
    add(row) {
      const lat = Number.parseFloat(row["Latitude decimal"]);
      const lng = Number.parseFloat(row["Longitude decimal"]);
      if (!(lat >= BRAZIL.south && lat <= BRAZIL.north && lng >= BRAZIL.west && lng <= BRAZIL.east)) return false;
      const key = `${round(lat)},${round(lng)}`;
      let site = sites.get(key);
      if (!site) sites.set(key, site = { lat: round(lat), lng: round(lng), operators: new Map() });
      const company = row["Empresa Estação"].trim();
      const name = OPERATORS[company] ?? company;
      let operator = site.operators.get(name);
      if (!operator) site.operators.set(name, operator = { generations: new Set(), bands: new Set() });
      if (row["Geração"]) operator.generations.add(row["Geração"]);
      const band = Number.parseInt(row["Faixa Estação"], 10);
      if (Number.isFinite(band)) operator.bands.add(band);
      return true;
    },
    *sites() {
      for (const { lat, lng, operators } of sites.values()) {
        yield {
          lat, lng, source: "Anatel",
          operators: [...operators].sort(([a], [b]) => a.localeCompare(b, "pt-BR")).map(([name, { generations, bands }]) => ({
            name, generations: [...generations].sort(), bands: [...bands].sort((a, b) => a - b),
          })),
        };
      }
    },
  };
}

/**
 * Collects OpenCelliD's lines (radio,mcc,net,area,cell,unit,lon,lat,...) outside Brazil into
 * sites, one per hexagon at SITE_RESOLUTION, with each operator's generations there. An operator
 * is named by [names] (from `networkNames`), or by `unlistedName` when Wikipedia doesn't list it,
 * as the map names its measured cells.
 * OpenCelliD doesn't know a cell's band, so its sites list none.
 */
export function opencellid(names) {
  // OpenCelliD writes MNCs as numbers, so "01" and "001" are one code; the first PLMN listed wins.
  const byCode = new Map();
  for (const [plmn, name] of names) {
    const code = `${plmn.slice(0, 3)}-${Number(plmn.slice(3))}`;
    if (!byCode.has(code)) byCode.set(code, name);
  }
  // "<hexagon>\t<operator>" to the operator's generations there, one bit each, in GENERATION_ORDER.
  const found = new Map();
  return {
    add(line) {
      const [radio, mcc, net, , , , lon, lat] = line.split(",");
      const generation = GENERATION_ORDER.indexOf(GENERATIONS[radio]);
      if (generation < 0 || mcc === BRAZIL_MCC) return false;
      const lng = Number.parseFloat(lon);
      const latitude = Number.parseFloat(lat);
      if (!(Math.abs(latitude) <= 90 && Math.abs(lng) <= 180)) return false;
      const code = `${mcc}-${Number(net)}`;
      const key = `${h3.latLngToCell(latitude, lng, SITE_RESOLUTION)}\t${byCode.get(code) ?? unlistedName(mcc + net)}`;
      found.set(key, (found.get(key) ?? 0) | (1 << generation));
      return true;
    },
    *sites() {
      const hexagons = new Map();
      for (const [key, bits] of found) {
        const [hexagon, name] = key.split("\t");
        if (!hexagons.has(hexagon)) hexagons.set(hexagon, []);
        hexagons.get(hexagon).push({
          name, generations: GENERATION_ORDER.filter((_, i) => bits & (1 << i)), bands: [],
        });
      }
      for (const [hexagon, operators] of hexagons) {
        const [lat, lng] = h3.cellToLatLng(hexagon);
        yield { lat: round(lat), lng: round(lng), source: "OpenCelliD", operators: operators.sort((a, b) => a.name.localeCompare(b.name, "pt-BR")) };
      }
    },
  };
}

/** [sites] by the tile (H3 cell at TILE_RESOLUTION) they are in. */
export function byTile(sites) {
  const tiles = new Map();
  for (const site of sites) {
    const tile = h3.latLngToCell(site.lat, site.lng, TILE_RESOLUTION);
    if (!tiles.has(tile)) tiles.set(tile, []);
    tiles.get(tile).push(site);
  }
  return tiles;
}

/** Writes [tiles] into [out], one file per tile, holding the sites [keep] accepts; returns the sites and bytes written. */
async function write(out, tiles, keep = () => true) {
  let sites = 0;
  let bytes = 0;
  for (const [tile, list] of tiles) {
    const kept = list.filter(keep);
    const file = join(out, `${tile}.json`);
    if (kept.length === 0) {
      await rm(file, { force: true });
      continue;
    }
    const json = JSON.stringify(kept);
    sites += kept.length;
    bytes += Buffer.byteLength(json);
    await writeFile(file, json);
  }
  return { sites, bytes };
}

const warn = (message) => console.log(`::warning::${message}`);

/** Anatel's sites, from its CSV on stdin. */
async function readAnatel() {
  const sites = anatel();
  let header = null;
  let rows = 0;
  let skipped = 0;
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (header === null) {
      header = fields(line.replace(/^﻿/, ""));
      continue;
    }
    if (line === "") continue;
    rows++;
    const values = fields(line);
    if (values.length !== header.length || !sites.add(Object.fromEntries(header.map((name, i) => [name, values[i]])))) skipped++;
  }
  console.log(`Anatel: ${rows} rows, ${skipped} skipped`);
  return [...sites.sites()];
}

/** OpenCelliD's sites outside Brazil, from its gzipped CSV, named by [names]. */
async function readOpenCelliD(cellsFile, names) {
  const sites = opencellid(names);
  const gunzip = createGunzip();
  createReadStream(cellsFile).on("error", (error) => gunzip.destroy(error)).pipe(gunzip);
  let rows = 0;
  let kept = 0;
  for await (const line of createInterface({ input: gunzip, crlfDelay: Infinity })) {
    if (line === "" || line.startsWith("radio,")) continue;
    rows++;
    if (sites.add(line)) kept++;
  }
  console.log(`OpenCelliD: ${rows} rows, ${kept} outside Brazil`);
  if (kept === 0) throw new Error("no cells outside Brazil");
  return [...sites.sites()];
}

async function main(out, carriersFile, namesFile, cellsFile) {
  const names = networkNames(await readFile(namesFile, "utf8"));
  console.log(`Wikipedia: ${names.size} networks`);
  if (![...names.keys()].some((plmn) => plmn.startsWith(BRAZIL_MCC))) {
    throw new Error("the network names name no Brazilian network");
  }
  const fromAnatel = await readAnatel();
  let fromOpenCelliD = [];
  if (cellsFile) {
    try {
      fromOpenCelliD = await readOpenCelliD(cellsFile, names);
    } catch (error) {
      warn(`OpenCelliD left out: ${error.message}`);
    }
  }
  const tiles = byTile([...fromAnatel, ...fromOpenCelliD]);
  await mkdir(out, { recursive: true });
  let written = await write(out, tiles);
  if (written.bytes > MAX_BYTES) {
    warn(`OpenCelliD left out: the tower files would take ${Math.round(written.bytes / 1e6)} MB`);
    written = await write(out, tiles, (site) => site.source === "Anatel");
  }
  console.log(`${written.sites} sites in ${out}, ${Math.round(written.bytes / 1e6)} MB`);
  await writeFile(carriersFile, JSON.stringify(Object.fromEntries(names)));
  // A run that reads nothing (a changed file, a failed download) must not publish an empty layer.
  if (fromAnatel.length === 0) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(...process.argv.slice(2, 6));
