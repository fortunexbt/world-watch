import { type LonLat, RAD } from "../engine/geo";
import type { TrackPoint } from "../engine/types";
import { View } from "./view";
import * as S from "./shaders";

type Source = { vertex: string; fragment: string };
interface Program { id: WebGLProgram; at: (name: string) => WebGLUniformLocation | null }
type Colour = [number, number, number, number];
export interface Outline { points: LonLat[]; ink: Colour; dash?: boolean; width?: number }
/** A satellite, aircraft or ship. Kind 0, 1 or 2; heading in degrees, or null when it has none. */
export interface Mover { at: LonLat; km: number; heading: number | null; kind: 0 | 1 | 2 }
export interface Lamp { at: LonLat; km: number; px: number; ink: Colour }
export interface Storm { track: TrackPoint[]; at: LonLat; km: number; windKmh: number; strength: number }
export interface Quake { at: LonLat; /** Radii in km for intensity V, VI, VII, VIII, IX. */ shaken: number[]; power: number }
export interface Wave { p: number | null; s: number | null; core: number | null; strength: number }

const MOTES = 5200;
const unit = ([lon, lat]: LonLat) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];

/** Where the sun is overhead, good to about a degree. */
export function subsolar(time: number): LonLat {
  const d = time / 864e5 - 10957.5, g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = 23.439 * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / RAD, gmst = (18.697374558 + 24.06570982441908 * d) * 15;
  return [((((ra - gmst + 180) % 360) + 360) % 360) - 180, Math.asin(Math.sin(e) * Math.sin(l)) / RAD];
}

export class Planet {
  readonly view = new View();
  readonly gl: WebGL2RenderingContext;
  sun = Date.now();
  wave: Wave = { p: null, s: null, core: null, strength: 0 };
  quake: Quake | null = null;
  heat = 1;
  warnFocus = 0;
  /** How much of each layer of the present is showing, 0 to 1. Stage fades them. */
  sky = { clouds: 0, aurora: 0, lightning: 0, movers: 0 };
  private programs: Record<string, Program> = {};
  private vaos: Record<string, { vao: WebGLVertexArrayObject; buffers: WebGLBuffer[]; count: number }> = {};
  private textures: Record<string, WebGLTexture> = {};
  private storms: { storm: Storm; curtain: number; offset: number }[] = [];
  private dynamic: { offset: number; count: number; width: number }[] = [];
  private dpr = 1;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance" });
    if (!gl) throw Error("webgl2 unavailable");
    this.gl = gl;
    this.start();
  }

  private compile(name: string, source: Source) {
    const gl = this.gl, id = gl.createProgram()!;
    for (const [type, text] of [[gl.VERTEX_SHADER, source.vertex], [gl.FRAGMENT_SHADER, source.fragment]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, text);
      gl.compileShader(s);
      gl.attachShader(id, s);
    }
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) {
      const log = gl.getAttachedShaders(id)!.map((s) => gl.getShaderInfoLog(s)).join("\n");
      throw Error(`${name}: ${gl.getProgramInfoLog(id)}\n${log}`);
    }
    const cache = new Map<string, WebGLUniformLocation | null>();
    this.programs[name] = { id, at: (u) => { if (!cache.has(u)) cache.set(u, gl.getUniformLocation(id, u)); return cache.get(u)!; } };
  }

  private start() {
    const gl = this.gl;
    this.compile("surface", S.surface);
    this.compile("halo", S.halo);
    this.compile("line", S.line);
    this.compile("lights", S.lights);
    this.compile("embers", S.embers);
    this.compile("lamps", S.lamps);
    this.compile("sparks", S.sparks);
    this.compile("movers", S.movers);
    this.compile("swirl", S.swirl);
    this.compile("curtain", S.curtain);
    const nx = 180, ny = 90, grid = new Float32Array((nx + 1) * (ny + 1) * 2), index = new Uint16Array(nx * ny * 6);
    for (let y = 0, o = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) { grid[o++] = (x / nx) * 2 - 1; grid[o++] = (y / ny) * 2 - 1; }
    for (let y = 0, o = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const a = y * (nx + 1) + x, b = a + nx + 1; index.set([a, a + 1, b, a + 1, b + 1, b], o); o += 6; }
    this.vertices("surface", "surface", [["aGrid", 2, grid]], index.length);
    gl.bindVertexArray(this.vaos.surface.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    this.vertices("halo", "halo", [["aCorner", 2, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])]], 4);
    const motes = new Float32Array(MOTES * 4);
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < MOTES; i++) motes.set([random() * Math.PI * 2, random() ** 0.75, random() ** 1.6, 0.25 + 0.75 * random()], i * 4);
    this.vertices("swirl", "swirl", [["aMote", 4, motes]], MOTES);
    for (const name of ["land", "warned", "clouds", "aurora"]) this.texture(name, null, 1, 1);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
  }

  /** Uploads per-vertex data. Typed arrays of 16-bit or 8-bit integers are read as fractions. */
  private vertices(name: string, program: string, parts: [string, number, Float32Array | Uint16Array | Uint8Array, number?][], count: number) {
    const gl = this.gl, vao = gl.createVertexArray()!, buffers: WebGLBuffer[] = [], old = this.vaos[name];
    if (old) { gl.deleteVertexArray(old.vao); old.buffers.forEach((b) => gl.deleteBuffer(b)); }
    gl.bindVertexArray(vao);
    for (const [attribute, size, data, divisor] of parts) {
      const at = gl.getAttribLocation(this.programs[program].id, attribute);
      if (at < 0) continue;
      const buffer = gl.createBuffer()!;
      buffers.push(buffer);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(at);
      const type = data instanceof Float32Array ? gl.FLOAT : data instanceof Uint16Array ? gl.UNSIGNED_SHORT : gl.UNSIGNED_BYTE;
      gl.vertexAttribPointer(at, size, type, type !== gl.FLOAT, 0, 0);
      if (divisor) gl.vertexAttribDivisor(at, divisor);
    }
    gl.bindVertexArray(null);
    this.vaos[name] = { vao, buffers, count };
  }
  private texture(name: string, source: HTMLCanvasElement | null, w: number, h: number) {
    const gl = this.gl;
    this.textures[name] ??= gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.textures[name]);
    if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(w * h * 4));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }

  /** One byte a point: the whole world, north at the top, from 180 west. */
  setSheet(name: "clouds" | "aurora", { width, height, values }: { width: number; height: number; values: Uint8Array }) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.textures[name]);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, values);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }
  setStrikes(all: { at: LonLat; power: number }[]) {
    this.vertices("sparks", "sparks", [["aAt", 2, new Float32Array(all.flatMap((s) => [s.at[0] * RAD, s.at[1] * RAD]))], ["aPower", 1, new Float32Array(all.map((s) => s.power))]], all.length);
  }
  /** `trails` are the satellites' last minutes, oldest point first. */
  setMovers(all: Mover[], trails?: { at: LonLat; km: number }[][]) {
    this.vertices("movers", "movers", [["aAt", 2, new Float32Array(all.flatMap((m) => [m.at[0] * RAD, m.at[1] * RAD]))], ["aMove", 3, new Float32Array(all.flatMap((m) => [m.km / 6371, (m.heading ?? 0) * RAD, m.heading === null ? 0 : 1]))], ["aKind", 1, new Float32Array(all.map((m) => m.kind))]], all.length);
    if (!trails) return;
    const from: number[] = [], to: number[] = [], ink: number[] = [], height: number[] = [];
    for (const t of trails) for (let i = 1; i < t.length; i++) {
      const a = t[i - 1], b = t[i];
      from.push(a.at[0] * RAD, a.at[1] * RAD); to.push(b.at[0] * RAD, b.at[1] * RAD); height.push(a.km / 6371, b.km / 6371); ink.push(0.62, 0.74, 1, (0.42 * i) / t.length);
    }
    this.vertices("trails", "line", [["aFrom", 2, new Float32Array(from), 1], ["aTo", 2, new Float32Array(to), 1], ["aInk", 4, new Float32Array(ink), 1], ["aHeight", 2, new Float32Array(height), 1], ["aCorner", 1, new Float32Array([0, 1, 2, 3])]], from.length / 2);
  }

  private segments(name: string, lines: { points: LonLat[]; ink?: Colour; dash?: boolean }[], inked = false) {
    const total = lines.reduce((s, l) => s + Math.max(0, l.points.length - 1), 0);
    const from = new Float32Array(total * 2), to = new Float32Array(total * 2), ink = new Float32Array(inked ? total * 4 : 0);
    let o = 0;
    for (const l of lines) for (let i = 1; i < l.points.length; i++, o++) {
      from[o * 2] = l.points[i - 1][0] * RAD; from[o * 2 + 1] = l.points[i - 1][1] * RAD;
      to[o * 2] = l.points[i][0] * RAD; to[o * 2 + 1] = l.points[i][1] * RAD;
      // A dashed line leaves out one stretch in three.
      if (inked && !(l.dash && i % 3 === 0)) ink.set(l.ink!, o * 4);
    }
    this.vertices(name, "line", [["aFrom", 2, from, 1], ["aTo", 2, to, 1], ["aCorner", 1, new Float32Array([0, 1, 2, 3])], ...(inked ? ([["aInk", 4, ink, 1]] as [string, number, Float32Array, number][]) : [])], total);
  }

  setMap(map: { land: LonLat[][]; lakes: LonLat[][]; borders: LonLat[][] }) {
    const wide = Math.min(4096, this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE)), c = document.createElement("canvas");
    c.width = wide; c.height = wide / 2;
    const g = c.getContext("2d")!;
    const paint = (rings: LonLat[][], fill: string) => {
      g.fillStyle = fill;
      for (const r of rings) {
        g.beginPath();
        r.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](((x + 180) / 360) * c.width, ((90 - y) / 180) * c.height));
        g.fill();
      }
    };
    paint([[[-180, -90], [180, -90], [180, 90], [-180, 90]]], "#000");
    paint(map.land, "#fff");
    paint(map.lakes, "#000");
    this.texture("land", c, 0, 0);
    // Natural Earth closes polygons along the edges of its sheet; those edges are not coast.
    const edge = ([x, y]: LonLat) => Math.abs(x) > 179.95 || y < -89.5;
    const coast = [...map.land, ...map.lakes].flatMap((r) => {
      const out: LonLat[][] = [[]];
      r.forEach((p, i) => { if (i && edge(p) && edge(r[i - 1])) out.push([]); out.at(-1)!.push(p); });
      return out.filter((l) => l.length > 1);
    });
    this.segments("coast", coast.map((points) => ({ points })));
    this.segments("borders", map.borders.map((points) => ({ points })));
    const graticule: LonLat[][] = [];
    for (let x = -180; x < 180; x += 30) graticule.push(Array.from({ length: 57 }, (_, i): LonLat => [x, -84 + i * 3]));
    for (let y = -60; y <= 60; y += 30) graticule.push(Array.from({ length: 121 }, (_, i): LonLat => [-180 + i * 3, y]));
    this.segments("graticule", graticule.map((points) => ({ points })));
  }
  setLights(at: Uint16Array) { this.vertices("lights", "lights", [["aAt", 2, at]], at.length / 2); }
  setEmbers(at: Uint16Array, power: Uint8Array) { this.vertices("embers", "embers", [["aAt", 2, at], ["aPower", 1, power]], power.length); }
  setLamps(lamps: Lamp[]) {
    const at = new Float32Array(lamps.length * 2), ink = new Float32Array(lamps.length * 4), shape = new Float32Array(lamps.length * 3);
    lamps.forEach((l, i) => { at.set([l.at[0] * RAD, l.at[1] * RAD], i * 2); ink.set(l.ink, i * 4); shape.set([l.km / 6371, l.px, -1], i * 3); });
    this.vertices("lamps", "lamps", [["aAt", 2, at], ["aInk", 4, ink], ["aShape", 3, shape]], lamps.length);
  }
  /** Paints warned areas into a world sheet: red is water, green is snow and ice, blue is wind and storm. */
  setWarnings(areas: { rings: LonLat[][]; channel: 0 | 1 | 2; strength: number }[]) {
    const c = document.createElement("canvas");
    c.width = 4096; c.height = 2048;
    const g = c.getContext("2d")!;
    g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = "lighten";
    for (const a of areas) {
      const v = Math.round(a.strength * 255), rgb = [0, 0, 0];
      rgb[a.channel] = v;
      g.fillStyle = g.strokeStyle = `rgb(${rgb})`;
      g.lineWidth = 1.5;
      for (const r of a.rings) for (const turn of [-360, 0, 360]) {
        if (!r.some(([x]) => x + turn >= -180 && x + turn <= 180)) continue;
        g.beginPath();
        r.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](((x + turn + 180) / 360) * c.width, ((90 - y) / 180) * c.height));
        g.closePath(); g.fill(); g.stroke();
      }
    }
    this.texture("warned", c, 0, 0);
  }
  setOutlines(lines: Outline[]) {
    const sorted = [...lines].sort((a, b) => (a.width ?? 1) - (b.width ?? 1));
    this.dynamic = [];
    let at = 0;
    for (const l of sorted) {
      const n = Math.max(0, l.points.length - 1), last = this.dynamic.at(-1), width = l.width ?? 1;
      if (last && last.width === width) last.count += n; else this.dynamic.push({ offset: at, count: n, width });
      at += n;
    }
    this.segments("outlines", sorted, true);
  }
  setStorms(storms: Storm[]) {
    const at: number[] = [], level: number[] = [], ahead: number[] = [];
    this.storms = storms.map((storm) => {
      const offset = at.length / 2, t = storm.track;
      for (let i = 0; i < t.length; i++) {
        const steps = i === t.length - 1 ? 1 : 6, next = t[Math.min(i + 1, t.length - 1)];
        for (let k = 0; k < steps; k++) {
          const f = k / steps, wind = (p: TrackPoint) => (p.windKmh ?? 45) / 250;
          let dx = next.at[0] - t[i].at[0];
          if (dx > 180) dx -= 360; else if (dx < -180) dx += 360;
          const x = (t[i].at[0] + dx * f) * RAD, y = (t[i].at[1] + (next.at[1] - t[i].at[1]) * f) * RAD, w = wind(t[i]) + (wind(next) - wind(t[i])) * f;
          at.push(x, y, x, y); level.push(0, w, 1, w);
          const later = t[i].forecast || (next.forecast && f > 0) ? 1 : 0;
          ahead.push(later, later);
        }
      }
      return { storm, offset, curtain: at.length / 2 - offset };
    });
    this.vertices("curtain", "curtain", [["aAt", 2, new Float32Array(at)], ["aLevel", 2, new Float32Array(level)], ["aAhead", 1, new Float32Array(ahead)]], at.length / 2);
  }

  resize(width: number, height: number, dpr: number) {
    this.dpr = dpr;
    this.view.width = width; this.view.height = height;
    const w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
  }

  private use(name: string) {
    const gl = this.gl, p = this.programs[name], v = this.view;
    gl.useProgram(p.id);
    gl.uniform2f(p.at("uCentre"), v.lon * RAD, v.lat * RAD);
    gl.uniform1f(p.at("uRadius"), v.radius);
    gl.uniform1f(p.at("uMorph"), v.morph);
    gl.uniform2f(p.at("uScreen"), v.width, v.height);
    gl.uniform2f(p.at("uShift"), v.shift[0], -v.shift[1]);
    gl.uniform1f(p.at("uDpr"), this.dpr);
    return p;
  }
  private shaking(p: Program, n: number[]) {
    const gl = this.gl, q = this.quake, deg = (d: number | null) => (d === null ? -1 : d * RAD);
    const at = q ? unit(q.at) : [0, 0, 1];
    gl.uniform3f(p.at("uQuake"), at[0], at[1], at[2]);
    gl.uniform4f(p.at("uFront"), deg(q && this.wave.p), deg(q && this.wave.s), deg(q && this.wave.core), q ? this.wave.strength : 0);
    gl.uniform1f(p.at("uPower"), q?.power ?? 0);
    gl.uniform1fv(p.at("uShaken"), q ? q.shaken.map((km) => km / 6371) : [0, 0, 0, 0, 0]);
    gl.uniform3f(p.at("uSun"), n[0], n[1], n[2]);
  }

  draw(seconds: number) {
    const gl = this.gl, v = this.view, sun = unit(subsolar(this.sun)), time = seconds % 3600;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.012, 0.018, 0.052, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    let p = this.use("surface");
    gl.disable(gl.BLEND);
    this.shaking(p, sun);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.textures.land);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.textures.warned);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.textures.clouds);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.textures.aurora);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(p.at("uLand"), 0); gl.uniform1i(p.at("uWarned"), 1); gl.uniform1i(p.at("uClouds"), 2); gl.uniform1i(p.at("uAurora"), 3);
    gl.uniform2f(p.at("uSky"), this.sky.clouds, this.sky.aurora);
    gl.uniform1f(p.at("uTime"), time); gl.uniform1f(p.at("uWarnFocus"), this.warnFocus);
    gl.bindVertexArray(this.vaos.surface.vao);
    gl.drawElements(gl.TRIANGLES, this.vaos.surface.count, gl.UNSIGNED_SHORT, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    if (v.morph < 1) {
      p = this.use("halo");
      const c = v.lat * RAD, l = v.lon * RAD, right = [-Math.sin(l), Math.cos(l), 0], up = [-Math.sin(c) * Math.cos(l), -Math.sin(c) * Math.sin(l), Math.cos(c)];
      const dot = (a: number[]) => a[0] * sun[0] + a[1] * sun[1] + a[2] * sun[2];
      gl.uniform3f(p.at("uSunView"), dot(right), dot(up), 0);
      gl.bindVertexArray(this.vaos.halo.vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    p = this.use("line");
    const inkAt = gl.getAttribLocation(p.id, "aInk"), heightAt = gl.getAttribLocation(p.id, "aHeight");
    gl.vertexAttrib2f(heightAt, 0, 0);
    for (const [name, ink, width] of [["graticule", [0.25, 0.34, 0.7, 0.16], 1], ["borders", [0.36, 0.45, 0.8, 0.3], 1], ["coast", [0.42, 0.53, 0.92, 0.5], 1]] as const) {
      const a = this.vaos[name];
      if (!a?.count) continue;
      gl.bindVertexArray(a.vao);
      gl.vertexAttrib4f(inkAt, ink[0], ink[1], ink[2], ink[3]);
      gl.uniform1f(p.at("uWidth"), width / Math.min(this.dpr, 1.5)); gl.uniform1f(p.at("uAlpha"), 1);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, a.count);
    }

    if (this.vaos.lights) {
      p = this.use("lights");
      this.shaking(p, sun);
      gl.uniform1f(p.at("uGain"), 1);
      gl.bindVertexArray(this.vaos.lights.vao);
      gl.drawArrays(gl.POINTS, 0, this.vaos.lights.count);
    }
    if (this.vaos.embers && this.heat > 0.01) {
      p = this.use("embers");
      gl.uniform1f(p.at("uTime"), time); gl.uniform1f(p.at("uAlpha"), this.heat);
      gl.bindVertexArray(this.vaos.embers.vao);
      gl.drawArrays(gl.POINTS, 0, this.vaos.embers.count);
    }
    if (this.vaos.sparks?.count && this.sky.lightning > 0.01) {
      p = this.use("sparks");
      gl.uniform1f(p.at("uTime"), time); gl.uniform1f(p.at("uAlpha"), this.sky.lightning);
      gl.bindVertexArray(this.vaos.sparks.vao);
      gl.drawArrays(gl.POINTS, 0, this.vaos.sparks.count);
    }
    for (const { storm, offset, curtain } of this.storms) {
      p = this.use("curtain");
      gl.uniform1f(p.at("uHeight"), 0.12); gl.uniform1f(p.at("uAlpha"), storm.strength);
      gl.bindVertexArray(this.vaos.curtain.vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, offset, curtain);
      p = this.use("swirl");
      gl.uniform1f(p.at("uTime"), time);
      gl.uniform4f(p.at("uStorm"), storm.at[0] * RAD, storm.at[1] * RAD, Math.max(storm.km, 14 / v.radius * 6371) / 6371, Math.min(1, storm.windKmh / 250));
      // Air turns anticlockwise round a low in the north and clockwise in the south.
      gl.uniform1f(p.at("uSpin"), storm.at[1] >= 0 ? -1 : 1);
      gl.uniform1f(p.at("uAlpha"), storm.strength);
      gl.bindVertexArray(this.vaos.swirl.vao);
      gl.drawArrays(gl.POINTS, 0, MOTES);
    }
    if (this.vaos.lamps?.count) {
      p = this.use("lamps");
      gl.uniform1f(p.at("uTime"), time);
      gl.bindVertexArray(this.vaos.lamps.vao);
      gl.drawArrays(gl.POINTS, 0, this.vaos.lamps.count);
    }
    if (this.vaos.outlines?.count) {
      p = this.use("line");
      gl.bindVertexArray(this.vaos.outlines.vao);
      gl.uniform1f(p.at("uAlpha"), 1);
      for (const part of this.dynamic) {
        for (const [name, size] of [["aFrom", 2], ["aTo", 2], ["aInk", 4]] as const) {
          // Instanced draws have no first-instance argument in WebGL2, so each part moves the pointers.
          const at = gl.getAttribLocation(p.id, name);
          gl.bindBuffer(gl.ARRAY_BUFFER, gl.getVertexAttrib(at, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING));
          gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, part.offset * size * 4);
        }
        gl.vertexAttrib2f(heightAt, 0, 0);
        gl.uniform1f(p.at("uWidth"), part.width);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, part.count);
      }
    }
    if (this.vaos.trails?.count && this.sky.movers > 0.01) {
      p = this.use("line");
      gl.bindVertexArray(this.vaos.trails.vao);
      gl.uniform1f(p.at("uAlpha"), this.sky.movers); gl.uniform1f(p.at("uWidth"), 1);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.vaos.trails.count);
    }
    if (this.vaos.movers?.count && this.sky.movers > 0.01) {
      p = this.use("movers");
      gl.uniform1f(p.at("uAlpha"), this.sky.movers);
      gl.bindVertexArray(this.vaos.movers.vao);
      gl.drawArrays(gl.POINTS, 0, this.vaos.movers.count);
    }
    gl.bindVertexArray(null);
  }
}
