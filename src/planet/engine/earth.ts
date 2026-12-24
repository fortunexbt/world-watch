import { AK135 } from "./ak135.js";

/**
 * First-arrival travel times through ak135, by ray tracing.
 *
 * Between two tabulated radii the speed follows v = a·r^b (Mohorovičić's law), for which the time
 * and distance integrals of a ray with parameter p have closed forms in u = r/v (Bullen):
 *   Δ = [acos(p/u₁) − acos(p/u₂)] / (1 − b),  T = [√(u₁²−p²) − √(u₂²−p²)] / (1 − b)
 * so nothing is integrated numerically.
 */
const SURFACE = 6371, CMB = 6371 - 2891.5;
export type Phase = "P" | "S";
interface Shell { top: number; bottom: number; uTop: number; uBottom: number; k: number }

function shells(phase: Phase): Shell[] {
  const column = phase === "P" ? 1 : 2, out: Shell[] = [];
  for (let i = 1; i < AK135.length; i++) {
    const a = AK135[i - 1], b = AK135[i], v1 = a[column], v2 = b[column];
    const top = SURFACE - a[0], bottom = Math.max(1e-6, SURFACE - b[0]);
    if (top - bottom < 1e-3) continue;
    if (!v1 || !v2) break;
    const slope = Math.log(v1 / v2) / Math.log(top / bottom);
    out.push({ top, bottom, uTop: top / v1, uBottom: bottom / v2, k: 1 / (1 - slope) });
  }
  return out;
}
const MODEL = { P: shells("P"), S: shells("S") };

/** Angle and time of a ray going down from radius `from` to its turning point, or to `floor`. */
function descend(list: Shell[], p: number, from: number, floor = 0) {
  let angle = 0, time = 0;
  for (const s of list) {
    if (s.bottom >= from - 1e-9) continue;
    if (s.top <= floor + 1e-9) return { angle, time, turned: false, radius: floor };
    let uTop = s.uTop, uBottom = s.uBottom;
    const u = (r: number) => s.uTop * (r / s.top) ** (1 / s.k);
    if (from < s.top) uTop = u(from);
    let end = s.bottom;
    if (floor > s.bottom) { end = floor; uBottom = u(floor); }
    if (uTop <= p) return { angle, time, turned: true, radius: Math.min(from, s.top) };
    const lower = Math.max(uBottom, p);
    const a = Math.sqrt(uTop * uTop - p * p), b = Math.sqrt(Math.max(0, lower * lower - p * p));
    angle += s.k * (Math.acos(p / uTop) - Math.acos(Math.min(1, p / lower)));
    time += s.k * (a - b);
    if (uBottom <= p) return { angle, time, turned: true, radius: end };
  }
  return { angle, time, turned: true, radius: 0 };
}

const STEP = 0.25;
export interface Curve {
  /** Seconds to each distance in steps of STEP degrees; NaN where no ray arrives. */
  mantle: Float64Array;
  /** P through the core, first arriving beyond the shadow. Empty of finite values for S. */
  core: Float64Array;
}

/** Travel-time curve for a source at `depth` km. */
export function curve(phase: Phase, depth: number): Curve {
  const list = MODEL[phase];
  let source = SURFACE - Math.min(Math.max(depth, 0), 700);
  // A source exactly on a discontinuity belongs to the shell above it.
  if (depth > 0 && AK135.some(([d]) => Math.abs(SURFACE - d - source) < 1e-6)) source += 0.001;
  const n = 180 / STEP + 1;
  const mantle = new Float64Array(n).fill(NaN), core = new Float64Array(n).fill(NaN);
  const put = (table: Float64Array, a: [number, number], b: [number, number]) => {
    const [lo, hi] = a[0] < b[0] ? [a, b] : [b, a];
    for (let i = Math.ceil(lo[0] / STEP - 1e-9); i * STEP <= hi[0] + 1e-9 && i < n; i++) {
      const f = hi[0] === lo[0] ? 0 : (i * STEP - lo[0]) / (hi[0] - lo[0]);
      const t = lo[1] + f * (hi[1] - lo[1]);
      if (!(table[i] <= t)) table[i] = t;
    }
  };
  // Ray parameters concentrate where the model has kinks: sample every shell's own u range.
  const ps = new Set<number>();
  let uSource = Infinity;
  for (const s of list) {
    const lo = Math.min(s.uTop, s.uBottom), hi = Math.max(s.uTop, s.uBottom);
    for (let i = 0; i <= 12; i++) ps.add(lo + ((hi - lo) * i) / 12);
    if (source <= s.top && source > s.bottom) uSource = s.uTop * (source / s.top) ** (1 / s.k);
  }
  for (let i = 1; i < 200; i++) ps.add(uSource * Math.sin((i / 200) * (Math.PI / 2)));
  const sorted = [...ps].filter((p) => p > 0).sort((a, b) => b - a);
  const cmb = list.find((s) => Math.abs(s.bottom - CMB) < 1)?.uBottom ?? list.at(-1)!.uBottom;

  // Straight up from the source, which is the whole story close to the epicentre.
  let last: [number, number] | null = null;
  if (source < SURFACE)
    for (let i = 0; i <= 400; i++) {
      const p = uSource * Math.sin((i / 400) * (Math.PI / 2)) * 0.9999999;
      const leg = descend(list, p, SURFACE, source);
      if (leg.turned) break;
      const at: [number, number] = [(leg.angle * 180) / Math.PI, leg.time];
      if (last) put(mantle, last, at);
      last = at;
    }
  else mantle[0] = 0;

  // Down, around and up. The steepest upward ray and the first downward one leave the source
  // together, horizontally, so the branch carries on from where the upward sweep ended.
  let previous: { at: [number, number]; core: boolean } | null = last && { at: last, core: false };
  for (const p of sorted) {
    if (p >= uSource) continue;
    const down = descend(list, p, source), up = descend(list, p, SURFACE);
    if (!down.turned || !up.turned) continue;
    const isCore = p < cmb;
    if (isCore && phase === "S") break;
    let degrees = ((down.angle + up.angle) * 180) / Math.PI;
    if (degrees > 180) degrees = 360 - degrees;
    const at: [number, number] = [degrees, down.time + up.time];
    if (previous && previous.core === isCore && Math.abs(previous.at[0] - at[0]) < 12)
      put(isCore ? core : mantle, previous.at, at);
    previous = { at, core: isCore };
  }
  return { mantle, core };
}

/** Seconds from origin to first arrival at `degrees`, or null inside the core shadow. */
export function arrival(c: Curve, degrees: number): number | null {
  for (const table of [c.mantle, c.core]) {
    const x = degrees / STEP, i = Math.min(table.length - 2, Math.floor(x)), f = x - i;
    if (f < 1e-9 && Number.isFinite(table[i])) return table[i];
    const t = table[i] + (table[i + 1] - table[i]) * f;
    if (Number.isFinite(t)) return t;
  }
  return null;
}

/** Farthest distance in degrees that a front has reached after `seconds`, or null once it has left the table. */
export function front(table: Float64Array, seconds: number, from = 0): number | null {
  let reached: number | null = null;
  for (let i = Math.max(1, Math.ceil(from / STEP)); i < table.length; i++) {
    const a = table[i - 1], b = table[i];
    if (!Number.isFinite(b)) { if (reached !== null) break; continue; }
    if (b <= seconds) { reached = i * STEP; continue; }
    if (Number.isFinite(a) && a <= seconds) return (i - 1 + (seconds - a) / (b - a)) * STEP;
    break;
  }
  if (reached === null) return null;
  const end = reached / STEP + 1;
  return end >= table.length || !Number.isFinite(table[end]) ? null : reached;
}
export const CURVE_STEP = STEP;
