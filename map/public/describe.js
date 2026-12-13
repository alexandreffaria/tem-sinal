// What the map says of a cell, in plain Portuguese and English: one line per carrier and when it was measured.
import { coarseShade, shade } from "./label.js";

/**
 * The name of a network carriers.json doesn't list, from its PLMN: "Operadora 734-4" for 73404.
 * The MNC is read as a number, as OpenCelliD writes it, so a network's measured cells and its
 * towers (map/towers.js) share this name.
 */
export const unlistedName = (plmn) => `Operadora ${plmn.slice(0, 3)}-${Number(plmn.slice(3))}`;

/** Names carriers by PLMN from [names] (carriers.json, which map/towers.js writes), else by `unlistedName`. */
export function carrierNamer(names) {
  return (plmn) => (Object.hasOwn(names, plmn) ? names[plmn] : unlistedName(plmn));
}

/** Every shade, best first, with what it means in Portuguese (`pt`) and English (`en`). */
export const VERDICTS = {
  "signal-4": { pt: "Sinal ótimo", en: "Great signal" },
  "signal-3": { pt: "Sinal bom", en: "Good signal" },
  "signal-2": { pt: "Sinal médio", en: "Fair signal" },
  "signal-1": { pt: "Sinal fraco", en: "Weak signal" },
  "signal-0": { pt: "Sinal muito fraco", en: "Very weak signal" },
  "signal-unknown": { pt: "Tem sinal", en: "Has signal" },
  emergency: { pt: "Só chamadas de emergência", en: "Emergency calls only" },
  none: { pt: "Sem sinal", en: "No signal" },
};
const RANK = Object.keys(VERDICTS);

/**
 * One line per carrier in [cell], best first: its shade, name (by [carrierName], from
 * `carrierNamer`) and verdict (`{pt, en}`). An overview cell ([coarse]) is shaded by the best spot
 * inside it, so its verdict says when only part of the area has it.
 */
export function carrierLines(cell, coarse, carrierName) {
  const lines = Object.entries(cell.carriers).map(([plmn, figures]) => {
    const which = coarse ? coarseShade(figures) : shade(figures);
    let verdict = VERDICTS[which];
    if (coarse && which !== "none") {
      const [signal, emergency, none] = figures;
      const spots = which === "emergency" ? emergency : signal;
      if (spots < signal + emergency + none) {
        verdict = { pt: `${verdict.pt} em parte da área`, en: `${verdict.en} in part of the area` };
      }
    }
    return { shade: which, name: carrierName(plmn), verdict };
  });
  return lines.sort((a, b) => RANK.indexOf(a.shade) - RANK.indexOf(b.shade) || a.name.localeCompare(b.name));
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto",
  "setembro", "outubro", "novembro", "dezembro"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December"];

/**
 * When a cell was last measured, from its month ("2026-10") and today, as `{pt, en}`: "Medido este
 * mês" or "Medido em outubro de 2026".
 */
export function measuredWhen(lastSeen, today) {
  const [year, month] = lastSeen.split("-").map(Number);
  if (year === today.getFullYear() && month === today.getMonth() + 1) {
    return { pt: "Medido este mês", en: "Measured this month" };
  }
  return { pt: `Medido em ${MONTHS[month - 1]} de ${year}`, en: `Measured in ${MONTHS_EN[month - 1]} ${year}` };
}
