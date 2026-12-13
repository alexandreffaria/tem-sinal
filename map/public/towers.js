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

/**
 * The carrier menu's choices, as [value, name] pairs by name: each measured PLMN in [plmns], named
 * by [carrierName] in PLMN order, then each operator of [sites] (the sites in view) that no
 * measured carrier is named as, with its name as the value, so a carrier with towers and no
 * measured cells can be chosen. [kept], the value chosen now or null, is offered too, so a chosen
 * carrier with only towers stays chosen when its towers leave the view.
 */
export function carrierChoices(plmns, sites, carrierName, kept) {
  const choices = new Map([...plmns].sort().map((plmn) => [plmn, carrierName(plmn)]));
  const named = new Set(choices.values());
  const offer = (name) => {
    if (!named.has(name)) choices.set(name, name);
    named.add(name);
  };
  for (const site of sites) for (const { name } of site.operators) offer(name);
  if (kept !== null && !choices.has(kept)) offer(kept);
  return [...choices].sort(([, a], [, b]) => a.localeCompare(b));
}

/**
 * The value the carrier menu shows among [choices] (as `carrierChoices` gives them), where
 * [plmns] are the measured PLMNs and [current] is the value shown now, or null before the menu
 * first fills. [current] stays while it is offered and either [picked] (the person chose it) or
 * measured. A carrier name no longer offered becomes the measured PLMN with that name. Otherwise
 * the first measured carrier, and a carrier with only towers when nothing is measured.
 */
export function carrierChoice(choices, plmns, current, picked) {
  const measured = choices.filter(([value]) => plmns.has(value));
  if (choices.some(([value]) => value === current) && (picked || plmns.has(current))) return current;
  const named = measured.find(([, name]) => name === current);
  return (named ?? measured[0] ?? choices[0])[0];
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
