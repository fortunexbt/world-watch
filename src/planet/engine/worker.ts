import { packed, setBase, unpackZones } from "../data.js";
import { readCyclone, readQuake } from "./extras.js";
import { type FeedState, readFeeds } from "./feeds.js";
import type { History } from "./history.js";
import { People } from "./people.js";
import type { Exposure, Extras, Report } from "./types.js";
import { type Incident, type Snapshot, assess, drawZones, fingerprint } from "./world.js";

export interface Update { incidents: Incident[]; states: FeedState[]; histories: Record<string, History>; read: number; live: boolean }
const EVERY = 5 * 60000;
/** Histories re-read per round. The rest keep the copy they have and are read when opened. */
const PER_ROUND = 12;

self.onmessage = async ({ data: { snapshot: data, base } }: MessageEvent<{ snapshot: Snapshot; base: string }>) => {
  setBase(base);
  const bySource = new Map<string, Report[]>(), extras: Extras = { ...data.extras }, exposures: Record<string, Exposure | null> = { ...data.exposures };
  const versions = new Map(data.reports.map((r) => [r.key, r.updated]));
  for (const r of data.reports) bySource.set(r.source, [...(bySource.get(r.source) ?? []), r]);
  const [people, zones] = await Promise.all([packed("people.bin.gz").then((b) => new People(b)).catch(() => null), packed("nws-zones.bin.gz").then(unpackZones).catch(() => new Map())]);
  const round = async () => {
    const now = Date.now(), feeds = await readFeeds(now), states = feeds.map((f) => f.state), histories: Record<string, History> = {};
    for (const f of feeds) if (f.reports) bySource.set(f.state.source, drawZones(f.reports, zones));
    const reports = [...bySource.values()].flat();
    const send = () => {
      const incidents = assess(reports, extras, people, exposures);
      for (const i of incidents) exposures[fingerprint(i)] = i.rough;
      postMessage({ incidents, states, histories, read: now, live: states.some((s) => s.ok) } satisfies Update);
    };
    send();
    const stale = reports.filter((r) => versions.get(r.key) !== r.updated && ((r.source === "usgs" && r.magnitude! >= 4.5) || (r.source === "gdacs" && r.hazard === "cyclone"))).sort((a, b) => (b.magnitude ?? 9) - (a.magnitude ?? 9)).slice(0, PER_ROUND);
    await Promise.all(stale.map(async (r) => {
      try {
        if (r.source === "gdacs") extras[r.key] = { cyclone: await readCyclone(r) };
        else { const q = await readQuake(r.id); histories[r.key] = q.history; if (q.shake) extras[r.key] = { shake: q.shake }; }
        versions.set(r.key, r.updated);
      } catch { /* The next round asks again; until then the page shows the record without it. */ }
    }));
    if (stale.length) send();
  };
  const loop = async () => { try { await round(); } finally { setTimeout(loop, EVERY); } };
  void loop();
};
