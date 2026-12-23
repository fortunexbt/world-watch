import type { CycloneShape, TrackPoint } from "./types.js";
import { type LonLat, box, centre, km, outerPoints } from "./geo.js";
import { outerRings } from "./feeds.js";

/** GDACS stamps track points as MMDDHHMM with no year; the bulletin time settles which year. */
function keyTime(key: string, near: number) {
  const m = /^(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(key);
  if (!m) return null;
  const year = new Date(near).getUTCFullYear();
  return [year - 1, year, year + 1]
    .map((y) => Date.UTC(y, +m[1] - 1, +m[2], +m[3], +m[4]))
    .reduce((a, b) => (Math.abs(b - near) < Math.abs(a - near) ? b : a));
}

/** Reads a GDACS cyclone geometry: the track with its bulletin's forecast, wind areas and cone. */
export function parseCyclone(data: any): CycloneShape & { issued: number } {
  const features: any[] = Array.isArray(data?.features) ? data.features : [];
  const stamp = features.map((f) => f?.properties?.Class === "Poly_Cones" || f?.geometry?.type === "LineString" ? f.properties.polygondate : null).find((v) => typeof v === "string");
  const issued = Date.parse(`${stamp}Z`);
  if (!Number.isFinite(issued)) throw Error("cyclone geometry has no bulletin time");
  const points = new Map<number, TrackPoint>();
  const radii = new Map<number, number>();
  const winds: CycloneShape["winds"] = [];
  let cone: LonLat[][] = [];
  for (const f of features) {
    const p = f?.properties ?? {}, kind = String(p.Class ?? ""), label = String(p.polygonlabel ?? "");
    if (p.featuretype === "PointRadii") {
      const time = keyTime(String(p.key), issued);
      if (time === null) continue;
      const at = centre(box(outerPoints(f.geometry)));
      points.set(time, { at: [Math.round(at[0] * 100) / 100, Math.round(at[1] * 100) / 100], time, windKmh: null, forecast: time > issued });
    } else if (p.featuretype === "WindRadii") {
      const time = keyTime(String(p.key), issued), kmh = { Poly_Green: 60, Poly_Orange: 90, Poly_Red: 120 }[kind];
      if (time !== null && kmh && outerPoints(f.geometry).length) radii.set(time, Math.max(radii.get(time) ?? 0, kmh));
    } else if (/^\d+ km\/h$/.test(label)) winds.push({ kmh: parseInt(label), rings: outerRings(f.geometry, 0.05) });
    else if (kind === "Poly_Cones") cone = outerRings(f.geometry, 0.05);
  }
  for (const [time, kmh] of radii) { const p = points.get(time); if (p) p.windKmh = kmh; }
  return { issued, track: [...points.values()].sort((a, b) => a.time - b.time), winds: winds.sort((a, b) => a.kmh - b.kmh), cone };
}

/** Distance between where a bulletin put the storm and where it turned out to be, by hours ahead. */
export function trackErrors(bulletin: ReturnType<typeof parseCyclone>, truth: TrackPoint[]) {
  return bulletin.track.flatMap((p) => {
    if (p.time <= bulletin.issued) return [];
    const actual = truth.find((t) => t.time === p.time && !t.forecast);
    return actual ? [{ hours: Math.round((p.time - bulletin.issued) / 36e5), km: Math.round(km(p.at, actual.at)) }] : [];
  });
}
export const cycloneUrl = (event: string, episode: number) => `https://www.gdacs.org/gdacsapi/api/polygons/getgeometry?eventtype=TC&eventid=${event}&episodeid=${episode}`;
