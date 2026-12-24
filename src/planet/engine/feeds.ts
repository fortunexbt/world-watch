import type { Hazard, Report } from "./types.js";
import { type LonLat, box, centre, simplify, unwrap } from "./geo.js";

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const time = (v: unknown) => {
  const t = Date.parse(text(v));
  return Number.isFinite(t) ? t : null;
};
/** GDACS writes UTC clock times without saying so. */
const utc = (v: unknown) => time(/(?:Z|[+-]\d\d:\d\d)$/.test(text(v)) ? v : text(v) + "Z");
const point = (c: unknown): LonLat | null =>
  Array.isArray(c) && num(c[0]) !== undefined && num(c[1]) !== undefined && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90
    ? [c[0], c[1]]
    : null;
const collection = (data: any, from: string): any[] => {
  if (data?.type !== "FeatureCollection" || !Array.isArray(data.features)) throw Error(`${from} sent something that is not a feature collection`);
  return data.features;
};

/** Outer rings of a polygon, thinned to about a kilometre. */
export function outerRings(geometry: any, tolerance = 0.01): LonLat[][] {
  const polygons = geometry?.type === "Polygon" ? [geometry.coordinates] : geometry?.type === "MultiPolygon" ? geometry.coordinates : [];
  return polygons
    .map((p: any) => (Array.isArray(p?.[0]) ? (p[0] as LonLat[]) : []))
    .filter((r: LonLat[]) => r.length > 3 && r.every((c) => point(c)))
    .map((r: LonLat[]) =>
      simplify(unwrap(r.map((c): LonLat => [c[0], c[1]])), tolerance).map(([x, y]): LonLat => [Math.round(x * 1e3) / 1e3, Math.round(y * 1e3) / 1e3]),
    );
}

const PAGER = ["green", "yellow", "orange", "red"];
/** USGS ComCat summary GeoJSON. */
export function parseUsgs(data: any): Report[] {
  const features = collection(data, "USGS");
  if (data.metadata?.count !== undefined && data.metadata.count !== features.length) throw Error("USGS sent a truncated feed");
  return features.flatMap((f: any): Report[] => {
    const p = f?.properties ?? {}, id = text(f?.id), at = point(f?.geometry?.coordinates);
    const start = num(p.time), magnitude = num(p.mag);
    if (!id || p.type !== "earthquake" || !start || !at || magnitude === undefined) return [];
    const step = PAGER.indexOf(p.alert);
    return [{
      key: `usgs:${id}`, source: "usgs", id, hazard: "earthquake",
      title: text(p.title), url: `https://earthquake.usgs.gov/earthquakes/eventpage/${encodeURIComponent(id)}`,
      start, end: start, updated: num(p.updated) ?? start, current: false, at, place: text(p.place),
      level: step < 0 ? null : `PAGER ${p.alert}`, step: step < 0 ? null : step,
      magnitude, magnitudeType: text(p.magType) || undefined, depth: num(f.geometry.coordinates[2]),
      reviewed: p.status === "reviewed", aliases: text(p.ids).split(",").filter(Boolean),
      tsunami: p.tsunami === 1, felt: num(p.felt),
    }];
  });
}

const GDACS_HAZARD: Record<string, Hazard> = { EQ: "earthquake", TC: "cyclone", FL: "flood", VO: "volcano", DR: "drought", WF: "wildfire" };
const GDACS_LEVEL = ["Green", "Orange", "Red"];
/** GDACS event list. Each event is one report; an episode is its revision number. */
export function parseGdacs(data: any): Report[] {
  return collection(data, "GDACS").flatMap((f: any): Report[] => {
    const p = f?.properties ?? {}, hazard = GDACS_HAZARD[text(p.eventtype)], start = utc(p.fromdate);
    if (!hazard || !Number.isSafeInteger(p.eventid) || start === null) return [];
    const id = `${p.eventtype}-${p.eventid}`, severity = text(p.severitydata?.severitytext), value = num(p.severitydata?.severity);
    const level = GDACS_LEVEL.indexOf(p.alertlevel);
    const current = p.iscurrent === "true" && hazard !== "earthquake";
    const depth = /Depth:\s*([\d.]+)\s*km/i.exec(severity);
    const quake = hazard === "earthquake";
    return [{
      key: `gdacs:${id}`, source: "gdacs", id, hazard,
      title: text(p.name) || text(p.description) || id,
      url: "https://www.gdacs.org/report.aspx?" + new URLSearchParams({ eventid: String(p.eventid), ...(Number.isSafeInteger(p.episodeid) ? { episodeid: String(p.episodeid) } : {}), eventtype: p.eventtype }),
      start, end: quake ? start : current ? null : utc(p.todate), updated: utc(p.datemodified) ?? start,
      current, at: point(f.geometry?.coordinates), place: text(p.country).replace(/\s+/g, " ").replace(/ ,/g, ","),
      level: level < 0 ? null : p.alertlevel, step: level < 0 ? null : [0, 2, 3][level],
      ...(quake && value !== undefined ? { magnitude: value } : {}),
      ...(quake && depth ? { depth: Number(depth[1]) } : {}),
      ...(hazard === "cyclone" && value !== undefined ? { windKmh: Math.round(value) } : {}),
      ...(hazard === "drought" && /in (\d+) km2/.test(severity) ? { areaKm2: Number(/in (\d+) km2/.exec(severity)![1]) } : {}),
      ...(hazard === "wildfire" && value !== undefined ? { areaKm2: value / 100 } : {}),
      aliases: text(p.sourceid) ? [text(p.sourceid)] : [],
      name: text(p.eventname) || undefined, severity: severity || undefined,
      affected: (Array.isArray(p.affectedcountries) ? p.affectedcountries : []).map((c: any) => text(c?.iso2).toUpperCase()).filter((c: string) => /^[A-Z]{2}$/.test(c)),
      episode: Number.isSafeInteger(p.episodeid) ? p.episodeid : undefined, upstream: text(p.source) || undefined,
    }];
  });
}

/** Land warnings only. Watches, advisories and marine warnings are left out: the first two are not yet warnings, and nobody lives in a marine zone. */
export const NWS_EVENTS: Record<string, Hazard> = {
  "Tornado Warning": "storm", "Severe Thunderstorm Warning": "storm", "Extreme Wind Warning": "wind", "High Wind Warning": "wind", "Dust Storm Warning": "wind",
  "Flash Flood Warning": "flood", "Flood Warning": "flood", "Coastal Flood Warning": "flood", "Storm Surge Warning": "flood", "Tsunami Warning": "flood",
  "Snow Squall Warning": "winter", "Blizzard Warning": "winter", "Winter Storm Warning": "winter", "Ice Storm Warning": "winter", "Lake Effect Snow Warning": "winter",
  "Extreme Cold Warning": "cold", "Extreme Heat Warning": "heat",
  "Hurricane Warning": "cyclone", "Tropical Storm Warning": "cyclone", "Typhoon Warning": "cyclone",
};
const CAP = ["Minor", "Moderate", "Severe", "Extreme"];
const VTEC = /^\/O\.([A-Z]{3})\.([A-Z]{4})\.([A-Z]{2})\.([A-Z])\.(\d{4})\./;
/** NWS active alerts. One report per VTEC event, taken from its latest message. */
export function parseNws(data: any): Report[] {
  const latest = new Map<string, Report>();
  for (const f of collection(data, "NWS")) {
    const p = f?.properties ?? {}, event = text(p.event), hazard = NWS_EVENTS[event], sent = time(p.sent);
    if (p.status !== "Actual" || !hazard || sent === null || !/^urn:oid:[\w.]+$/.test(text(p.id))) continue;
    const vtec = (Array.isArray(p.parameters?.VTEC) ? p.parameters.VTEC : []).map((v: unknown) => VTEC.exec(text(v))).find(Boolean) as RegExpExecArray | undefined;
    if (vtec && ["CAN", "EXP", "UPG"].includes(vtec[1])) continue;
    const first = Math.min(sent, ...(Array.isArray(p.references) ? p.references : []).map((r: any) => time(r?.sent) ?? sent));
    const zones = (Array.isArray(p.geocode?.UGC) ? p.geocode.UGC : []).map(text).filter((z: string) => /^[A-Z]{2}[ZC]\d{3}$/.test(z));
    // One VTEC event can go out as several messages covering different zones, so the zones are part of the identity.
    const id = vtec ? `${vtec[2]}.${vtec[3]}.${vtec[4]}.${vtec[5]}.${new Date(first).getUTCFullYear()}${f.geometry ? "" : `.${zones[0] ?? ""}`}` : text(p.id);
    const prior = latest.get(id);
    if (prior && prior.updated >= sent) continue;
    const rings = outerRings(f.geometry), step = CAP.indexOf(p.severity);
    latest.set(id, {
      key: `nws:${id}`, source: "nws", id, hazard, title: event, url: "https://api.weather.gov/alerts/" + text(p.id),
      start: time(p.onset) ?? first, end: time(p.ends) ?? time(p.expires), updated: sent, current: true,
      at: rings.length ? centre(box(rings)) : null, ...(rings.length ? { rings } : { zones }),
      place: text(p.areaDesc), level: step < 0 ? null : p.severity, step: step < 0 ? null : step,
      affected: [...new Set<string>((Array.isArray(p.geocode?.UGC) ? p.geocode.UGC : []).map((z: unknown) => "US-" + text(z).slice(0, 2)))],
      severity: [text(p.certainty), text(p.urgency)].filter(Boolean).join(", ").toLowerCase() || undefined,
      upstream: text(p.senderName) || undefined, text: text(p.description) || undefined, advice: text(p.instruction) || undefined,
    });
  }
  return [...latest.values()];
}

const ECCC_COLOUR = ["yellow", "orange", "red"];
export function ecccHazard(name: string): Hazard {
  if (/hurricane|tropical/i.test(name)) return "cyclone";
  if (/surge|rain|flood|tsunami/i.test(name) && !/freezing/i.test(name)) return "flood";
  if (/snow|winter|blizzard|freezing|ice|squall/i.test(name) && !/thunder/i.test(name)) return "winter";
  if (/thunder|tornado|hail/i.test(name)) return "storm";
  if (/wind|dust/i.test(name)) return "wind";
  if (/cold|frost/i.test(name)) return "cold";
  if (/heat/i.test(name)) return "heat";
  return "storm";
}
/** ECCC weather alerts: one report per warning per forecast region, as published. */
export function parseEccc(data: any): Report[] {
  const features = collection(data, "ECCC");
  if (data.numberMatched !== undefined && data.numberMatched !== features.length) throw Error("ECCC sent only part of its list");
  return features.flatMap((f: any): Report[] => {
    const p = f?.properties ?? {}, id = text(f?.id), name = text(p.alert_name_en), published = time(p.publication_datetime);
    if (p.alert_type !== "warning" || p.status_en === "ended" || !id || !name || published === null) return [];
    const rings = outerRings(f.geometry, 0.02), colour = ECCC_COLOUR.indexOf(p.risk_colour_en);
    if (!rings.length) return [];
    return [{
      key: `eccc:${id}`, source: "eccc", id, hazard: ecccHazard(name),
      title: name[0].toUpperCase() + name.slice(1), url: "https://api.weather.gc.ca/collections/weather-alerts/items/" + id,
      start: time(p.validity_datetime) ?? published, end: time(p.event_end_datetime) ?? time(p.expiration_datetime), updated: published, current: true,
      at: centre(box(rings)), rings, place: [text(p.feature_name_en), text(p.province)].filter(Boolean).join(", "),
      affected: text(p.province).split(/[,;/ ]+/).filter(Boolean).map((c) => "CA-" + c),
      level: colour < 0 ? null : p.risk_colour_en, step: colour < 0 ? null : colour + 1,
      text: text(p.alert_text_en) || undefined,
    }];
  });
}

const DAY = 864e5;
export const WINDOW = 7 * DAY;
export interface FeedState { source: Report["source"]; ok: boolean; at: number; count: number; error?: string }
type Fetch = (url: string) => Promise<any>;

const json: Fetch = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(45000), headers: { accept: "application/geo+json, application/json" } });
  if (!r.ok) throw Error(`answered ${r.status}`);
  return r.status === 204 ? null : r.json();
};
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const GDACS = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/";

export const FEEDS: Record<Report["source"], (now: number, get: Fetch) => Promise<Report[]>> = {
  usgs: async (_now, get) => parseUsgs(await get("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson")),
  gdacs: async (now, get) => {
    const range = `fromdate=${day(now - WINDOW)}&todate=${day(now + DAY)}&alertlevel=Green;Orange;Red`;
    const pages = async (list: string) => {
      const out: any[] = [];
      // The search returns at most 100 events a page and does not say how many there are.
      // After a full last page, the next one is an empty 204.
      for (let page = 1; page <= 5; page++) {
        const data = await get(`${GDACS}SEARCH?eventlist=${list}&${range}&pagenumber=${page}`);
        if (data === null && page > 1) break;
        out.push(...parseGdacs(data));
        if (data.features.length < 100) break;
      }
      return out;
    };
    const parts = await Promise.all([pages("EQ"), pages("TC;FL;VO"), get(`${GDACS}EVENTS4APP`).then(parseGdacs)]);
    return [...new Map(parts.flat().map((r) => [r.key, r])).values()];
  },
  nws: async (_now, get) => parseNws(await get(`https://api.weather.gov/alerts/active?status=actual&event=${encodeURIComponent(Object.keys(NWS_EVENTS).join(","))}`)),
  eccc: async (_now, get) => parseEccc(await get("https://api.weather.gc.ca/collections/weather-alerts/items?f=json&alert_type=warning&limit=1000")),
};

/** Reads every feed at once. One failing feed never hides the others. */
export async function readFeeds(now: number, get: Fetch = json) {
  const sources = Object.keys(FEEDS) as Report["source"][];
  return Promise.all(
    sources.map(async (source) => {
      try {
        const reports = (await FEEDS[source](now, get)).filter((r) => r.current || (r.end ?? r.start) >= now - WINDOW);
        return { reports, state: { source, ok: true, at: Date.now(), count: reports.length } as FeedState };
      } catch (e) {
        return { reports: null, state: { source, ok: false, at: Date.now(), count: 0, error: e instanceof Error ? e.message : String(e) } as FeedState };
      }
    }),
  );
}
export { json as getJson };
