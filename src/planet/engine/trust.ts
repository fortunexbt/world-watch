import { type History, type Level, LEVELS, asKnown, lossAt } from "./history.js";
import { km } from "./geo.js";

/**
 * How far a published number has moved by the time it settled, given what kind of number it is and
 * how old it was. Nothing is fitted: these are counts of what happened to past events.
 */
export type Kind = "early" | "body" | "moment" | "local";
export const KIND_NAME: Record<Kind, string> = {
  early: "tsunami-centre magnitudes",
  body: "body-wave magnitudes",
  moment: "moment magnitudes",
  local: "local magnitudes",
};
export function kindOf(type: string): Kind {
  const t = type.toLowerCase();
  if (t === "mwp" || t === "mi" || t === "mwpd") return "early";
  if (t.startsWith("mb")) return "body";
  if (t.startsWith("mw")) return "moment";
  return "local";
}

/** Upper edges of the age bands in minutes, and the age inside each at which past events are read. */
export const AGES = [
  { until: 15, read: 12, label: "in the first 15 minutes" },
  { until: 30, read: 24, label: "15 to 30 minutes old" },
  { until: 60, read: 45, label: "30 minutes to an hour old" },
  { until: 180, read: 110, label: "one to three hours old" },
  { until: 1440, read: 720, label: "three hours to a day old" },
  { until: 10080, read: 4320, label: "one day to a week old" },
];
export const ageBand = (minutes: number) => { const i = AGES.findIndex((a) => minutes < a.until); return i < 0 ? AGES.length - 1 : i; };

/** Tenths of a magnitude moved, mapped to how many events moved that much. */
export type Moves = Record<string, number>;
export interface Trust {
  events: number;
  span: [string, string];
  magnitude: Record<Kind, Moves[]>;
  /** Kilometres the epicentre moved: [median, 90th percentile, count] per age band. */
  shift: Record<Kind, ([number, number, number] | null)[]>;
  /** loss[band][published level][settled level] */
  loss: number[][][];
  /** Real past events drawn behind the live one: kind, then minutes and tenths still to move. */
  traces: { kind: Kind; steps: [number, number][] }[];
  storms: { hours: number; median: number; p90: number; n: number }[];
}

export const moved = (m: Moves) => Object.entries(m).map(([k, v]) => [Number(k), v] as const).sort((a, b) => a[0] - b[0]);
export const size = (m: Moves) => Object.values(m).reduce((s, v) => s + v, 0);
export const movedAtLeast = (m: Moves, tenths: number) => moved(m).reduce((s, [k, v]) => s + (Math.abs(k) >= tenths ? v : 0), 0);

/** Smallest range of moves holding at least `share` of past events, cut evenly from both tails. */
export function range(m: Moves, share: number): [number, number] {
  const rows = moved(m), total = size(m), tail = ((1 - share) / 2) * (total + 1);
  if (!total) return [NaN, NaN];
  let lo = rows[0][0], hi = rows.at(-1)![0], sum = 0;
  for (const [k, v] of rows) { sum += v; if (sum > tail) { lo = k; break; } }
  sum = 0;
  for (const [k, v] of [...rows].reverse()) { sum += v; if (sum > tail) { hi = k; break; } }
  return [lo, hi];
}

export const tenths = (settled: number, published: number) => Math.round((settled - published) * 10);
const quantile = (v: number[], q: number) => v[Math.min(v.length - 1, Math.floor(q * v.length))];

/** Reads one past event at every age band and compares each reading with where it settled. */
export function readings(h: History) {
  const last = asKnown(h.origins, Infinity), loss = lossAt(h.losses, Infinity);
  if (!last) return [];
  return AGES.map((age, band) => {
    const t = h.origin + age.read * 60000, then = asKnown(h.origins, t), level = lossAt(h.losses, t);
    return {
      band,
      published: then,
      moved: then && tenths(last.magnitude, then.magnitude),
      kind: then && kindOf(then.type),
      km: then && km(then.at, last.at),
      loss: level && loss ? ([level.level, loss.level] as [Level, Level]) : null,
    };
  });
}

export function buildTrust(histories: History[], span: [string, string], storms: Trust["storms"] = [], traceCount = 700): Trust {
  const kinds: Kind[] = ["early", "body", "moment", "local"];
  const empty = <T>(make: () => T) => Object.fromEntries(kinds.map((k) => [k, AGES.map(make)])) as Record<Kind, T[]>;
  const magnitude = empty<Moves>(() => ({})), distances = empty<number[]>(() => []);
  const loss = AGES.map(() => LEVELS.map(() => LEVELS.map(() => 0)));
  for (const h of histories)
    for (const r of readings(h)) {
      if (r.kind && r.moved !== null && r.km !== null) {
        const cell = magnitude[r.kind][r.band];
        cell[r.moved] = (cell[r.moved] ?? 0) + 1;
        distances[r.kind][r.band].push(r.km);
      }
      if (r.loss) loss[r.band][LEVELS.indexOf(r.loss[0])][LEVELS.indexOf(r.loss[1])]++;
    }
  const shift = Object.fromEntries(kinds.map((k) => [k, distances[k].map((v): [number, number, number] | null => {
    if (!v.length) return null;
    v.sort((a, b) => a - b);
    return [Math.round(quantile(v, 0.5)), Math.round(quantile(v, 0.9)), v.length];
  })])) as Trust["shift"];
  const traces = histories.flatMap((h) => {
    const settled = asKnown(h.origins, Infinity);
    if (!settled) return [];
    const steps: [number, number][] = [];
    for (const { time } of h.origins) {
      const k = asKnown(h.origins, time)!, off = tenths(k.magnitude, settled.magnitude);
      if (steps.at(-1)?.[1] !== off) steps.push([Math.round((time - h.origin) / 60000), off]);
    }
    return [{ kind: kindOf(asKnown(h.origins, h.origins[0].time)!.type), steps }];
  });
  // Every k-th event, so the drawn sample has the same share of steady and restless ones as the count.
  const every = Math.max(1, traces.length / traceCount);
  return { events: histories.length, span, magnitude, shift, loss, traces: traces.filter((_, i) => Math.floor(i / every) !== Math.floor((i - 1) / every)), storms };
}
