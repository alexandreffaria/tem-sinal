import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import * as h3 from "h3-js";
import { fields, networkNames } from "./towers.js";
import { TILE_RESOLUTION } from "./public/tiles.js";

// Anatel's columns, as in Estacoes_SMP.csv; the rows are made up.
const HEADER = "Número Fistel;Número Estação;NumCnpjCpf;NumServico;Frequência (MHz);Banda_MHZ;Frequência Inicial;" +
  "Frequência Final;FreqTxMHz;FreqRxMHz;Designação Emissão;Número Ato;Data Validade;Entidade;NumSetor;Tecnologia;" +
  "Tipo de Tecnologia 5G;Latitude;Longitude;Latitude decimal;Longitude decimal;EnderecoEstacao;EndBairro;EndNumero;" +
  "EndComplemento;Cep;ClassInfraFisica;Data Primeiro Licenciamento;Data Licenciamento;AnoMesLic;Situacao;Caráter;" +
  "Empresa Estação;Faixa Estação;Subfaixa Estação;Geração;Código Nacional;Código IBGE;Município-UF;UF;Nome da UF";

function row({ lat, lng, company, band, generation, complement = "" }) {
  const values = Array(41).fill("");
  values[19] = String(lat);
  values[20] = String(lng);
  values[24] = complement;
  values[32] = company;
  values[33] = String(band);
  values[35] = generation;
  return values.join(";");
}

const CSV = [
  `﻿${HEADER}`,
  // One site, two operators, several rows each (sectors, bands).
  row({ lat: -15.12345, lng: -47.54321, company: "VIVO", band: 700, generation: "4G" }),
  row({ lat: -15.12345, lng: -47.54321, company: "VIVO", band: 3500, generation: "5G" }),
  row({ lat: -15.123451, lng: -47.543209, company: "VIVO", band: 700, generation: "4G" }),
  row({ lat: -15.12345, lng: -47.54321, company: "CLARO", band: 850, generation: "3G", complement: '"SALA 1; FUNDOS"' }),
  // Another site, far away.
  row({ lat: -25.5, lng: -50.25, company: "TIM", band: 1800, generation: "4G" }),
  // Outside Brazil: skipped.
  row({ lat: 16, lng: 42, company: "VIVO", band: 700, generation: "4G" }),
].join("\r\n");

// Rows of a made-up page of Wikipedia's MCC/MNC tables, with the markup they use.
const WIKITEXT = [
  "== National operators ==",
  "==== [[Brazil]] – BR ====",
  '{| class="wikitable sortable"',
  "! MCC !! MNC !! Brand !! Operator !! Status !! Bands (MHz) !! References and notes",
  "|-",
  "| 724 || 05 || Claro || [[Claro (mobile phone network)|Claro]] || Operational || LTE 700 ||",
  "|-",
  "| 724 || 32 || [[Algar Telecom]] || Algar Telecom S.A. || Operational || LTE 700 ||",
  "|-",
  "| 724 || 28 || No name ||  || Operational || Unknown ||",
  "|-",
  "| 724 || 99 || Local ||  || Operational || Unknown ||",
  "|-",
  "| 724 || 98 || UNKNOWN || Made-up Telecom S.A. || Operational || Unknown ||",
  "|}",
  "==== [[Chile]] – CL ====",
  "|-",
  "| 730 || 01 || [[Entel (Chile)|Entel]] || Entel PCS Telecomunicaciones S.A. || Operational || LTE 700 || <ref name=gsa/>",
  "|-",
  "| 730 || 03 || [[Claro Americas|Claro]]<ref>{{cite web |url=http://example.com/a |title=A}}</ref> || Claro Chile S.A. || Operational || 5G 3500 ||",
  "|-",
  "| 730 || 003 || Other || Another PLMN of one code || Operational || Unknown ||",
  "|-",
  "| 730 || 03 || Listed second || Same PLMN || Operational || Unknown ||",
  "|}",
  "==== [[Argentina]] – AR ====",
  "|-",
  "| 722 || 34 || || [https://example.com/ Telecom Personal S.A.] || Operational || Unknown ||",
  "|-",
  "| 722 || 310 || Claro || AMX Argentina S.A. || Operational || Unknown ||",
  "|-",
  "| 722 || 71 || test || test || Operational || Unknown ||",
  "|}",
  "==== [[French Antilles]] ([[France]]) – BL/GF/GP/MF/MQ ====",
  "|-",
  "| 340 || 01 || Claro || Made up || Operational || Unknown ||",
  "|}",
].join("\n");

/**
 * Runs the build on Anatel's CSV and [wikitext], and on [cells] when given (cut short when
 * [broken]); writes the towers into <out>/towers and the names into <out>/carriers.json.
 */
function build(out, { wikitext = WIKITEXT, cells = null, broken = false } = {}) {
  const names = join(out, "networks.wiki");
  writeFileSync(names, wikitext);
  const args = [join(import.meta.dirname, "towers.js"), join(out, "towers"), join(out, "carriers.json"), names];
  if (cells) {
    args.push(join(out, "cells.csv.gz"));
    writeFileSync(args.at(-1), broken ? gzipSync(cells).subarray(0, 40) : gzipSync(cells));
  }
  return execFileSync("node", args, { input: CSV, encoding: "utf8", stdio: "pipe" });
}

test("a quoted field may hold the separator", () => {
  assert.deepEqual(fields('a;"b; c";"d ""e""";'), ["a", "b; c", 'd "e"', ""]);
});

test("networks are named by PLMN, by brand or else operator, with the country where a name repeats, but not in Brazil", () => {
  // Placeholders aren't names: 72428, 72499 and 72271 have no other, so they are left out.
  assert.deepEqual(Object.fromEntries(networkNames(WIKITEXT)), {
    "72405": "Claro", "72432": "Algar", "72498": "Made-up Telecom S.A.",
    "73001": "Entel", "73003": "Claro (Chile)", "730003": "Other",
    "72234": "Telecom Personal S.A.", "722310": "Claro (Argentina)",
    "34001": "Claro (French Antilles)",
  });
});

test("rows become one site per position, per tile, with each operator's generations and bands", () => {
  const out = mkdtempSync(join(tmpdir(), "towers-"));
  try {
    const towers = join(out, "towers");
    const log = build(out);
    assert.equal(log.trim(), `Wikipedia: 9 networks\nAnatel: 6 rows, 1 skipped\n2 sites in ${towers}, 0 MB`);

    const tile = h3.latLngToCell(-15.12345, -47.54321, TILE_RESOLUTION);
    assert.deepEqual(readdirSync(towers).sort(), [`${tile}.json`, `${h3.latLngToCell(-25.5, -50.25, TILE_RESOLUTION)}.json`].sort());
    assert.deepEqual(JSON.parse(readFileSync(join(towers, `${tile}.json`), "utf8")), [{
      lat: -15.12345, lng: -47.54321, source: "Anatel",
      operators: [
        { name: "Claro", generations: ["3G"], bands: [850] },
        { name: "Vivo", generations: ["4G", "5G"], bands: [700, 3500] },
      ],
    }]);
    assert.deepEqual(JSON.parse(readFileSync(join(out, "carriers.json"), "utf8")), Object.fromEntries(networkNames(WIKITEXT)));
  } finally {
    rmSync(out, { recursive: true });
  }
});

test("wikitext that names no Brazilian network writes nothing", () => {
  const out = mkdtempSync(join(tmpdir(), "towers-"));
  try {
    assert.throws(() => build(out, { wikitext: WIKITEXT.split("==== [[Chile]]")[1] }), /no Brazilian network/);
    assert.deepEqual(readdirSync(out), ["networks.wiki"]);
  } finally {
    rmSync(out, { recursive: true });
  }
});

/** The rounded centre of the site hexagon (H3 resolution 10) that [lat], [lng] is in. */
function siteAt(lat, lng) {
  const [centreLat, centreLng] = h3.cellToLatLng(h3.latLngToCell(lat, lng, 10));
  return { lat: Math.round(centreLat * 1e5) / 1e5, lng: Math.round(centreLng * 1e5) / 1e5 };
}

// OpenCelliD's columns, as in cell_towers.csv.gz; the cells are made up.
const shared = siteAt(-33.2, -70.1);
const cell = (radio, mcc, net, lat, lng) => `${radio},${mcc},${net},1,1,0,${lng},${lat},1000,5,1,1700000000,1700000000,0`;
const CELLS = [
  "radio,mcc,net,area,cell,unit,lon,lat,range,samples,changeable,created,updated,averageSignal",
  // One site, two operators: cells in one hexagon, about 11 m apart.
  cell("LTE", 730, 1, shared.lat, shared.lng),
  cell("GSM", 730, 1, shared.lat + 0.0001, shared.lng),
  cell("NR", 730, 3, shared.lat, shared.lng + 0.0001),
  // Another site, far away, of a network Wikipedia doesn't list.
  cell("UMTS", 734, 4, -12.5, -69.5),
  // A Brazilian network, which only Anatel's sites show, and a radio with no generation.
  cell("LTE", 724, 5, -12.6, -69.6),
  cell("WIMAX", 730, 1, -33.3, -70.2),
].join("\n");

test("OpenCelliD's cells outside Brazil become one site per hexagon, with each operator's generations", () => {
  const out = mkdtempSync(join(tmpdir(), "towers-"));
  try {
    const log = build(out, { cells: CELLS });
    assert.match(log, /^OpenCelliD: 6 rows, 4 outside Brazil$/m);
    assert.match(log, /^4 sites in /m);

    const read = (site) => JSON.parse(readFileSync(join(out, "towers", `${h3.latLngToCell(site.lat, site.lng, TILE_RESOLUTION)}.json`), "utf8"));
    assert.deepEqual(read(shared), [{
      ...shared, source: "OpenCelliD",
      operators: [
        { name: "Claro (Chile)", generations: ["5G"], bands: [] },
        { name: "Entel", generations: ["2G", "4G"], bands: [] },
      ],
    }]);
    const far = siteAt(-12.5, -69.5);
    assert.deepEqual(read(far), [{
      ...far, source: "OpenCelliD", operators: [{ name: "Operadora 734-4", generations: ["3G"], bands: [] }],
    }]);
  } finally {
    rmSync(out, { recursive: true });
  }
});

test("a broken OpenCelliD download is left out and Anatel's sites are still written", () => {
  const out = mkdtempSync(join(tmpdir(), "towers-"));
  try {
    const log = build(out, { cells: CELLS, broken: true });
    assert.match(log, /^::warning::OpenCelliD left out: /m);
    assert.match(log, /^2 sites in /m);
    assert.equal(readdirSync(join(out, "towers")).length, 2);
  } finally {
    rmSync(out, { recursive: true });
  }
});
