// Measures how far GDACS cyclone bulletins put a storm from where it went, using their own later bulletins.
//   npx tsx scripts/data/tracks.ts
// Every 2026 storm with at least five bulletins; up to six earlier bulletins of each, evenly spaced.
import { writeFileSync } from "node:fs";
import { cycloneUrl, parseCyclone, trackErrors } from "../../src/planet/engine/cyclone";

const FROM = "2026-01-01", TO = "2026-12-01";
const get = async (url: string): Promise<any> => {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw Error(String(r.status));
      return await r.json();
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise((s) => setTimeout(s, 2500 * (attempt + 1)));
    }
  }
};
const storms: any[] = [];
for (let page = 1; ; page++) {
  const g = await get(`https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC&fromdate=${FROM}&todate=${TO}&alertlevel=Green;Orange;Red&pagenumber=${page}`);
  storms.push(...g.features.map((f: any) => f.properties));
  if (g.features.length < 100) break;
}
const queue = storms.filter((s) => s.episodeid >= 5 && s.iscurrent !== "true").sort((a, b) => a.eventid - b.eventid);
const out: { storm: string; id: number; source: string; errors: { hours: number; km: number }[] }[] = [];
let failed = 0;
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let s = queue.shift(); s; s = queue.shift()) {
    try {
      const truth = parseCyclone(await get(cycloneUrl(s.eventid, s.episodeid))).track, errors = [];
      const picks = new Set(Array.from({ length: 6 }, (_, i) => 1 + Math.round((i * (s.episodeid - 2)) / 5)));
      for (const episode of picks) {
        try { errors.push(...trackErrors(parseCyclone(await get(cycloneUrl(s.eventid, episode))), truth)); } catch { failed++; }
      }
      out.push({ storm: s.eventname, id: s.eventid, source: s.source, errors });
      if (out.length % 10 === 0) console.log(out.length, "storms");
    } catch (e) { failed++; console.log("failed", s.eventname, String(e)); }
  }
}));
out.sort((a, b) => a.id - b.id);
writeFileSync("eval/revisions/tracks.json", "[\n" + out.map((o) => JSON.stringify(o)).join(",\n") + "\n]\n");
const by = new Map<number, number[]>();
for (const { errors } of out) for (const e of errors) by.set(e.hours, [...(by.get(e.hours) ?? []), e.km]);
for (const [h, v] of [...by].sort((a, b) => a[0] - b[0])) if (v.length > 9) { v.sort((a, b) => a - b); console.log(`${h} h  n=${v.length}  median ${v[v.length >> 1]} km  p90 ${v[Math.floor(v.length * 0.9)]} km`); }
console.log({ storms: out.length, failed });
