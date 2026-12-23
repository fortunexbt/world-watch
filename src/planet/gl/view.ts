import { type LonLat, RAD, wrap } from "../engine/geo";

/**
 * One camera for shaders and labels. The planet is an orthographic globe that unrolls into an
 * Equal Earth map (Šavrič, Patterson and Jenny, 2018), which keeps areas true, so a patch of lights
 * is as dense on the map as it is on the ground. Up close the globe is the better local map, so the
 * unrolling fades out with zoom.
 */
const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, M = Math.sqrt(3) / 2;
export function equalEarth(lon: number, lat: number): [number, number] {
  const t = Math.asin(M * Math.sin(lat)), t2 = t * t, t6 = t2 * t2 * t2;
  return [(lon * Math.cos(t)) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))), t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))];
}
function equalEarthInverse(x: number, y: number): [number, number] | null {
  let t = y;
  for (let i = 0; i < 12; i++) {
    const t2 = t * t, t6 = t2 * t2 * t2;
    t -= (t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)) - y) / (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2));
  }
  const t2 = t * t, t6 = t2 * t2 * t2, s = Math.sin(t) / M;
  if (Math.abs(s) > 1) return null;
  const lon = (M * x * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))) / Math.cos(t);
  return Math.abs(lon) > Math.PI ? null : [lon, Math.asin(s)];
}

export class View {
  lon = 0;
  lat = 15;
  /** Globe radius in CSS pixels. */
  radius = 320;
  /** What the reader asked for: 0 globe, 1 map. */
  flat = 0;
  width = 1;
  height = 1;
  /** Where the planet's centre sits, in CSS pixels from the middle of the canvas. */
  shift: [number, number] = [0, 0];

  get morph() {
    const near = Math.min(1, Math.max(0, (this.radius - 700) / 900));
    return this.flat * (1 - near * near * (3 - 2 * near));
  }
  project(at: LonLat, height = 0): { x: number; y: number; front: number } {
    const l = wrap(at[0] - this.lon) * RAD, p = at[1] * RAD, c = this.lat * RAD, m = this.morph, k = 1 + height;
    const z = Math.sin(c) * Math.sin(p) + Math.cos(c) * Math.cos(p) * Math.cos(l);
    const sx = Math.cos(p) * Math.sin(l) * k, sy = (Math.cos(c) * Math.sin(p) - Math.sin(c) * Math.cos(p) * Math.cos(l)) * k;
    const [ex, ey] = equalEarth(l, p), ey0 = equalEarth(0, c)[1];
    return {
      x: this.width / 2 + this.shift[0] + (sx + (ex - sx) * m) * this.radius,
      y: this.height / 2 + this.shift[1] - (sy + (ey - ey0 - sy) * m) * this.radius,
      front: z + (1 - z) * m,
    };
  }
  /** Place under a point of the canvas, or null off the planet. */
  unproject(px: number, py: number): LonLat | null {
    const x = (px - this.width / 2 - this.shift[0]) / this.radius, y = -(py - this.height / 2 - this.shift[1]) / this.radius, c = this.lat * RAD;
    if (this.morph > 0.5) {
      const p = equalEarthInverse(x, y + equalEarth(0, c)[1]);
      return p && [wrap(p[0] / RAD + this.lon), p[1] / RAD];
    }
    const r2 = x * x + y * y;
    if (r2 > 1) return null;
    const z = Math.sqrt(1 - r2), lat = Math.asin(y * Math.cos(c) + z * Math.sin(c));
    return [wrap(this.lon + Math.atan2(x, z * Math.cos(c) - y * Math.sin(c)) / RAD), lat / RAD];
  }
}
