import type { LonLat } from "./engine/geo.js";

let base = import.meta.env?.BASE_URL ?? "./";
/** A worker's relative addresses start at its own script, so the page tells it where the page is. */
export const setBase = (url: string) => { base = url; };
/** Unpacks a gzip file unless the host already did. */
export async function gunzip(buffer: ArrayBuffer): Promise<Uint8Array> {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  return new Uint8Array(await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}
export async function packed(name: string) {
  const r = await fetch(`${base}data/${name}`);
  if (!r.ok) throw Error(`${name} answered ${r.status}`);
  return gunzip(await r.arrayBuffer());
}
export async function plain<T>(name: string): Promise<T> {
  const r = await fetch(`${base}data/${name}`);
  if (!r.ok) throw Error(`${name} answered ${r.status}`);
  return r.json();
}

/** Lines stored as hundredths of a degree with 16-bit deltas; see scripts/data/map.mjs. */
export function unpackLines(bytes: Uint8Array): LonLat[][] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out: LonLat[][] = [];
  let o = 4;
  for (let i = v.getUint32(0, true); i > 0; i--) {
    const n = v.getUint16(o, true), line: LonLat[] = [];
    o += 2;
    let x = 0, y = 0;
    for (let k = 0; k < n; k++, o += 4) {
      // Deltas wrap at 16 bits: the step from 180 to -180 is wider than one.
      x = ((x + v.getInt16(o, true)) << 16) >> 16;
      y += v.getInt16(o + 2, true);
      line.push([x / 100, y / 100]);
    }
    out.push(line);
  }
  return out;
}
export function unpackMap(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, 12);
  let o = 12;
  return ["land", "lakes", "borders"].reduce((all, name, i) => {
    const size = v.getUint32(i * 4, true);
    all[name] = unpackLines(bytes.subarray(o, o + size));
    o += size;
    return all;
  }, {} as Record<string, LonLat[][]>) as { land: LonLat[][]; lakes: LonLat[][]; borders: LonLat[][] };
}
export function unpackZones(bytes: Uint8Array) {
  const size = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  const index: [string, number][] = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + size)));
  // DataView needs no alignment, so the lines can start wherever the index ended.
  const rings = unpackLines(bytes.subarray(4 + size)), out = new Map<string, LonLat[][]>();
  let at = 0;
  for (const [code, n] of index) { out.set(code, rings.slice(at, at + n)); at += n; }
  return out;
}
/** Points as 16-bit fractions of the globe, delta coded in byte planes. Returns interleaved x, y. */
export function unpackLights(bytes: Uint8Array) {
  const n = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true), out = new Uint16Array(n * 2), b = bytes.subarray(4);
  let x = 0, y = 0;
  for (let i = 0; i < n; i++) {
    x = (x + b[i] + (b[n + i] << 8)) & 0xffff;
    y = (y + b[2 * n + i] + (b[3 * n + i] << 8)) & 0xffff;
    out[i * 2] = x;
    out[i * 2 + 1] = y;
  }
  return out;
}
/** Heat detections: 16-bit x and y, then one byte of radiative power. */
export function unpackEmbers(bytes: Uint8Array) {
  const n = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  const at = new Uint16Array(n * 2), power = bytes.slice(4 + n * 4, 4 + n * 5), b = bytes.subarray(4);
  for (let i = 0; i < n * 2; i++) at[i] = b[i * 2] | (b[i * 2 + 1] << 8);
  return { at, power };
}
