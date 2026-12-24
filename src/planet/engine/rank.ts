import type { People } from "./people.js";
import type { Group } from "./fuse.js";
import type { CycloneShape, Exposure, Report } from "./types.js";
import { reach, ROMAN } from "./shaking.js";

/**
 * Consequence = log10(1 + people reached, weighted by how hard) + issuer's alert step.
 *
 * Weights are tenfold steps, the same spacing PAGER uses between alert levels. They are a judgement,
 * written here once, and shown beside every score.
 */
export const SHAKING = [
  { mmi: 5, weight: 0.001 },
  { mmi: 6, weight: 0.01 },
  { mmi: 7, weight: 0.1 },
  { mmi: 8, weight: 1 },
  { mmi: 9, weight: 10 },
];
const WIND: Record<number, number> = { 60: 0.001, 90: 0.01, 120: 0.1 };
/** A warning says harm may come, so its people count for far less than people already shaken. */
const WARNED = [0.0001, 0.0001, 0.001, 0.01];
const RADIUS: Partial<Record<Report["hazard"], number>> = { flood: 50, volcano: 30, wildfire: 10 };

export function shakingExposure(people: People, r: Pick<Report, "magnitude" | "depth" | "at">): Exposure {
  const depth = r.depth ?? 10, bands = SHAKING.map((b) => ({ ...b, km: reach(r.magnitude!, depth, b.mmi) })).reverse();
  const edges = bands.map((b) => b.km), counts = people.rings(r.at!, edges);
  return {
    method: "shaking",
    bands: bands.map((b, i) => ({ label: b.mmi === 9 ? "IX and above" : ROMAN[b.mmi], people: Math.round(counts[i]), weight: b.weight })).reverse(),
    basis: "Shaking from magnitude, depth and distance with the Allen, Wald and Worden (2012) relation, over Kontur's 22 km population hexagons. No soil or fault shape.",
  };
}

/** USGS PAGER's own count, from its shaking map: soils, fault shape and felt reports included. */
export const pagerExposure = (counts: number[]): Exposure => ({
  method: "shaking",
  bands: SHAKING.map((b) => ({ label: b.mmi === 9 ? "IX and above" : ROMAN[b.mmi], people: b.mmi === 9 ? counts[8] + counts[9] : counts[b.mmi - 1], weight: b.weight })),
  basis: "Counted by USGS PAGER on its shaking map. My own estimate uses only magnitude, depth and distance, which is all there is in the first minutes.",
});

export function exposureOf(people: People, g: Group, cyclone?: CycloneShape): Exposure | null {
  const [lead] = g.reports;
  if (g.hazard === "earthquake") return lead.at ? shakingExposure(people, lead) : null;
  const warned = g.reports.filter((r) => r.rings?.length);
  if (g.hazard === "cyclone" && cyclone?.winds.length) {
    const counts = cyclone.winds.map((w) => people.within(w.rings));
    return {
      method: "wind",
      bands: cyclone.winds.map((w, i) => ({ label: `${w.kmh} km/h`, people: Math.round(Math.max(0, counts[i] - (counts[i + 1] ?? 0))), weight: WIND[w.kmh] ?? 0.001 })),
      basis: "People inside the wind areas GDACS draws for the whole track, forecast included, over Kontur's population grid.",
    };
  }
  if (warned.length) {
    const bands = [0, 1, 2, 3].flatMap((step) => {
      const mine = warned.filter((r) => (r.step ?? 0) === step);
      const count = mine.length ? Math.round(people.within(mine.flatMap((r) => r.rings!))) : 0;
      return count ? [{ label: `under ${[...new Set(mine.map((r) => (r.source === "eccc" ? `${r.level ?? "unrated"} (ECCC)` : `${r.level ?? "unrated"} (NWS)`)))].join(" or ")}`, people: count, weight: WARNED[step] }] : [];
    });
    return { method: "warned area", bands, basis: "People inside the warned areas as the issuers drew them, over Kontur's population grid. Being warned is not being harmed." };
  }
  const radius = RADIUS[g.hazard];
  if (!radius || !lead.at) return null;
  return {
    method: "radius",
    bands: [{ label: `within ${radius} km`, people: Math.round(people.rings(lead.at, [radius])[0]), weight: WARNED[lead.step ?? 0] }],
    basis: `GDACS gives a centre point, not an outline, so this counts everyone within ${radius} km of it.`,
  };
}

export interface Score { value: number; weighted: number; step: number; by: Report | null }
export function score(exposure: Exposure | null, reports: Report[]): Score {
  const weighted = exposure ? exposure.bands.reduce((s, b) => s + b.people * b.weight, 0) : 0;
  const by = reports.reduce<Report | null>((best, r) => ((r.step ?? -1) > (best?.step ?? -1) ? r : best), null);
  // NWS and ECCC levels already set the weight of the warned area, so only event alerts add a step.
  const alerts = reports.filter((r) => r.source === "usgs" || r.source === "gdacs");
  const step = Math.max(0, ...alerts.map((r) => r.step ?? 0));
  return { value: Math.log10(1 + weighted) + step, weighted, step, by };
}
