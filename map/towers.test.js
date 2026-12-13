import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as h3 from "h3-js";
import { fields } from "./towers.js";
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

test("a quoted field may hold the separator", () => {
  assert.deepEqual(fields('a;"b; c";"d ""e""";'), ["a", "b; c", 'd "e"', ""]);
});

test("rows become one site per position, per tile, with each operator's generations and bands", () => {
  const out = mkdtempSync(join(tmpdir(), "towers-"));
  try {
    const log = execFileSync("node", [join(import.meta.dirname, "towers.js"), out], { input: CSV, encoding: "utf8" });
    assert.equal(log.trim(), "6 rows, 1 skipped, 2 sites in 2 tiles");

    const tile = h3.latLngToCell(-15.12345, -47.54321, TILE_RESOLUTION);
    assert.deepEqual(readdirSync(out).sort(), [`${tile}.json`, `${h3.latLngToCell(-25.5, -50.25, TILE_RESOLUTION)}.json`].sort());
    assert.deepEqual(JSON.parse(readFileSync(join(out, `${tile}.json`), "utf8")), [{
      lat: -15.12345, lng: -47.54321,
      operators: [
        { name: "Claro", generations: ["3G"], bands: [850] },
        { name: "Vivo", generations: ["4G", "5G"], bands: [700, 3500] },
      ],
    }]);
  } finally {
    rmSync(out, { recursive: true });
  }
});
