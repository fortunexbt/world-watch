import { type Group, fuse } from "./fuse.js";
import type { History } from "./history.js";
import type { LonLat } from "./geo.js";
import type { People } from "./people.js";
import type { Exposure, Extras, Report } from "./types.js";
import { type Score, exposureOf, pagerExposure, score } from "./rank.js";
import type { FeedState } from "./feeds.js";

/** `rough` is my own count before USGS published one; `exposure` is the count the page leads with. */
export interface Incident extends Group { exposure: Exposure | null; rough: Exposure | null; score: Score; extra: Extras[string] }
export interface Snapshot { taken: number; states: FeedState[]; reports: Report[]; extras: Extras; histories: Record<string, History>; exposures: Record<string, Exposure | null> }

/** Gives zone-only NWS warnings the outlines of their forecast zones. */
export function drawZones(reports: Report[], zones: Map<string, LonLat[][]>) {
  for (const r of reports) if (r.zones && !r.rings) {
    const rings = r.zones.flatMap((z) => zones.get(z) ?? []);
    if (rings.length) r.rings = rings;
  }
  return reports;
}

/** What an exposure depends on. A stored figure is reused only while this stays the same. */
export const fingerprint = (g: Group) => g.reports.map((r) => `${r.key}@${r.updated}`).sort().join("|");

/** The whole pipeline: join, count people, score, order by consequence. */
export function assess(reports: Report[], extras: Extras, people: People | null, known: Record<string, Exposure | null> = {}): Incident[] {
  const tracks = Object.fromEntries(Object.entries(extras).flatMap(([k, e]) => (e.cyclone ? [[k, e.cyclone.track]] : [])));
  return fuse(reports, tracks)
    .map((g): Incident => {
      const print = fingerprint(g), extra = extras[g.reports[0].key] ?? {};
      const rough = people ? exposureOf(people, g, extra.cyclone) : (known[print] ?? null), exposure = extra.shake?.pager ? pagerExposure(extra.shake.pager) : rough;
      return { ...g, exposure, rough, extra, score: score(exposure, g.reports) };
    })
    .sort((a, b) => b.score.value - a.score.value || b.reports[0].updated - a.reports[0].updated);
}
