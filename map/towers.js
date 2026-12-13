// Builds the tower files the map fetches from Anatel's licensed mobile base stations: reads
// Estacoes_SMP.csv (from estacoes_smp.zip on Anatel's open data) on stdin and writes one JSON file
// per tile into the folder given as the only argument, as <tile>.json, each a list of sites.
//   unzip -p estacoes_smp.zip | node towers.js public/towers
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import * as h3 from "h3-js";
import { TILE_RESOLUTION } from "./public/tiles.js";

/** Anatel's company names as the map names carriers; any other is shown as Anatel writes it. */
const OPERATORS = {
  VIVO: "Vivo", TIM: "TIM", CLARO: "Claro", OI: "Oi", ALGAR: "Algar", BRISANET: "Brisanet",
  "UNIFIQUE TELECOMUNICACOES S/A": "Unifique", SERCOMTEL: "Sercomtel",
};

/** Brazil's bounding box, with a margin; a position outside it is a mistake in the data. */
const BRAZIL = { south: -34.5, north: 6, west: -74.5, east: -28.5 };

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

/**
 * Collects rows (objects keyed by the CSV's header) into sites, one per position: each site's
 * operators, best known first, with the generations and bands (MHz) each one licenses there.
 */
export function collect() {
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
    /** The sites by the tile (H3 cell at TILE_RESOLUTION) they are in. */
    tiles() {
      const tiles = new Map();
      for (const { lat, lng, operators } of sites.values()) {
        const tile = h3.latLngToCell(lat, lng, TILE_RESOLUTION);
        if (!tiles.has(tile)) tiles.set(tile, []);
        tiles.get(tile).push({
          lat, lng,
          operators: [...operators].sort(([a], [b]) => a.localeCompare(b)).map(([name, { generations, bands }]) => ({
            name, generations: [...generations].sort(), bands: [...bands].sort((a, b) => a - b),
          })),
        });
      }
      return tiles;
    },
  };
}

async function main(out) {
  const sites = collect();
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
  const tiles = sites.tiles();
  await mkdir(out, { recursive: true });
  let count = 0;
  for (const [tile, list] of tiles) {
    count += list.length;
    await writeFile(join(out, `${tile}.json`), JSON.stringify(list));
  }
  console.log(`${rows} rows, ${skipped} skipped, ${count} sites in ${tiles.size} tiles`);
  // A run that reads nothing (a changed file, a failed download) must not publish an empty layer.
  if (count === 0) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv[2] ?? "towers");
