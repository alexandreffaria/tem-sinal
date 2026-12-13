// The way to the nearest signal: of the cells loaded, the nearest where the chosen carrier has
// signal, and the nearest where at least emergency calls get through, from where you are.
import { label } from "./label.js";

/** Earth's mean radius, in metres. */
const EARTH = 6371008.8;
const rad = (degrees) => (degrees * Math.PI) / 180;

/** The distance in metres between two points, by the haversine formula. */
export function distance(from, to) {
  const dLat = rad(to.lat - from.lat);
  const dLng = rad(to.lng - from.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.sqrt(a));
}

const DIRECTIONS = ["norte", "nordeste", "leste", "sudeste", "sul", "sudoeste", "oeste", "noroeste"];

/** The direction from one point to another, as one of 8, from the initial bearing. */
export function direction(from, to) {
  const dLng = rad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(rad(to.lat));
  const x = Math.cos(rad(from.lat)) * Math.sin(rad(to.lat)) - Math.sin(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.cos(dLng);
  const bearing = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return DIRECTIONS[Math.round(bearing / 45) % 8];
}

/** A cell's centre counts as where you are when it is this close, in metres: a cell is ~50 m across. */
export const HERE = 50;

/**
 * Of [cells] (published cells, each `{h3, carriers}`), the nearest to [here] where [plmn] has
 * signal and the nearest where it has at least emergency calls, each `{lat, lng, metres}` or
 * null. `centre(h3)` gives a cell's centre as `[lat, lng]` (h3-js's cellToLatLng).
 */
export function nearest(cells, plmn, here, centre) {
  let signal = null;
  let emergency = null;
  for (const cell of cells) {
    const figures = cell.carriers[plmn];
    if (!figures) continue;
    const which = label(figures);
    if (which === "none") continue;
    const [lat, lng] = centre(cell.h3);
    const found = { lat, lng, metres: distance(here, { lat, lng }) };
    if (!emergency || found.metres < emergency.metres) emergency = found;
    if (which === "signal" && (!signal || found.metres < signal.metres)) signal = found;
  }
  return { signal, emergency };
}

/** "350 m" or "1,2 km". */
export function metresText(metres) {
  if (Math.round(metres / 10) * 10 < 1000) return `${Math.max(10, Math.round(metres / 10) * 10)} m`;
  return `${(metres / 1000).toFixed(1).replace(".", ",")} km`;
}

/**
 * What the map says of the way to the nearest signal from [here]: one line for signal, and one
 * for emergency calls when they get through nearer than signal; none found is one line too. The
 * lines carry no full stop.
 */
export function nearestLines({ signal, emergency }, here) {
  const where = (found) => (found.metres <= HERE ? "aqui" : `a ${metresText(found.metres)} para ${direction(here, found)}`);
  if (!emergency) return ["Nenhum sinal medido perto daqui"];
  const lines = [signal ? `Sinal ${where(signal)}` : "Nenhum sinal medido perto daqui"];
  if (!signal || emergency.metres < signal.metres) lines.push(`Só emergência ${where(emergency)}`);
  return lines;
}
