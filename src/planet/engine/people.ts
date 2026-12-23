import { type LonLat, EARTH_KM, RAD, box, inside, km } from "./geo.js";

const STEP = 0.1;
/** People per 0.1 degree cell, unpacked from public/data/people.bin.gz. */
export class People {
  readonly cols: number;
  readonly rows: number;
  private readonly top: number;
  private readonly codes: Uint8Array;
  private readonly value = new Float64Array(256);
  constructor(bytes: Uint8Array) {
    const head = new DataView(bytes.buffer, bytes.byteOffset, 8);
    [this.cols, this.rows, this.top] = [head.getUint16(0, true), head.getUint16(2, true), head.getUint16(4, true)];
    this.codes = bytes.subarray(8);
    if (this.codes.length !== this.cols * this.rows) throw Error("people grid has the wrong size");
    const scale = 254 / Math.log(8e6 + 1);
    for (let c = 1; c < 256; c++) this.value[c] = Math.exp(c / scale) - 1;
  }
  private cell(col: number, row: number) {
    const r = row - this.top;
    return r < 0 || r >= this.rows ? 0 : this.value[this.codes[r * this.cols + (((col % this.cols) + this.cols) % this.cols)]];
  }
  total() { let s = 0; for (const c of this.codes) s += this.value[c]; return s; }

  /** People by surface distance: `edges` in km ascending, result[i] is the count between edge i-1 and i. */
  rings(at: LonLat, edges: number[]) {
    const out = edges.map(() => 0), far = edges.at(-1) ?? 0;
    if (!far) return out;
    const dLat = far / (EARTH_KM * RAD);
    for (let row = Math.floor((90 - at[1] - dLat) / STEP); row <= Math.floor((90 - at[1] + dLat) / STEP); row++) {
      const lat = 90 - (row + 0.5) * STEP;
      if (Math.abs(lat) >= 90) continue;
      const dLon = Math.min(180, dLat / Math.max(0.05, Math.cos(lat * RAD)) + STEP);
      for (let col = Math.floor((at[0] - dLon + 180) / STEP); col <= Math.floor((at[0] + dLon + 180) / STEP); col++) {
        const people = this.cell(col, row);
        if (!people) continue;
        const lon = -180 + (col + 0.5) * STEP;
        const middle = km(at, [lon, lat]);
        // Cells away from every edge fall in one band; the rest are split over 16 points.
        if (!edges.some((e) => Math.abs(e - middle) < 9)) {
          const band = edges.findIndex((e) => middle <= e);
          if (band >= 0) out[band] += people;
          continue;
        }
        for (let i = 0; i < 16; i++) {
          const d = km(at, [lon + ((i % 4) - 1.5) * 0.025, lat + ((i >> 2) - 1.5) * 0.025]);
          const band = edges.findIndex((e) => d <= e);
          if (band >= 0) out[band] += people / 16;
        }
      }
    }
    return out;
  }

  /** People inside a set of outer rings. Overlapping rings are counted once. */
  within(rings: LonLat[][]) {
    let sum = 0;
    const seen = rings.length > 1 ? new Map<number, number>() : null;
    for (const ring of rings) {
      const b = box([ring]);
      for (let row = Math.floor((90 - b.north) / STEP); row <= Math.floor((90 - b.south) / STEP); row++)
        for (let col = Math.floor((b.west + 180) / STEP); col <= Math.floor((b.east + 180) / STEP); col++) {
          const people = this.cell(col, row);
          if (!people) continue;
          let mask = 0;
          for (let i = 0; i < 16; i++) {
            const lon = -180 + (col + ((i % 4) + 0.5) / 4) * STEP, lat = 90 - (row + ((i >> 2) + 0.5) / 4) * STEP;
            if (inside(lon, lat, ring)) mask |= 1 << i;
          }
          if (!mask) continue;
          if (seen) {
            const key = row * this.cols + (((col % this.cols) + this.cols) % this.cols), before = seen.get(key) ?? 0;
            seen.set(key, before | mask);
            mask &= ~before;
          }
          for (let m = mask; m; m &= m - 1) sum += people / 16;
        }
    }
    return sum;
  }
}
