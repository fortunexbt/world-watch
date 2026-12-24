import { type Part, type Parts, type Reading, parseAircraft, parseAsh, parseLaunches, parseSatellites, parseShips } from "../planet/engine/live.js";

type Get = (url: string, headers?: Record<string, string>) => Promise<Response>;
const MINUTE = 6e4;
/** Every address is fixed here. Nothing a visitor sends reaches one. */
const get: Get = async (url, headers) => {
  const r = await fetch(url, { headers: { "user-agent": "world-watch", ...headers }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw Error(`${new URL(url).host} answered ${r.status}`);
  return r;
};

/**
 * Feeds a browser may not read itself, or that ask to be read once for everybody. `every` is how long one
 * answer serves all visitors: adsb.lol allows 500 requests a day and CelesTrak one download per two-hourly update.
 */
export const PARTS: { [P in Part]: { every: number; read: (now: number, get: Get) => Promise<Parts[P]> } } = {
  aircraft: { every: 4 * MINUTE, read: async (_, get) => parseAircraft(await (await get("https://api.adsb.lol/v2/mil")).json()) },
  satellites: { every: 125 * MINUTE, read: async (_, get) => parseSatellites(await (await get("https://celestrak.org/NORAD/elements/gp.php?GROUP=visual&FORMAT=csv")).text()) },
  ash: { every: 10 * MINUTE, read: async (now, get) => parseAsh(await (await get("https://aviationweather.gov/api/data/isigmet?format=geojson")).json(), now) },
  launches: { every: 30 * MINUTE, read: async (now, get) => parseLaunches(await (await get("https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=30")).json(), now) },
  ships: {
    every: 10 * MINUTE,
    read: async (now, get) => {
      const fintraffic = { "digitraffic-user": "world-watch" }, json = (r: Response) => r.json();
      const [norway, finland, types] = await Promise.all([
        get("https://kystdatahuset.kystverket.no/ws/api/ais/realtime/geojson").then(json).catch(() => null),
        get("https://meri.digitraffic.fi/api/ais/v1/locations", fintraffic).then(json).catch(() => null),
        get("https://meri.digitraffic.fi/api/ais/v1/vessels", fintraffic).then(json).catch(() => null),
      ]);
      if (!norway && !(finland && types)) throw Error("neither ship service answered");
      return parseShips(norway, finland, types, now);
    },
  },
};
export const isPart = (name: string): name is Part => Object.hasOwn(PARTS, name);

export interface Shelf { get: (key: string) => Promise<unknown>; set: (key: string, value: unknown, seconds: number) => Promise<unknown> }
/** The last good answer stands in for a feed that is down, under its own time, for up to six readings or an hour. */
export async function readPart(part: Part, now: number, shelf: Shelf, from: Get = get): Promise<{ reading: Reading; seconds: number } | null> {
  const { every, read } = PARTS[part], old = (await shelf.get(part).catch(() => null)) as Reading | null | undefined, left = old ? every - (now - old.at) : 0;
  if (old && left > 0) return { reading: old, seconds: Math.ceil(left / 1000) };
  // A feed that just failed is left alone for a while, whatever the number of visitors.
  const rest = (await shelf.get(`${part}:rest`).catch(() => null)) as number | null, stands = Math.max(36e5, every * 6);
  if (!rest || rest < now) try {
    const data = await read(now, from), reading: Reading = { layer: part, at: now, count: data.length, data };
    await shelf.set(part, reading, Math.ceil((every + stands) / 1000)).catch(() => {});
    return { reading, seconds: Math.ceil(every / 1000) };
  } catch (e) {
    console.log(JSON.stringify({ live: part, failed: e instanceof Error ? e.message.slice(0, 120) : "unknown" }));
    await shelf.set(`${part}:rest`, now + Math.max(5 * MINUTE, every), Math.ceil(Math.max(5 * MINUTE, every) / 1000)).catch(() => {});
  }
  return old && now - old.at < every + stands ? { reading: old, seconds: 60 } : null;
}
