// Takes the dated copy of the feeds that the page falls back to when it can't reach the published one.
//   npm run snapshot
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { politely, takeSnapshot } from "../../src/live/snapshot";
import { unpackZones } from "../../src/planet/data";
import { People } from "../../src/planet/engine/people";

const unpack = (name: string) => new Uint8Array(gunzipSync(readFileSync(`public/data/${name}`)));
const { snapshot, incidents } = await takeSnapshot({ now: Date.now(), people: new People(unpack("people.bin.gz")), zones: unpackZones(unpack("nws-zones.bin.gz")), get: politely(), log: console.log });
writeFileSync("public/data/snapshot.json", JSON.stringify(snapshot));
console.log({ incidents: incidents.length, histories: Object.keys(snapshot.histories).length, kilobytes: Math.round(readFileSync("public/data/snapshot.json").length / 1024) });
for (const i of incidents.slice(0, 14)) console.log(i.score.value.toFixed(2), i.hazard, i.reports.length, i.reports.map((r) => r.source).filter((s, k, a) => a.indexOf(s) === k).join("+"), i.reports[0].title, i.reports[0].place.slice(0, 50), i.exposure?.bands.map((b) => `${b.label}:${b.people}`).join(" "));
