import { getJson } from "./feeds.js";
import { type History, historyUrl, parseHistory } from "./history.js";
import { type LonLat, simplify } from "./geo.js";
import type { CycloneShape, Report, ShakeShape } from "./types.js";
import { cycloneUrl, parseCyclone } from "./cyclone.js";

type Get = (url: string) => Promise<any>;
const newest = (list: any): any => (Array.isArray(list) ? [...list].sort((a, b) => b.preferredWeight - a.preferredWeight || b.updateTime - a.updateTime)[0] : null);
const intensities = (exposure: any): number[] | null => {
  const e = exposure?.population_exposure?.aggregated_exposure;
  return Array.isArray(e) && e.length === 10 && e.every(Number.isFinite) ? e : null;
};

/** Everything USGS holds on one earthquake: its published history, and the shape of the shaking. */
export async function readQuake(id: string, get: Get = getJson): Promise<{ history: History; shake?: ShakeShape }> {
  const event = await get(historyUrl(id)), history = parseHistory(event), products = event.properties.products ?? {};
  const map = newest(products.shakemap), loss = newest(products.losspager);
  const contours = map?.contents?.["download/cont_mmi.json"]?.url, exposure = loss?.contents?.["json/exposures.json"]?.url;
  if (!contours) return { history };
  // The shaking is a second and third request; losing one must not lose the history.
  const [lines, people] = await Promise.all([get(contours).catch(() => null), exposure ? get(exposure).catch(() => null) : null]);
  if (!lines) return { history };
  return {
    history,
    shake: {
      contours: (lines.features ?? []).filter((f: any) => Number.isInteger(f?.properties?.value) && f.properties.value >= 4).map((f: any) => ({
        mmi: f.properties.value,
        lines: (f.geometry?.type === "MultiLineString" ? f.geometry.coordinates : []).filter((l: any) => l.length > 5).map((l: LonLat[]) => simplify(l, 0.01).map(([x, y]): LonLat => [Math.round(x * 1e3) / 1e3, Math.round(y * 1e3) / 1e3])),
      })),
      maxMmi: Number(map.properties?.maxmmi) || null,
      pager: intensities(people),
      url: `https://earthquake.usgs.gov/earthquakes/eventpage/${encodeURIComponent(id)}/shakemap/intensity`,
    },
  };
}

export async function readCyclone(r: Report, get: Get = getJson): Promise<CycloneShape> {
  const { track, winds, cone } = parseCyclone(await get(cycloneUrl(r.id.slice(3), r.episode ?? 1)));
  return { track, winds, cone };
}
