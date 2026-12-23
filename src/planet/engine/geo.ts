export type LonLat = [number, number];
export const EARTH_KM = 6371;
export const RAD = Math.PI / 180;

export const wrap = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;

/** Central angle in degrees between two points. */
export function arc(a: LonLat, b: LonLat) {
  const dLat = (b[1] - a[1]) * RAD,
    dLon = (b[0] - a[0]) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2;
  return (2 * Math.asin(Math.min(1, Math.sqrt(h)))) / RAD;
}
export const km = (a: LonLat, b: LonLat) => arc(a, b) * RAD * EARTH_KM;

/** Point reached from `from` after `degrees` of arc on an initial bearing in degrees. */
export function travel(from: LonLat, bearing: number, degrees: number): LonLat {
  const d = degrees * RAD,
    b = bearing * RAD,
    lat = from[1] * RAD;
  const y = Math.asin(
    Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(b),
  );
  const x =
    from[0] * RAD +
    Math.atan2(
      Math.sin(b) * Math.sin(d) * Math.cos(lat),
      Math.cos(d) - Math.sin(lat) * Math.sin(y),
    );
  return [wrap(x / RAD), y / RAD];
}

const COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
/** Compass direction of `to` as seen from `from`. */
export function direction(from: LonLat, to: LonLat) {
  const y = Math.sin((to[0] - from[0]) * RAD) * Math.cos(to[1] * RAD);
  const x =
    Math.cos(from[1] * RAD) * Math.sin(to[1] * RAD) -
    Math.sin(from[1] * RAD) *
      Math.cos(to[1] * RAD) *
      Math.cos((to[0] - from[0]) * RAD);
  return COMPASS[Math.round((Math.atan2(y, x) / RAD + 360) / 45) % 8];
}

/** Ring longitudes made continuous, so a shape across 180° keeps its real width. */
export function unwrap(ring: LonLat[]): LonLat[] {
  let shift = 0;
  return ring.map((p, i) => {
    if (i) {
      const step = p[0] - ring[i - 1][0];
      if (step > 180) shift -= 360;
      else if (step < -180) shift += 360;
    }
    return [p[0] + shift, p[1]];
  });
}

export interface Box { west: number; south: number; east: number; north: number }
/** Bounds of rings on one continuous longitude axis; `east` can pass 180. */
export function box(rings: LonLat[][]): Box {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  let origin: number | null = null;
  for (const raw of rings) {
    const ring = unwrap(raw);
    if (!ring.length) continue;
    origin ??= ring[0][0];
    const turn = Math.round((origin - ring[0][0]) / 360) * 360;
    for (const [x, y] of ring) {
      west = Math.min(west, x + turn);
      east = Math.max(east, x + turn);
      south = Math.min(south, y);
      north = Math.max(north, y);
    }
  }
  return { west, south, east, north };
}
export const centre = (b: Box): LonLat => [wrap((b.west + b.east) / 2), (b.south + b.north) / 2];

/** Even-odd test. `ring` must be unwrapped; `lon` is tried on neighbouring turns. */
export function inside(lon: number, lat: number, ring: LonLat[]) {
  for (const x of [lon, lon + 360, lon - 360]) {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[j];
      if (ay > lat !== by > lat && x < ((bx - ax) * (lat - ay)) / (by - ay) + ax) hit = !hit;
    }
    if (hit) return true;
  }
  return false;
}

/** Ramer-Douglas-Peucker on plain degrees. */
export function simplify(ring: LonLat[], tolerance: number): LonLat[] {
  if (ring.length < 5) return ring;
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[ring.length - 1] = 1;
  // A closed ring starts and ends on the same vertex, so split it at the farthest one.
  const stack: [number, number][] = [[0, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = ring[a], dx = ring[b][0] - ax, dy = ring[b][1] - ay, len = Math.hypot(dx, dy);
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = ring[i][0] - ax, py = ring[i][1] - ay;
      const d = len ? Math.abs(px * dy - py * dx) / len : Math.hypot(px, py);
      if (d > far) { far = d; at = i; }
    }
    if (far > tolerance) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  const out = ring.filter((_, i) => keep[i]);
  return out.length >= 4 ? out : ring;
}

/** Outer rings of a GeoJSON polygon or multipolygon, untouched. */
export function outerPoints(geometry: any): LonLat[][] {
  const polygons = geometry?.type === "Polygon" ? [geometry.coordinates] : geometry?.type === "MultiPolygon" ? geometry.coordinates : [];
  return polygons.map((p: any) => (Array.isArray(p?.[0]) ? p[0] : [])).filter((r: LonLat[]) => r.length > 3);
}
