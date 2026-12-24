import type { LonLat } from "./geo.js";

/** One published state of an earthquake's numbers, kept by ComCat after it was replaced. */
export interface OriginTake { time: number; source: string; code: string; weight: number; magnitude: number; type: string; depth: number | null; at: LonLat; stations: number | null; reviewed: boolean }
export interface ShakeTake { time: number; source: string; code: string; weight: number; mmi: number }
export interface LossTake { time: number; level: Level }
export type Level = "green" | "yellow" | "orange" | "red";
export const LEVELS: Level[] = ["green", "yellow", "orange", "red"];
export interface History { id: string; origin: number; origins: OriginTake[]; shakes: ShakeTake[]; losses: LossTake[]; undated: number }

const n = (v: unknown) => { const x = typeof v === "string" && v.trim() ? Number(v) : typeof v === "number" ? v : NaN; return Number.isFinite(x) ? x : null; };

/**
 * Reads the full product history of an event from ComCat (`includesuperseded=true`).
 * A product whose recorded update time is before the earthquake has no usable clock (the Alaska
 * tsunami centre's records are like this), so it is counted in `undated` and left out.
 */
export function parseHistory(event: any): History {
  const id = String(event?.id ?? ""), origin = Number(event?.properties?.time), products = event?.properties?.products ?? {};
  if (!id || !Number.isFinite(origin)) throw Error("not an event record");
  let undated = 0;
  const rows = (kind: string) => (Array.isArray(products[kind]) ? products[kind] : [])
    .filter((p: any) => {
      if (p?.status === "DELETE" || !p?.properties || !Number.isFinite(p.updateTime)) return false;
      if (p.updateTime < origin + 60000) { if (kind === "origin") undated++; return false; }
      return true;
    })
    .sort((a: any, b: any) => a.updateTime - b.updateTime);
  return {
    id, origin,
    origins: rows("origin").flatMap((p: any): OriginTake[] => {
      const q = p.properties, magnitude = n(q.magnitude), lon = n(q.longitude), lat = n(q.latitude);
      if (magnitude === null || lon === null || lat === null) return [];
      return [{ time: p.updateTime, source: String(p.source), code: `${p.source}/${p.code}`, weight: Number(p.preferredWeight) || 0, magnitude, type: String(q["magnitude-type"] ?? "").toLowerCase(), depth: n(q.depth), at: [lon, lat], stations: n(q["num-phases-used"]), reviewed: String(q["review-status"]).toLowerCase() === "reviewed" }];
    }),
    shakes: rows("shakemap").flatMap((p: any): ShakeTake[] => {
      const mmi = n(p.properties.maxmmi);
      return mmi === null ? [] : [{ time: p.updateTime, source: String(p.source), code: `${p.source}/${p.code}`, weight: Number(p.preferredWeight) || 0, mmi }];
    }),
    losses: rows("losspager").flatMap((p: any): LossTake[] => {
      const level = String(p.properties.alertlevel).toLowerCase() as Level;
      return LEVELS.includes(level) ? [{ time: p.updateTime, level }] : [];
    }),
    undated,
  };
}

/** What a reader would have been shown at `time`: the newest version of each contribution, then the one ComCat weighs highest. */
export function asKnown<T extends { time: number; code: string; weight: number }>(takes: T[], time: number): T | null {
  const latest = new Map<string, T>();
  for (const t of takes) if (t.time <= time) latest.set(t.code, t);
  let best: T | null = null;
  for (const t of latest.values()) if (!best || t.weight > best.weight || (t.weight === best.weight && t.time > best.time)) best = t;
  return best;
}
export const lossAt = (losses: LossTake[], time: number) => losses.filter((l) => l.time <= time).at(-1) ?? null;

export const historyUrl = (id: string) => `https://earthquake.usgs.gov/fdsnws/event/1/query?eventid=${encodeURIComponent(id)}&format=geojson&includesuperseded=true`;
