// Builds the two population files the instrument reads, from Kontur Population (CC BY 4.0).
//   node scripts/data/population.mjs path/to/kontur_population_20261201_r6.gpkg.gz
// public/data/people.bin.gz  people per 0.1 degree cell, for exposure
// public/data/lights.bin.gz  one point for every 50,000 people, for the globe
import { createReadStream, writeFileSync } from "node:fs";
import { createGunzip, gzipSync } from "node:zlib";

export const PEOPLE_PER_LIGHT = 50000;
const COLS = 3600, ROWS = 1800, STEP = 0.1;
const file = process.argv[2];
const grid = new Float64Array(COLS * ROWS);
const cells = [];

// The GeoPackage is a SQLite file of several hundred megabytes once unpacked. Table rows sit in
// leaf pages (type 0x0d) that can be read on their own, so the archive is streamed and never
// written out. Rows here are far smaller than a page, so none of them overflow.
const varint = (b, o) => {
  let v = 0;
  for (let i = 0; i < 9; i++) {
    const c = b[o + i];
    if (i === 8) return [v * 256 + c, o + 9];
    v = v * 128 + (c & 127);
    if (c < 128) return [v, o + i + 1];
  }
};
const R = 6378137;
let pageSize = 0, pageNumber = 0, total = 0;
function page(b, first) {
  const h = first ? 100 : 0;
  if (b[h] !== 0x0d) return;
  const n = b.readUInt16BE(h + 3);
  for (let i = 0; i < n; i++) {
    let o = b.readUInt16BE(h + 8 + i * 2), size, x;
    if (!o || o >= b.length) continue;
    [size, o] = varint(b, o);
    [, o] = varint(b, o);
    const start = o;
    let head;
    [head, o] = varint(b, o);
    const types = [];
    while (o < start + head) { [x, o] = varint(b, o); types.push(x); }
    // population(fid, geom blob, h3 text, population number)
    if (types.length !== 4 || types[1] < 12 || types[1] % 2 || types[2] !== 43) continue;
    const geom = start + head, h3 = geom + (types[1] - 12) / 2, at = h3 + 15;
    if (b[geom] !== 0x47 || b[geom + 1] !== 0x50) continue;
    const t = types[3];
    const people = t === 7 ? b.readDoubleBE(at) : t === 8 ? 0 : t === 9 ? 1 : t >= 1 && t <= 6 ? b.readIntBE(at, [0, 1, 2, 3, 4, 6, 6][t]) : NaN;
    if (!(people > 0)) continue;
    // GeoPackage header: 8 bytes and a 32 byte envelope, then WKB. A hexagon cut by the date line
    // or a pole comes as a multipolygon, whose pieces are put back together below.
    const points = [], type = b.readUInt32LE(geom + 41), several = type === 6;
    let w = geom + 45;
    const pieces = several ? b.readUInt32LE(w) : 1;
    if (several) w += 9;
    for (let piece = 0; piece < pieces; piece++, w += 5) {
      const rings = b.readUInt32LE(w);
      w += 4;
      for (let r = 0; r < rings; r++) {
        const count = b.readUInt32LE(w);
        w += 4;
        for (let k = 0; k < count; k++, w += 16) {
          if (k === count - 1) continue;
          const X = b.readDoubleLE(w), Y = b.readDoubleLE(w + 8);
          points.push([(X / R) * (180 / Math.PI), (2 * Math.atan(Math.exp(Y / R)) - Math.PI / 2) * (180 / Math.PI)]);
        }
      }
    }
    for (const p of points) if (p[0] - points[0][0] > 180) p[0] -= 360; else if (p[0] - points[0][0] < -180) p[0] += 360;
    cells.push({ h3: b.toString("latin1", h3, at), people, points });
    total += people;
  }
}
let rest = Buffer.alloc(0);
for await (const chunk of createReadStream(file).pipe(createGunzip({ chunkSize: 1 << 20 }))) {
  rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
  if (!pageSize) pageSize = rest.readUInt16BE(16) === 1 ? 65536 : rest.readUInt16BE(16);
  let o = 0;
  for (; o + pageSize <= rest.length; o += pageSize) page(rest.subarray(o, o + pageSize), pageNumber++ === 0);
  rest = rest.subarray(o);
}
// H3 indexes follow a space-filling order, so walking them in order and dropping a light every
// 50,000 people is a systematic sample: any region gets its share to within a light or two.
cells.sort((a, b) => (a.h3 < b.h3 ? -1 : 1));
let seed = 20261201;
const random = () => ((seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0) >>> 0) / 2 ** 32;
const lights = [];
let carried = PEOPLE_PER_LIGHT / 2;
for (const { people, points } of cells) {
  const cx = points.reduce((s, p) => s + p[0], 0) / points.length, cy = points.reduce((s, p) => s + p[1], 0) / points.length;
  const inside = (a, k, f) => {
    const p = points[k % points.length], q = points[(k + 1) % points.length];
    return [cx + f * (p[0] + (q[0] - p[0]) * a - cx), cy + f * (p[1] + (q[1] - p[1]) * a - cy)];
  };
  // 18 sample points of equal area spread the hexagon over the grid cells it touches.
  for (let k = 0; k < points.length; k++)
    for (const [a, f] of [[0.5, 0.4], [0.25, 0.82], [0.75, 0.82]]) {
      const [x, y] = inside(a, k, f);
      const col = ((Math.floor((x + 180) / STEP) % COLS) + COLS) % COLS, row = Math.min(ROWS - 1, Math.max(0, Math.floor((90 - y) / STEP)));
      grid[row * COLS + col] += people / (points.length * 3);
    }
  carried += people;
  while (carried >= PEOPLE_PER_LIGHT) {
    carried -= PEOPLE_PER_LIGHT;
    lights.push(inside(random(), Math.floor(random() * points.length), Math.sqrt(random()) * 0.98));
  }
}

// One byte per cell on a logarithmic scale: 6.2% between codes, so at most about 3% off for a cell.
const SCALE = 254 / Math.log(8e6 + 1);
const top = 60, rows = 1450; // 84°N to 61°S; nobody lives beyond.
const codes = Buffer.alloc(8 + rows * COLS);
codes.writeUInt16LE(COLS, 0); codes.writeUInt16LE(rows, 2); codes.writeUInt16LE(top, 4);
let coded = 0, outside = 0;
for (let i = 0; i < grid.length; i++) {
  const row = Math.floor(i / COLS) - top;
  if (row < 0 || row >= rows) { outside += grid[i]; continue; }
  const c = grid[i] < 0.5 ? 0 : Math.max(1, Math.min(254, Math.round(Math.log(grid[i] + 1) * SCALE)));
  codes[8 + row * COLS + (i % COLS)] = c;
  coded += c ? Math.exp(c / SCALE) - 1 : 0;
}
writeFileSync("public/data/people.bin.gz", gzipSync(codes, { level: 9 }));

// Longitude and latitude as 16-bit fixed point, delta coded and split into byte planes for gzip.
const n = lights.length, planes = Buffer.alloc(4 + n * 4);
planes.writeUInt32LE(n, 0);
let px = 0, py = 0;
lights.forEach(([x, y], i) => {
  const u = Math.round(((((x + 180) % 360) + 360) % 360) / 360 * 65535), v = Math.round(((y + 90) / 180) * 65535);
  const du = (u - px) & 0xffff, dv = (v - py) & 0xffff;
  [px, py] = [u, v];
  planes[4 + i] = du & 255; planes[4 + n + i] = du >> 8; planes[4 + 2 * n + i] = dv & 255; planes[4 + 3 * n + i] = dv >> 8;
});
writeFileSync("public/data/lights.bin.gz", gzipSync(planes, { level: 9 }));
console.log({ hexagons: cells.length, people: Math.round(total), coded: Math.round(coded), outside: Math.round(outside), lights: n, largestCell: Math.round(grid.reduce((a, b) => Math.max(a, b), 0)) });
