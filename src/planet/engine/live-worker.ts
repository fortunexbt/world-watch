import { type Layer, type Layers, type Reading, auroraSheet, cloudSheet, strikes } from "./live.js";

export interface LiveUpdate { layer: Layer; reading: Reading | null }
const MINUTE = 6e4, EUMETSAT = "https://view.eumetsat.int/geoserver/wms?service=WMS&version=1.3.0&request=GetMap&crs=EPSG:4326&styles=", NOAA = "https://nowcoast.noaa.gov/geoserver/lightning_detection/wms?service=WMS&version=1.3.0&request=GetMap&crs=EPSG:4326&styles=";
const ask = async (url: string) => { const r = await fetch(url, { signal: AbortSignal.timeout(45000) }); if (!r.ok) throw Error(`${r.status}`); return r; };
const pixels = async (url: string, width: number, height: number) => {
  const r = await ask(`${url}&width=${width}&height=${height}`);
  // The services report trouble as XML with a cheerful status.
  if (!r.headers.get("content-type")?.startsWith("image/")) throw Error("no picture");
  const g = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
  g.drawImage(await createImageBitmap(await r.blob()), 0, 0, width, height);
  return g.getImageData(0, 0, width, height).data;
};
/** Newest frame that should be out by now. EUMETSAT answers a request without a time with an old picture. */
const frame = (every: number, after: number) => Math.floor((Date.now() - after) / every) * every;
const stamp = (t: number) => new Date(t).toISOString();

self.onmessage = ({ data: { base } }: MessageEvent<{ base: string }>) => {
  let asleep = false;
  self.onmessage = ({ data }: MessageEvent<{ asleep: boolean }>) => { asleep = data.asleep; if (!asleep) for (const j of jobs) if (j.due <= Date.now()) void j.run(); };
  const served = <L extends Layer>(layer: L) => async (): Promise<Reading> => {
    const r = await ask(new URL(`api/live/${layer}`, base).href), v = await r.json();
    if (v?.layer !== layer || !Array.isArray(v.data) || !Number.isFinite(v.at)) throw Error("not a layer");
    return v;
  };
  const read: { [L in Layer]: { every: number; read: () => Promise<Reading> } } = {
    clouds: { every: 30 * MINUTE, read: async () => {
      const at = frame(180 * MINUTE, 50 * MINUTE), w = 2048, h = 1024;
      return { layer: "clouds", at, count: 1, data: cloudSheet(await pixels(`${EUMETSAT}&layers=mumi:worldcloudmap_ir108&bbox=-90,-180,90,180&format=image/jpeg&time=${stamp(at)}`, w, h), w, h) };
    } },
    lightning: { every: 5 * MINUTE, read: async () => {
      const at = frame(5 * MINUTE, 10 * MINUTE);
      const [east, west] = await Promise.allSettled([
        pixels(`${EUMETSAT}&layers=mtg_fd:li_afa&bbox=-65,-65,65,65&format=image/png&transparent=true&time=${stamp(at)}`, 900, 900).then((p) => strikes(p, 900, 900, { west: -65, east: 65, north: 65, south: -65 })),
        // Each network keeps to the longitudes the other can't see.
        pixels(`${NOAA}&layers=ldn_lightning_strike_density&bbox=-60,-180,72,180&format=image/png&transparent=true`, 1440, 528).then((p) => strikes(p, 1440, 528, { west: -180, east: 180, north: 72, south: -60 }, ([x]) => x < -65 || x > 65)),
      ]);
      const got = [east, west].flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      if (!got.length) throw Error("no picture");
      return { layer: "lightning", at, count: got.flat().length, data: got.flat() };
    } },
    aurora: { every: 5 * MINUTE, read: async () => { const { sheet, at } = auroraSheet(await (await ask("https://services.swpc.noaa.gov/json/ovation_aurora_latest.json")).json()); return { layer: "aurora", at, count: sheet.values.reduce((m, v) => Math.max(m, v), 0), data: sheet }; } },
    satellites: { every: 120 * MINUTE, read: served("satellites") }, aircraft: { every: 4 * MINUTE, read: served("aircraft") }, ships: { every: 10 * MINUTE, read: served("ships") }, ash: { every: 10 * MINUTE, read: served("ash") }, launches: { every: 30 * MINUTE, read: served("launches") },
  };
  const jobs = (Object.keys(read) as Layer[]).map((layer) => {
    const job = { due: 0, busy: false, run: async () => {
      if (job.busy) return;
      job.busy = true;
      let reading: Reading | null = null;
      try { reading = await read[layer].read(); } catch { /* The page says which layer has no answer. */ }
      job.busy = false; job.due = Date.now() + (reading ? read[layer].every : Math.min(read[layer].every, 5 * MINUTE));
      postMessage({ layer, reading } satisfies LiveUpdate);
    } };
    return job;
  });
  for (const j of jobs) void j.run();
  // A page nobody is looking at asks for nothing.
  setInterval(() => { if (!asleep) for (const j of jobs) if (j.due <= Date.now()) void j.run(); }, 20000);
};
export type { Layers };
