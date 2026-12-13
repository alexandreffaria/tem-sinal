// What the map says of a cell, in plain Portuguese: one line per carrier and when it was measured.
import { coarseShade, shade } from "./label.js";

/**
 * Names carriers by PLMN from [names] (carriers.json, which map/towers.js writes). A PLMN not in
 * it is "Outra operadora" with a number, the next one the first time it is named, so two such
 * carriers never read alike and one always reads the same.
 */
export function carrierNamer(names) {
  const unlisted = new Map();
  return (plmn) => {
    if (Object.hasOwn(names, plmn)) return names[plmn];
    if (!unlisted.has(plmn)) unlisted.set(plmn, unlisted.size + 1);
    return `Outra operadora ${unlisted.get(plmn)}`;
  };
}

/** Every shade, best first, with what it means. */
export const VERDICTS = {
  "signal-4": "Sinal ótimo",
  "signal-3": "Sinal bom",
  "signal-2": "Sinal médio",
  "signal-1": "Sinal fraco",
  "signal-0": "Sinal muito fraco",
  "signal-unknown": "Tem sinal",
  emergency: "Só chamadas de emergência",
  none: "Sem sinal",
};
const RANK = Object.keys(VERDICTS);

/**
 * One line per carrier in [cell], best first: its shade, name (by [carrierName], from
 * `carrierNamer`) and verdict. An overview cell ([coarse]) is shaded by the best spot inside it,
 * so its verdict says when only part of the area has it.
 */
export function carrierLines(cell, coarse, carrierName) {
  const lines = Object.entries(cell.carriers).map(([plmn, figures]) => {
    const which = coarse ? coarseShade(figures) : shade(figures);
    let verdict = VERDICTS[which];
    if (coarse && which !== "none") {
      const [signal, emergency, none] = figures;
      const spots = which === "emergency" ? emergency : signal;
      if (spots < signal + emergency + none) verdict += " em parte da área";
    }
    return { shade: which, name: carrierName(plmn), verdict };
  });
  return lines.sort((a, b) => RANK.indexOf(a.shade) - RANK.indexOf(b.shade) || a.name.localeCompare(b.name));
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto",
  "setembro", "outubro", "novembro", "dezembro"];

/** When a cell was last measured, from its month ("2026-10") and today: "este mês" or "outubro de 2026". */
export function measuredWhen(lastSeen, today) {
  const [year, month] = lastSeen.split("-").map(Number);
  if (year === today.getFullYear() && month === today.getMonth() + 1) return "Medido este mês";
  return `Medido em ${MONTHS[month - 1]} de ${year}`;
}
