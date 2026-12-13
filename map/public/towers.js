// The map's towers (built by map/towers.js): Anatel's licensed sites in Brazil and OpenCelliD's estimated
// sites outside it, shown for the chosen carrier.

/** The towers of [sites] where [carrier] (a name, as `carrierName` gives) has a station. */
export function towerFeatures(sites, carrier) {
  const out = [];
  for (const site of sites) {
    if (!site.operators.some((operator) => operator.name === carrier)) continue;
    out.push({
      type: "Feature",
      properties: { key: siteKey(site) },
      geometry: { type: "Point", coordinates: [site.lng, site.lat] },
    });
  }
  return { type: "FeatureCollection", features: out };
}

/** The key a site is found by from its marker. */
export const siteKey = (site) => `${site.lat},${site.lng}`;

/** "4G" or "2G, 3G e 4G". */
const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} e ${items.at(-1)}`);

/** One line per operator at [site], [carrier] first: its name and the generations it has there. */
export function towerLines(site, carrier) {
  return [...site.operators]
    .sort((a, b) => (b.name === carrier) - (a.name === carrier) || a.name.localeCompare(b.name))
    .map((operator) => ({ name: operator.name, generations: list(operator.generations) }));
}
