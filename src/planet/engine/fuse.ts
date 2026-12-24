import { type LonLat, box, centre, km, unwrap } from "./geo.js";
import type { Hazard, Report, TrackPoint } from "./types.js";

/**
 * Two agencies' accounts of an earthquake are the same event when their time, place and size differ
 * by no more than agencies normally differ. Each difference is scaled by a typical spread and the
 * squares are summed; the gate is the 99.9% point of a chi-square with three degrees of freedom.
 */
const SPREAD = { seconds: 6, km: 30, magnitude: 0.35 };
export const GATE = 16.27;
export function mismatch(a: Report, b: Report) {
  if (!a.at || !b.at || a.magnitude === undefined || b.magnitude === undefined) return Infinity;
  return ((a.start - b.start) / 1000 / SPREAD.seconds) ** 2 + (km(a.at, b.at) / SPREAD.km) ** 2 + ((a.magnitude - b.magnitude) / SPREAD.magnitude) ** 2;
}

/** Pairs each GDACS earthquake with its USGS record, best fit first, each record used once. */
export function matchQuakes(usgs: Report[], gdacs: Report[], useIds = true) {
  const pairs: { u: Report; g: Report; score: number }[] = [];
  for (const g of gdacs)
    for (const u of usgs) {
      if (Math.abs(u.start - g.start) > 12e4) continue;
      const named = useIds && !!g.aliases?.length && (g.aliases.includes(u.id) || !!u.aliases?.some((a) => g.aliases!.includes(a)));
      const score = named ? 0 : mismatch(u, g);
      if (score <= GATE) pairs.push({ u, g, score });
    }
  pairs.sort((a, b) => a.score - b.score);
  const taken = new Set<string>(), out = new Map<string, Report>();
  for (const { u, g } of pairs) {
    if (taken.has(u.key) || taken.has(g.key)) continue;
    taken.add(u.key).add(g.key);
    out.set(u.key, g);
  }
  return out;
}

/**
 * Gardner and Knopoff (1974) windows: how far and how long after a main shock an event still counts
 * as its aftershock.
 */
export function aftershockWindow(magnitude: number) {
  return {
    km: 10 ** (0.1238 * magnitude + 0.983),
    days: magnitude >= 6.5 ? 10 ** (0.032 * magnitude + 2.7389) : 10 ** (0.5409 * magnitude - 0.547),
  };
}

export interface Group { id: string; hazard: Hazard; reports: Report[]; followers: Report[] }

const CELL = 0.5;
/** Half-degree cells touched by a report's area. Neighbouring cells count as touching. */
function cells(rings: LonLat[][]) {
  const out = new Set<string>();
  const add = (x: number, y: number) => out.add(`${((Math.floor(x / CELL) % 720) + 720) % 720},${Math.floor(y / CELL)}`);
  for (const raw of rings) {
    const ring = unwrap(raw);
    ring.forEach(([x, y], i) => {
      const [bx, by] = ring[(i + 1) % ring.length], steps = Math.ceil(Math.max(Math.abs(bx - x), Math.abs(by - y)) / CELL) || 1;
      for (let s = 0; s < steps; s++) add(x + ((bx - x) * s) / steps, y + ((by - y) * s) / steps);
    });
  }
  return out;
}

/** Joins warnings of one kind whose areas touch, whoever issued them, into one weather system. */
export function joinWarnings(reports: Report[]) {
  const parent = reports.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const owner = new Map<string, number>();
  const areas = reports.map((r) => cells(r.rings ?? []));
  areas.forEach((area, i) => {
    for (const c of area) {
      const [x, y] = c.split(",").map(Number);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
          const other = owner.get(`${reports[i].hazard}|${(x + dx + 720) % 720},${y + dy}`);
          if (other !== undefined) parent[find(i)] = find(other);
        }
    }
    for (const c of area) owner.set(`${reports[i].hazard}|${c}`, i);
  });
  const groups = new Map<number, Report[]>();
  reports.forEach((r, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), r]));
  return [...groups.values()];
}

const nearest = (at: LonLat, group: Report[]) =>
  Math.min(...group.flatMap((r) => (r.rings ?? []).flatMap((ring) => ring.map((p) => km(at, p)))), ...group.flatMap((r) => (r.at ? [km(at, r.at)] : [])));

/** Turns every issuer's reports into one list of events. `tracks` holds cyclone tracks by GDACS key. */
export function fuse(reports: Report[], tracks: Record<string, TrackPoint[]> = {}): Group[] {
  const out: Group[] = [];
  const quakes = reports.filter((r) => r.hazard === "earthquake");
  const usgs = quakes.filter((r) => r.source === "usgs"), gdacs = quakes.filter((r) => r.source === "gdacs");
  const matched = matchQuakes(usgs, gdacs), used = new Set([...matched.values()].map((r) => r.key));
  // GDACS copies quakes under magnitude 4.5 and drops some USGS later removes; those stand alone.
  const shocks = [...usgs.map((u) => [u, ...(matched.has(u.key) ? [matched.get(u.key)!] : [])]), ...gdacs.filter((g) => !used.has(g.key)).map((g) => [g])].sort((a, b) => b[0].magnitude! - a[0].magnitude!);
  const mains: Group[] = [];
  for (const shock of shocks) {
    const [lead] = shock;
    const main = mains.find((m) => {
      const w = aftershockWindow(m.reports[0].magnitude!), age = (lead.start - m.reports[0].start) / 864e5;
      return m.reports[0].magnitude! > lead.magnitude! && age > 0 && age < w.days && km(m.reports[0].at!, lead.at!) < w.km;
    });
    if (main) main.followers.push(lead);
    else mains.push({ id: lead.key, hazard: "earthquake", reports: shock, followers: [] });
  }
  out.push(...mains);

  const warned = reports.filter((r) => r.source === "nws" || r.source === "eccc");
  const systems = joinWarnings(warned.filter((r) => r.rings?.length));
  for (const g of reports.filter((r) => r.source === "gdacs" && r.hazard !== "earthquake")) {
    const mine = [g];
    if (g.hazard === "cyclone" || g.hazard === "flood") {
      const places = g.hazard === "cyclone" ? [...(tracks[g.key] ?? []).map((t) => t.at), ...(g.at ? [g.at] : [])] : g.at ? [g.at] : [];
      const limit = g.hazard === "cyclone" ? 500 : 200;
      for (let i = systems.length - 1; i >= 0; i--)
        if (systems[i][0].hazard === g.hazard && places.some((p) => nearest(p, systems[i]) < limit)) mine.push(...systems.splice(i, 1)[0]);
    }
    out.push({ id: g.key, hazard: g.hazard, reports: mine, followers: [] });
  }
  for (const s of systems) {
    // The longest-running warning names the group, so its link survives as neighbours come and go.
    s.sort((a, b) => (b.step ?? 0) - (a.step ?? 0) || a.start - b.start || (a.key < b.key ? -1 : 1));
    out.push({ id: [...s].sort((a, b) => a.start - b.start || (a.key < b.key ? -1 : 1))[0].key, hazard: s[0].hazard, reports: s, followers: [] });
  }
  return out;
}

export const groupCentre = (g: Group): LonLat | null => {
  if (g.reports[0].at && !g.reports[0].rings) return g.reports[0].at;
  const rings = g.reports.flatMap((r) => r.rings ?? []);
  return rings.length ? centre(box(rings)) : g.reports[0].at;
};
