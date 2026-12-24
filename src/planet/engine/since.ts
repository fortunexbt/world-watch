import type { Incident } from "./world.js";
import { headline } from "./wire.js";
import { ISSUER, type Source } from "./types.js";

/** What a reader last saw, small enough for localStorage. */
export interface Seen { time: number; items: Record<string, [headline: string, score: number, step: number, magnitude: number | null, sources: string]> }
export const remember = (incidents: Incident[], time: number): Seen => ({
  time,
  items: Object.fromEntries(incidents.map((i) => [i.id, [headline(i), Math.round(i.score.value * 100) / 100, i.score.step, i.reports[0].magnitude ?? null, [...new Set(i.reports.map((r) => r.source))].sort().join(",")]])),
});
export interface Change { id: string; text: string; weight: number; gone?: boolean }

export function changes(seen: Seen, incidents: Incident[], now: number): Change[] {
  const out: Change[] = [], live = new Set(incidents.map((i) => i.id));
  for (const i of incidents) {
    const was = seen.items[i.id], title = headline(i);
    if (!was) { out.push({ id: i.id, text: `New: ${title}`, weight: 10 + i.score.value }); continue; }
    const [, , step, magnitude, sources] = was, m = i.reports[0].magnitude ?? null;
    if (i.score.step !== step) out.push({ id: i.id, text: `${i.score.step > step ? "Raised" : "Lowered"} alert: ${title}`, weight: 20 + i.score.value });
    else if (m !== null && magnitude !== null && Math.abs(m - magnitude) >= 0.05) out.push({ id: i.id, text: `Corrected from ${magnitude.toFixed(1)}: ${title}`, weight: 15 + i.score.value });
    else {
      const joined = [...new Set(i.reports.map((r) => r.source))].filter((s) => !sources.split(",").includes(s));
      if (joined.length) out.push({ id: i.id, text: `${joined.map((s) => ISSUER[s as Source].short).join(" and ")} now reports it too: ${title}`, weight: 5 + i.score.value });
    }
  }
  for (const [id, [title, score]] of Object.entries(seen.items))
    // A quake older than the seven-day window has aged out, which is not news.
    if (!live.has(id) && !(id.startsWith("usgs:") && now - seen.time > 6048e5)) out.push({ id, text: `No longer listed: ${title}`, weight: score, gone: true });
  return out.sort((a, b) => b.weight - a.weight);
}
