import type { LonLat } from "../planet/engine/geo.js";
import { readCyclone, readQuake } from "../planet/engine/extras.js";
import { type FeedState, readFeeds } from "../planet/engine/feeds.js";
import type { People } from "../planet/engine/people.js";
import type { Past } from "../planet/engine/place.js";
import { FELT } from "../planet/engine/place.js";
import { intensity } from "../planet/engine/shaking.js";
import type { Report } from "../planet/engine/types.js";
import { type Incident, type Snapshot, assess, drawZones, fingerprint } from "../planet/engine/world.js";

export type Get = (url: string) => Promise<any>;
/** NWS asks every client to say who it is. One more try covers a dropped connection without leaning on a service that is down. */
export const politely = (rest = 5000): Get => async (url) => {
  const ask = async () => {
    const r = await fetch(url, { signal: AbortSignal.timeout(90000), headers: { "user-agent": "world-watch (+https://github.com/fortunexbt/world-watch)", accept: "application/geo+json, application/json, text/csv" } });
    if (!r.ok) throw Object.assign(Error(`answered ${r.status}`), { final: r.status < 500 });
    return r.status === 204 ? null : /csv/.test(r.headers.get("content-type") ?? "") ? r.text() : r.json();
  };
  try { return await ask(); } catch (e: any) { if (e?.final) throw e; await new Promise((r) => setTimeout(r, rest)); return ask(); }
};

const lasting = (r: Report, now: number) => r.end === null || r.end > now || r.hazard === "earthquake";
/**
 * The page's stored copy of the feeds. What the last copy already holds on an unchanged record is kept, so an earthquake's history
 * is asked for once a revision. A feed that fails leaves its last records standing, and the copy is then as old as they are.
 */
export async function takeSnapshot({ now, people, zones, get, was, log = () => {} }: { now: number; people: People; zones: Map<string, LonLat[][]>; get: Get; was?: Snapshot | null; log?: (line: string) => void }): Promise<{ snapshot: Snapshot; incidents: Incident[] }> {
  const feeds = await readFeeds(now, get), reports: Report[] = [], states: FeedState[] = [];
  for (const { reports: mine, state } of feeds) {
    const old = was?.states.find((s) => s.source === state.source);
    log(`${state.source}: ${state.ok ? `${state.count} reports` : `failed, ${state.error}`}`);
    if (!mine && !old) throw Error(`${state.source} failed and there is no earlier copy of it`);
    reports.push(...(mine ?? was!.reports.filter((r) => r.source === state.source && lasting(r, now))));
    states.push(mine ? { ...state, at: now } : { ...old!, ok: false });
  }
  drawZones(reports, zones);
  for (const r of reports) if (r.text && r.text.length > 900) r.text = r.text.slice(0, 900).replace(/\s+\S*$/, "") + " [...]";

  const extras: Snapshot["extras"] = {}, histories: Snapshot["histories"] = {}, before = new Map((was?.reports ?? []).map((r) => [r.key, r.updated])), queue: Report[] = [];
  let asked = 0;
  const keep = (r: Report) => { if (was?.extras[r.key]) extras[r.key] = was.extras[r.key]; if (was?.histories[r.key]) histories[r.key] = was.histories[r.key]; };
  for (const r of reports) if (r.source === "usgs" || (r.hazard === "cyclone" && r.source === "gdacs")) {
    keep(r);
    if (before.get(r.key) !== r.updated || !(r.source === "usgs" ? histories[r.key] : extras[r.key])) queue.push(r);
  }
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      asked++;
      try {
        if (r.source === "gdacs") extras[r.key] = { cyclone: await readCyclone(r, get) };
        else { const { history, shake } = await readQuake(r.id, get); histories[r.key] = history; if (shake) extras[r.key] = { shake }; }
      } catch (e) { log(`no detail for ${r.key}: ${e instanceof Error ? e.message : e}`); }
    }
  }));
  log(`${asked} records read in detail, ${Object.keys(histories).length} histories held`);
  const incidents = assess(reports, extras, people);
  return { incidents, snapshot: { taken: Math.min(...states.map((s) => s.at)), states, reports, extras, histories, exposures: Object.fromEntries(incidents.map((i) => [fingerprint(i), i.rough])) } };
}

/** The year's earthquakes that could be felt anywhere, newest first, so the page can say which was the last to reach a place without telling anybody which place. */
export interface Year { taken: number; quakes: Past[] }
export async function takeYear(now: number, get: Get): Promise<Year> {
  const from = new Date(now - 365 * 864e5).toISOString().slice(0, 10), [head, ...rows] = String(await get(`https://earthquake.usgs.gov/fdsnws/event/1/query?format=csv&minmagnitude=4.5&eventtype=earthquake&orderby=time&starttime=${from}`)).trim().split("\n");
  if (!head.startsWith("time,latitude,longitude,depth,mag,magType,nst,gap,dmin,rms,net,id,") || rows.length < 1000) throw Error("USGS sent a year of earthquakes in another shape");
  return {
    taken: now,
    quakes: rows.flatMap((row): Past[] => {
      const [time, lat, lon, depth, mag, , , , , , , id] = row.split(","), deep = Math.max(0, Math.round(+depth || 0)), at = Date.parse(time);
      return Number.isFinite(at) && /^\w+$/.test(id) && intensity(+mag, Math.max(1, deep)) >= FELT ? [[Math.round(at / 6e4), Math.round(+mag * 10), deep, Math.round(+lon * 100), Math.round(+lat * 100), id]] : [];
    }),
  };
}
