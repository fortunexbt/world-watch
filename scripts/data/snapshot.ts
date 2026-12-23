// Takes the dated copy of the feeds that the page opens with and falls back to.
//   npm run snapshot
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { unpackZones } from "../../src/planet/data";
import { readCyclone, readQuake } from "../../src/planet/engine/extras";
import { readFeeds } from "../../src/planet/engine/feeds";
import type { History } from "../../src/planet/engine/history";
import { People } from "../../src/planet/engine/people";
import { type Snapshot, assess, drawZones, fingerprint } from "../../src/planet/engine/world";

const unpack = (name: string) => new Uint8Array(gunzipSync(readFileSync(`public/data/${name}`)));
const taken = Date.now(), feeds = await readFeeds(taken);
for (const { state } of feeds) console.log(state.source, state.ok ? `${state.count} reports` : `failed: ${state.error}`);
if (feeds.some((f) => !f.state.ok)) throw Error("a feed failed; the snapshot was left as it was");
const reports = drawZones(feeds.flatMap((f) => f.reports!), unpackZones(unpack("nws-zones.bin.gz")));
for (const r of reports) if (r.text && r.text.length > 900) r.text = r.text.slice(0, 900).replace(/\s+\S*$/, "") + " [...]";

const extras: Snapshot["extras"] = {}, histories: Record<string, History> = {};
const queue = reports.filter((r) => r.source === "usgs" || (r.hazard === "cyclone" && r.source === "gdacs"));
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let r = queue.shift(); r; r = queue.shift()) {
    try {
      if (r.source === "gdacs") extras[r.key] = { cyclone: await readCyclone(r) };
      else {
        const { history, shake } = await readQuake(r.id);
        histories[r.key] = history;
        if (shake) extras[r.key] = { shake };
      }
    } catch (e) { console.log("no detail for", r.key, String(e)); }
  }
}));
const incidents = assess(reports, extras, new People(unpack("people.bin.gz")));
const snapshot: Snapshot = { taken, states: feeds.map((f) => f.state), reports, extras, histories, exposures: Object.fromEntries(incidents.map((i) => [fingerprint(i), i.exposure])) };
writeFileSync("public/data/snapshot.json", JSON.stringify(snapshot));
console.log({ incidents: incidents.length, histories: Object.keys(histories).length, kilobytes: Math.round(readFileSync("public/data/snapshot.json").length / 1024) });
for (const i of incidents.slice(0, 14)) console.log(i.score.value.toFixed(2), i.hazard, i.reports.length, i.reports.map((r) => r.source).filter((s, k, a) => a.indexOf(s) === k).join("+"), i.reports[0].title, i.reports[0].place.slice(0, 50), i.exposure?.bands.map((b) => `${b.label}:${b.people}`).join(" "));
