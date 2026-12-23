// Ground truth for joining agencies: GDACS names the USGS record behind each of its earthquakes.
//   npx tsx scripts/data/matches.ts
// Stores both agencies' versions of the same weeks so the join can be scored with those names hidden.
import { writeFileSync } from "node:fs";
import { parseGdacs, parseUsgs } from "../../src/planet/engine/feeds";

const FROM = "2026-10-01", TO = "2026-11-15";
const get = async (url: string): Promise<any> => {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(60000) }); if (!r.ok) throw Error(String(r.status)); return await r.json(); }
    catch (e) { if (i === 3) throw e; await new Promise((s) => setTimeout(s, 2500 * (i + 1))); }
  }
};
const listed: any[] = [];
for (let page = 1; ; page++) {
  const g = await get(`https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=EQ&fromdate=${FROM}&todate=${TO}&alertlevel=Green;Orange;Red&pagenumber=${page}`);
  listed.push(...parseGdacs(g));
  if (g.features.length < 100) break;
}
const gdacs = [...new Map(listed.map((r) => [r.key, r])).values()], queue = [...gdacs];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let r = queue.shift(); r; r = queue.shift()) {
    const d = await get(`https://www.gdacs.org/gdacsapi/api/events/geteventdata?eventtype=EQ&eventid=${r.id.slice(3)}`);
    r.aliases = [String(d.properties.sourceid ?? "")].filter(Boolean);
  }
}));
const usgs = parseUsgs(await get(`https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&eventtype=earthquake&minmagnitude=4&starttime=${FROM}&endtime=${TO}T23:59:59`));
const slim = (r: any) => ({ key: r.key, source: r.source, id: r.id, hazard: r.hazard, start: r.start, at: r.at, magnitude: r.magnitude, depth: r.depth, aliases: r.aliases, step: r.step });
writeFileSync("eval/revisions/matches.json", `{"from":"${FROM}","to":"${TO}",\n"gdacs":[\n${gdacs.map((r) => JSON.stringify(slim(r))).join(",\n")}\n],\n"usgs":[\n${usgs.map((r) => JSON.stringify(slim(r))).join(",\n")}\n]}\n`);
console.log({ gdacs: gdacs.length, named: gdacs.filter((r) => r.aliases?.length).length, usgs: usgs.length });
