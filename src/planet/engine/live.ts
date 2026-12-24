import type { LonLat } from "./geo.js";

/** What the globe shows of the world as it is now, beside the events. Nothing here has a past, so it is only drawn while the clock stands at now. */
export interface Satellite { name: string; epoch: number; /** Revolutions a day. */ motion: number; drift: number; eccentricity: number; /** Degrees from here on. */ inclination: number; node: number; perigee: number; anomaly: number }
export interface Aircraft { at: LonLat; heading: number | null; kmh: number; metres: number; type: string; call: string }
export type ShipKind = "Passenger ship" | "Cargo ship" | "Tanker";
export interface Ship { at: LonLat; heading: number | null; knots: number; kind: ShipKind }
export interface Ash { volcano: string; rings: LonLat[][]; topMetres: number; until: number }
export interface Launch { name: string; at: LonLat; time: number; pad: string; sure: boolean }
export interface Strike { at: LonLat; power: number }
export interface Sheet { width: number; height: number; values: Uint8Array }
export interface Parts { satellites: Satellite[]; aircraft: Aircraft[]; ships: Ship[]; ash: Ash[]; launches: Launch[] }
export type Part = keyof Parts;
export interface Layers extends Parts { clouds: Sheet; aurora: Sheet; lightning: Strike[] }
export type Layer = keyof Layers;
/** `at` is when the data was true, as near as its source says. */
export interface Reading<L extends Layer = Layer> { layer: L; at: number; count: number; data: Layers[L] }

const num = (v: unknown) => { const n = typeof v === "string" && v.trim() ? +v : v; return typeof n === "number" && Number.isFinite(n) ? n : undefined; };
const text = (v: unknown, most = 60) => (typeof v === "string" ? v.trim().slice(0, most) : "");
const place = (lon: unknown, lat: unknown): LonLat | null => { const x = num(lon), y = num(lat); return x === undefined || y === undefined || Math.abs(x) > 180 || Math.abs(y) > 90 ? null : [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]; };
const time = (v: unknown) => { const t = Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(text(v)) ? text(v) : `${text(v)}Z`); return Number.isFinite(t) ? t : null; };
const angle = (v: unknown, most = 359.99) => { const n = num(v); return n === undefined || n < 0 || n > most ? null : Math.round(n); };

/** CelesTrak general perturbations elements as CSV. */
export function parseSatellites(csv: string): Satellite[] {
  const [head, ...rows] = csv.trim().split(/\r?\n/), names = head.split(","), col = (r: string[], n: string) => r[names.indexOf(n)];
  if (!names.includes("MEAN_MOTION")) throw Error("CelesTrak sent something that is not an element table");
  return rows.flatMap((row) => {
    const r = row.split(","), epoch = time(col(r, "EPOCH")), v = ["MEAN_MOTION", "MEAN_MOTION_DOT", "ECCENTRICITY", "INCLINATION", "RA_OF_ASC_NODE", "ARG_OF_PERICENTER", "MEAN_ANOMALY"].map((n) => num(col(r, n)));
    if (epoch === null || v.some((x) => x === undefined) || v[0]! <= 0 || v[2]! < 0 || v[2]! >= 1) return [];
    return [{ name: text(col(r, "OBJECT_NAME")), epoch, motion: v[0]!, drift: v[1]!, eccentricity: v[2]!, inclination: v[3]!, node: v[4]!, perigee: v[5]!, anomaly: v[6]! }];
  });
}
/** adsb.lol's list of aircraft registered to armed forces and governments, those in the air with a recent position. */
export function parseAircraft(data: any): Aircraft[] {
  if (!Array.isArray(data?.ac)) throw Error("adsb.lol sent no aircraft list");
  return data.ac.flatMap((a: any) => {
    const at = place(a.lon, a.lat), feet = num(a.alt_baro) ?? num(a.alt_geom);
    if (!at || a.alt_baro === "ground" || feet === undefined || feet < 200 || (num(a.seen_pos) ?? 999) > 120 || /^(tisb|adsr)/.test(text(a.type))) return [];
    return [{ at, heading: angle(a.track), kmh: Math.round((num(a.gs) ?? 0) * 1.852), metres: Math.round((feet * 0.3048) / 100) * 100, type: text(a.t, 8), call: text(a.flight, 10) }];
  });
}
const shipKind = (type: unknown): ShipKind | null => { const n = num(type) ?? 0; return n >= 60 && n < 70 ? "Passenger ship" : n >= 70 && n < 80 ? "Cargo ship" : n >= 80 && n < 90 ? "Tanker" : null; };
/** Only working ships are kept, without names: small and private boats are somebody's whereabouts. */
export function parseShips(norway: any, finland: any, types: any, now: number): Ship[] {
  const out = new Map<number, Ship>(), kinds = new Map<number, ShipKind | null>((Array.isArray(types) ? types : []).map((v: any) => [v.mmsi, shipKind(v.shipType)]));
  const add = (id: unknown, kind: ShipKind | null | undefined, at: LonLat | null, seen: number | null, heading: unknown, knots: unknown) => {
    if (kind && at && num(id) && seen !== null && now - seen < 30 * 60000) out.set(num(id)!, { at, heading: angle(heading), knots: Math.min(60, Math.round(num(knots) ?? 0)), kind });
  };
  for (const f of finland?.features ?? []) add(f.properties?.mmsi, kinds.get(f.properties?.mmsi), place(f.geometry?.coordinates?.[0], f.geometry?.coordinates?.[1]), num(f.properties?.timestampExternal) ?? null, f.properties?.cog, f.properties?.sog);
  for (const f of norway?.features ?? []) { const p = f.properties ?? {}, c = f.geometry?.type === "Point" ? f.geometry.coordinates : f.geometry?.coordinates?.at?.(-1); add(p.mmsi, shipKind(p.ship_type), place(c?.[0], c?.[1]), time(p.date_time_utc), p.cog, p.speed); }
  return [...out.values()];
}
/** Volcanic ash areas from the world's aviation weather offices. */
export function parseAsh(data: any, now: number): Ash[] {
  if (!Array.isArray(data?.features)) throw Error("The aviation weather center sent no features");
  return data.features.flatMap((f: any) => {
    const p = f.properties ?? {}, until = time(p.validTimeTo), polygons = f.geometry?.type === "Polygon" ? [f.geometry.coordinates] : f.geometry?.type === "MultiPolygon" ? f.geometry.coordinates : [];
    const rings = polygons.map((q: any) => (q?.[0] ?? []).map((c: any) => place(c?.[0], c?.[1]))).filter((r: any[]) => r.length > 3 && r.every(Boolean)) as LonLat[][];
    if (p.hazard !== "VA" || until === null || until < now || !rings.length) return [];
    const volcano = text(p.qualifier).replace(/^(ERUPTION|MT|VOLCANO)\s+/i, "").replace(/^(MT|VOLCANO)\s+/i, "").toLowerCase().replace(/(^|[\s-])\S/g, (c) => c.toUpperCase());
    return [{ volcano: volcano || "Unnamed volcano", rings, topMetres: Math.round(((num(p.top) ?? 0) * 0.3048) / 100) * 100, until }];
  });
}
/** Launch Library 2, the next two weeks. Launches without a set day are left out. */
export function parseLaunches(data: any, now: number): Launch[] {
  if (!Array.isArray(data?.results)) throw Error("Launch Library sent no launches");
  return data.results.flatMap((l: any) => {
    const t = time(l.net), pad = l.pad ?? {}, at = place(pad.longitude, pad.latitude), status = num(l.status?.id);
    if (t === null || !at || t < now - 36e5 || t > now + 14 * 864e5 || (status !== 1 && status !== 2 && status !== 8 && status !== 6)) return [];
    return [{ name: text(l.name).split("|")[0].trim(), at, time: t, pad: text(pad.location?.name ?? pad.name, 80), sure: status === 1 || status === 6 }];
  });
}

const RAD = Math.PI / 180, MU = 398600.4418, J2 = 1.08262668e-3, EARTH = 6378.137, DAY = 864e5;
export const gmst = (t: number) => { const d = (t - Date.UTC(2000, 0, 1, 12)) / DAY; return (280.46061837 + 360.98564736629 * d) % 360; };
/**
 * Where a satellite is: a Kepler orbit whose plane and perigee turn with the Earth's bulge, plus the drag term in the elements.
 * Checked against a published position of the ISS in the tests. Good to tens of kilometres while the elements are days old.
 */
export function locate(s: Satellite, t: number): { at: LonLat; km: number } {
  const days = (t - s.epoch) / DAY, n = (s.motion * 2 * Math.PI) / 86400, a = Math.cbrt(MU / (n * n)), e = s.eccentricity, i = s.inclination * RAD, c = Math.cos(i);
  const pull = 1.5 * J2 * (EARTH / (a * (1 - e * e))) ** 2 * n, secs = days * 86400;
  const node = s.node * RAD - pull * c * secs, perigee = s.perigee * RAD + pull * (2 - 2.5 * Math.sin(i) ** 2) * secs;
  const m = (s.anomaly * RAD + 2 * Math.PI * (s.motion * days + s.drift * days * days)) % (2 * Math.PI);
  let E = m;
  for (let k = 0; k < 8; k++) E -= (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
  const v = Math.atan2(Math.sqrt(1 - e * e) * Math.sin(E), Math.cos(E) - e), u = perigee + v, r = a * (1 - e * Math.cos(E));
  // Maps give latitude by the vertical, which leans up to a fifth of a degree from the line to the Earth's centre.
  const round = Math.asin(Math.sin(i) * Math.sin(u)), lat = round / RAD + 0.1924 * Math.sin(2 * round), lon = (Math.atan2(c * Math.sin(u), Math.cos(u)) + node) / RAD - gmst(t);
  return { at: [((((lon + 180) % 360) + 360) % 360) - 180, lat], km: r - 6371 };
}

/** The aurora forecast as a one-degree world sheet, 0 to 255, first row at the north pole and first column at 180 west. */
export function auroraSheet(data: any): { sheet: Sheet; at: number } {
  const at = time(data?.["Forecast Time"]);
  if (!Array.isArray(data?.coordinates) || at === null) throw Error("SWPC sent no aurora grid");
  const values = new Uint8Array(360 * 181);
  for (const [lon, lat, chance] of data.coordinates) if (lon >= 0 && lon < 360 && Math.abs(lat) <= 90) values[(90 - lat) * 360 + ((lon + 180) % 360)] = Math.min(255, Math.round(Math.max(0, chance) * 2.55));
  return { sheet: { width: 360, height: 181, values }, at };
}
/**
 * Clouds from an infrared picture, where cold is bright. Cold ground is bright too, so each latitude is judged
 * against its own usual brightness. Pixels no satellite saw are black in the picture, or a flat white along a seam.
 */
export function cloudSheet(rgba: Uint8ClampedArray, width: number, height: number): Sheet {
  const values = new Uint8Array(width * height), usual = new Float32Array(height);
  for (let y = 0; y < height; y++) {
    const row: number[] = [];
    for (let x = 0; x < width; x += 4) { const v = rgba[(y * width + x) * 4]; if (v > 4 && v < 246) row.push(v); }
    usual[y] = row.length > 20 ? row.sort((a, b) => a - b)[Math.floor(row.length * 0.45)] : 255;
  }
  for (let y = 0; y < height; y++) {
    let base = 0, k = 0;
    for (let d = -12; d <= 12; d++) if (y + d >= 0 && y + d < height && usual[y + d] < 255) { base += usual[y + d]; k++; }
    if (!k) continue;
    base /= k;
    const south = y / height > 0.78;
    for (let x = 0; x < width; x++) {
      const v = rgba[(y * width + x) * 4];
      if (v > 4 && !(south && v > 225)) values[y * width + x] = Math.max(0, Math.min(255, ((v - base - 10) / Math.max(40, 215 - base)) * 255));
    }
  }
  return { width, height, values };
}
/** Coloured pixels of a lightning picture as points. A pixel is a small area with at least one flash in the frame's minutes. */
export function strikes(rgba: Uint8ClampedArray, width: number, height: number, box: { west: number; east: number; north: number; south: number }, keep: (at: LonLat) => boolean = () => true): Strike[] {
  const out: Strike[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 4;
    if (rgba[o + 3] < 128 || rgba[o] + rgba[o + 1] + rgba[o + 2] > 740) continue;
    const at: LonLat = [box.west + ((x + 0.5) / width) * (box.east - box.west), box.north - ((y + 0.5) / height) * (box.north - box.south)];
    // Both services colour from pale yellow for few flashes to dark red for many.
    if (keep(at)) out.push({ at, power: Math.min(1, 0.35 + (1 - rgba[o + 1] / 255) * 0.65) });
  }
  return out;
}
