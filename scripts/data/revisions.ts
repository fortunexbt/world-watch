// Collects the published revision history of past earthquakes from USGS ComCat (public domain).
//   npx tsx scripts/data/revisions.ts
// Every M5.3+ event in two years, plus a seeded random sample of M4 to M5.3. The floor sits below
// the M4.5 of the live feed so events that were later revised down are not missing from the record.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { historyUrl, parseHistory } from "../../src/planet/engine/history";

const FROM = "2024-09-01", TO = "2026-09-15", SMALL = 800;
const raw = process.env.REVISIONS_CACHE ?? "eval/revisions/raw.jsonl";
const list = async (query: string) => {
  const out: string[] = [];
  for (let offset = 1; ; offset += 15000) {
    const r = await fetch(`https://earthquake.usgs.gov/fdsnws/event/1/query?format=text&eventtype=earthquake&orderby=time-asc&limit=15000&offset=${offset}&starttime=${FROM}&endtime=${TO}&${query}`);
    if (r.status === 204) break;
    if (!r.ok) throw Error(`catalogue ${r.status}`);
    const rows = (await r.text()).trim().split("\n").slice(1);
    out.push(...rows.map((l) => l.split("|")[0]));
    if (rows.length < 15000) break;
  }
  return out;
};
const large = await list("minmagnitude=5.3"), small = await list("minmagnitude=4&maxmagnitude=5.299");
let seed = 20261223;
const random = () => ((seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0) >>> 0) / 2 ** 32;
const picked = small.map((id) => [random(), id] as const).sort((a, b) => a[0] - b[0]).slice(0, SMALL).map(([, id]) => id);
const want = [...large.map((id) => [id, "all"] as const), ...picked.map((id) => [id, "sample"] as const)];
const done = new Set(existsSync(raw) ? readFileSync(raw, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l).id) : []);
console.log({ large: large.length, small: small.length, picked: picked.length, cached: done.size });
const queue = want.filter(([id]) => !done.has(id));
let ok = 0, failed = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [id, set] = next;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const r = await fetch(historyUrl(id), { signal: AbortSignal.timeout(90000) });
        if (!r.ok) throw Error(String(r.status));
        const event: any = await r.json();
        appendFileSync(raw, JSON.stringify({ ...parseHistory(event), id, set, shown: { magnitude: event.properties.mag, type: event.properties.magType, alert: event.properties.alert, at: event.geometry.coordinates } }) + "\n");
        if (++ok % 100 === 0) console.log(ok, "read,", queue.length, "left");
        break;
      } catch (e) {
        if (attempt === 3) { failed++; console.log("failed", id, String(e)); }
        await new Promise((s) => setTimeout(s, 3000 * (attempt + 1)));
      }
    }
  }
}));
console.log({ ok, failed });
