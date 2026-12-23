// Builds the base map files from Natural Earth (public domain) and the NWS public forecast zones (public domain).
//   node scripts/data/map.mjs <folder with the ne_*.geojson files> <folder with the unpacked NWS zone shapefile>
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";

const [, , ne, nws] = process.argv;
const load = (name) => JSON.parse(readFileSync(path.join(ne, name + ".geojson"), "utf8")).features;

/** Each line: point count, then absolute first point and deltas, all 16-bit hundredths of a degree. */
function pack(lines) {
  const out = Buffer.alloc(lines.reduce((s, l) => s + 2 + l.length * 4, 4));
  let o = out.writeUInt32LE(lines.length, 0);
  for (const line of lines) {
    o = out.writeUInt16LE(line.length, o);
    let px = 0, py = 0;
    for (const [x, y] of line) {
      const u = Math.round(x * 100), v = Math.round(y * 100);
      o = out.writeInt16LE(((u - px + 32768) & 0xffff) - 32768, o);
      o = out.writeInt16LE(v - py, o);
      [px, py] = [u, v];
    }
  }
  return out;
}
function thin(line, tolerance) {
  if (line.length < 5) return line;
  const keep = new Set([0, line.length - 1]), stack = [[0, line.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(), [ax, ay] = line[a], dx = line[b][0] - ax, dy = line[b][1] - ay, len = Math.hypot(dx, dy);
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = line[i][0] - ax, py = line[i][1] - ay, d = len ? Math.abs(px * dy - py * dx) / len : Math.hypot(px, py);
      if (d > far) [far, at] = [d, i];
    }
    if (far > tolerance) { keep.add(at); stack.push([a, at], [at, b]); }
  }
  return line.filter((_, i) => keep.has(i));
}
const polygons = (g) => (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []);
const lines = (g) => (g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : []);

const land = load("ne_50m_land").flatMap((f) => polygons(f.geometry).flat()).map((r) => thin(r, 0.02));
const lakes = load("ne_50m_lakes").filter((f) => f.properties.scalerank <= 2).flatMap((f) => polygons(f.geometry).map((p) => p[0])).map((r) => thin(r, 0.02));
const borders = load("ne_50m_admin_0_boundary_lines_land").flatMap((f) => lines(f.geometry)).map((r) => thin(r, 0.02));
const parts = [land, lakes, borders].map(pack), head = Buffer.alloc(12);
parts.forEach((p, i) => head.writeUInt32LE(p.length, i * 4));
writeFileSync("public/data/map.bin.gz", gzipSync(Buffer.concat([head, ...parts]), { level: 9 }));

const cities = load("ne_10m_populated_places_simple")
  .map((f) => f.properties)
  .filter((p) => p.pop_max >= 60000 || p.adm0cap)
  .sort((a, b) => b.pop_max - a.pop_max)
  .map((p) => [p.name, p.adm0name, Math.round(p.longitude * 100) / 100, Math.round(p.latitude * 100) / 100, Math.round(p.pop_max / 1000)]);
writeFileSync("public/data/cities.json", JSON.stringify(cities).replaceAll("],[", "],\n["));

// Shapefile: 100 byte header, then records of (number, length, type, box, parts, points).
const base = readdirSync(nws).find((f) => /^z_.*\.shp$/.test(f)).slice(0, -4);
const shp = readFileSync(path.join(nws, base + ".shp")), dbf = readFileSync(path.join(nws, base + ".dbf"));
const records = dbf.readUInt32LE(4), headSize = dbf.readUInt16LE(8), size = dbf.readUInt16LE(10), fields = {};
for (let o = 32, at = 1; dbf[o] !== 13; o += 32) { fields[dbf.toString("latin1", o, o + 11).replace(/\0.*/s, "")] = [at, dbf[o + 16]]; at += dbf[o + 16]; }
const field = (row, name) => { const [at, n] = fields[name], o = headSize + row * size + at; return dbf.toString("latin1", o, o + n).trim(); };
const zones = {};
for (let o = 100, row = 0; o < shp.length && row < records; row++) {
  const length = shp.readUInt32BE(o + 4) * 2, r = o + 8;
  o += 8 + length;
  if (shp.readUInt32LE(r) !== 5) continue;
  const n = shp.readUInt32LE(r + 36), m = shp.readUInt32LE(r + 40), starts = [];
  for (let i = 0; i < n; i++) starts.push(shp.readUInt32LE(r + 44 + i * 4));
  const code = `${field(row, "STATE")}Z${field(row, "ZONE")}`;
  const rings = starts.map((s, i) => {
    const ring = [];
    for (let k = s; k < (starts[i + 1] ?? m); k++) ring.push([shp.readDoubleLE(r + 44 + n * 4 + k * 16), shp.readDoubleLE(r + 52 + n * 4 + k * 16)]);
    return ring;
  });
  const area = (q) => Math.abs(q.reduce((s, p, i) => { const b = q[(i + 1) % q.length]; return s + p[0] * b[1] - b[0] * p[1]; }, 0)) / 2;
  // Shapefile holes run the other way round; a forecast zone's holes are lakes, so only outer rings matter.
  const signed = (q) => q.reduce((s, p, i) => { const b = q[(i + 1) % q.length]; return s + (b[0] - p[0]) * (b[1] + p[1]); }, 0);
  const outer = rings.filter((q) => signed(q) > 0).sort((a, b) => area(b) - area(a));
  (zones[code] ??= []).push(...outer.filter((q, i) => i === 0 || area(q) > 0.002).map((q) => thin(q, 0.02)));
}
const codes = Object.keys(zones).sort();
const index = Buffer.from(JSON.stringify(codes.map((c) => [c, zones[c].length]))), zoneHead = Buffer.alloc(4);
zoneHead.writeUInt32LE(index.length, 0);
writeFileSync("public/data/nws-zones.bin.gz", gzipSync(Buffer.concat([zoneHead, index, pack(codes.flatMap((c) => zones[c]))]), { level: 9 }));
console.log({ land: land.length, lakes: lakes.length, borders: borders.length, cities: cities.length, zones: codes.length, zoneVertices: codes.flatMap((c) => zones[c]).reduce((s, r) => s + r.length, 0) });
