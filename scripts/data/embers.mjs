// Condenses NASA FIRMS 24-hour heat detections from three satellites into public/data/embers.bin.gz.
//   node scripts/data/embers.mjs
// FIRMS allows no cross-site reads from a browser, so the static build carries this dated copy.
import { writeFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

const FILES = { "NOAA-20": "noaa-20-viirs-c2/csv/J1_VIIRS_C2_Global_24h.csv", "NOAA-21": "noaa-21-viirs-c2/csv/J2_VIIRS_C2_Global_24h.csv", "Suomi NPP": "suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_Global_24h.csv" };
const cells = new Map(), files = [];
let detections = 0, first = Infinity, last = 0;
for (const [satellite, file] of Object.entries(FILES)) {
  const url = "https://firms.modaps.eosdis.nasa.gov/data/active_fire/" + file, r = await fetch(url);
  if (!r.ok) throw Error(`${satellite} answered ${r.status}`);
  const bytes = Buffer.from(await r.arrayBuffer()), rows = bytes.toString().trim().split("\n"), head = rows.shift().split(",");
  const [lat, lon, frp, date, time, confidence] = ["latitude", "longitude", "frp", "acq_date", "acq_time", "confidence"].map((c) => head.indexOf(c));
  let used = 0;
  for (const row of rows) {
    const v = row.split(",");
    if (v[confidence] === "low") continue;
    const x = Number(v[lon]), y = Number(v[lat]), power = Number(v[frp]);
    if (!Number.isFinite(x + y + power)) continue;
    const t = Date.parse(`${v[date]}T${v[time].padStart(4, "0").replace(/(..)$/, ":$1")}Z`);
    first = Math.min(first, t); last = Math.max(last, t); used++;
    const key = `${Math.floor(x * 20)},${Math.floor(y * 20)}`, c = cells.get(key) ?? { x: 0, y: 0, n: 0, power: 0 };
    c.x += x; c.y += y; c.n++; c.power += power;
    cells.set(key, c);
  }
  detections += used;
  files.push({ satellite, url, detections: used, sha256: createHash("sha256").update(bytes).digest("hex") });
}
// Radiative power in megawatts on a logarithmic byte: 1 MW is dark, 1,000 MW and over is full.
const list = [...cells.values()].map((c) => ({ x: c.x / c.n, y: c.y / c.n, p: Math.max(0, Math.min(1, Math.log10(Math.max(1, c.power)) / 3)) })).sort((a, b) => Math.round(a.y) - Math.round(b.y) || a.x - b.x);
const n = list.length, out = Buffer.alloc(4 + n * 5);
out.writeUInt32LE(n, 0);
list.forEach((c, i) => {
  out.writeUInt16LE(Math.round(((c.x + 180) / 360) * 65535), 4 + i * 4);
  out.writeUInt16LE(Math.round(((c.y + 90) / 180) * 65535), 6 + i * 4);
  out[4 + n * 4 + i] = Math.round(c.p * 255);
});
writeFileSync("public/data/embers.bin.gz", gzipSync(out, { level: 9 }));
writeFileSync("public/data/embers.json", JSON.stringify({ from: first, to: last, detections, cells: n, files }, null, 1) + "\n");
console.log({ detections, cells: n, bytes: readFileSync("public/data/embers.bin.gz").length });
