import { type LonLat, arc, box, travel, wrap } from "./engine/geo";
import { type Curve, arrival, curve, front } from "./engine/earth";
import { type History, asKnown } from "./engine/history";
import { SHAKING } from "./engine/rank";
import { ROMAN, reach } from "./engine/shaking";
import type { Hazard } from "./engine/types";
import { type Trust, ageBand, kindOf } from "./engine/trust";
import type { Incident } from "./engine/world";
import { groupCentre } from "./engine/fuse";
import { type Lamp, type Outline, Planet } from "./gl/planet";

type City = [name: string, country: string, lon: number, lat: number, thousands: number];
export const INK: Record<Hazard, [number, number, number]> = {
  earthquake: [0.72, 0.84, 1], cyclone: [0.42, 0.95, 0.9], flood: [0.35, 0.56, 1], winter: [0.8, 0.87, 1], wind: [0.5, 0.82, 0.88],
  storm: [0.5, 0.82, 0.88], wildfire: [1, 0.45, 0.16], volcano: [1, 0.33, 0.2], drought: [0.86, 0.66, 0.3], heat: [1, 0.55, 0.3], cold: [0.7, 0.84, 1],
};
const CHANNEL: Partial<Record<Hazard, 0 | 1 | 2>> = { flood: 0, cyclone: 0, winter: 1, cold: 1, wind: 2, storm: 2, heat: 2 };
const CANARY: [number, number, number] = [0.98, 0.91, 0.55];
const circle = (at: LonLat, km: number, n = 108): LonLat[] => Array.from({ length: n + 1 }, (_, i) => travel(at, (i * 360) / n, km / 111.195));
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Owns the picture: camera, input, and what is lit at the current clock. React owns everything else. */
export class Stage {
  readonly planet: Planet;
  private overlay: CanvasRenderingContext2D;
  private incidents: Incident[] = [];
  private histories: Record<string, History> = {};
  private trust: Trust | null = null;
  private cities: City[] = [];
  private focus: Incident | null = null;
  private clock = Date.now();
  private curves = new Map<number, { P: Curve; S: Curve }>();
  private target: { lon: number; lat: number; radius: number } | null = null;
  private shift: [number, number] | null = null;
  private spin = { x: 0, y: 0 };
  private pointers = new Map<number, { x: number; y: number }>();
  private frame = 0;
  private last = 0;
  private dirty = true;
  private seenAt = 0;
  private lit = "";
  private hover: { x: number; y: number } | null = null;
  readonly still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** Milliseconds of main-thread work per frame, for the performance check. */
  readonly costs: number[] = [];
  onPick: (id: string) => void = () => {};
  /** Middle of the free area, as fractions of the canvas, and how much of it the planet may use. */
  layout = { x: 0.5, y: 0.5, room: 600 };

  /** Where the page has text of its own, as left, top, right and bottom on the canvas. Names on the map stay out of it. */
  covered: [number, number, number, number][] = [];

  constructor(private canvas: HTMLCanvasElement, labels: HTMLCanvasElement) {
    this.planet = new Planet(canvas);
    this.overlay = labels.getContext("2d")!;
    this.input();
    const loop = (t: number) => {
      this.frame = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (t - this.last) / 1000);
      this.last = t;
      const start = performance.now();
      if (this.move(dt) || this.dirty || !this.still) { this.dirty = false; this.paint(t / 1000); }
      this.costs.push(performance.now() - start);
      if (this.costs.length > 600) this.costs.shift();
    };
    this.frame = requestAnimationFrame(loop);
  }
  stop() { cancelAnimationFrame(this.frame); }
  touch() { this.dirty = true; }

  resize(width: number, height: number, layout: Stage["layout"]) {
    const dpr = Math.min(2, devicePixelRatio || 1), v = this.planet.view, o = this.overlay.canvas, first = v.width === 1, was = this.layout.room;
    this.layout = layout;
    this.planet.resize(width, height, dpr);
    o.width = width * dpr; o.height = height * dpr;
    this.shift = [width * (layout.x - 0.5), height * (layout.y - 0.5)];
    if (first) { v.shift = this.shift; this.shift = null; v.radius = this.home; }
    // Opening a panel makes room for it: the planet glides over instead of jumping.
    else if (layout.room !== was) this.target = { lon: this.target?.lon ?? v.lon, lat: this.target?.lat ?? v.lat, radius: ((this.target?.radius ?? v.radius) * layout.room) / was };
    this.dirty = true;
  }
  private get home() { return this.planet.view.flat ? this.layout.room / 5.1 : this.layout.room / 2.12; }

  setCities(c: City[]) { this.cities = c; this.dirty = true; }
  setTrust(t: Trust) { this.trust = t; this.relight(true); }
  setHeat(on: boolean) { this.planet.heat = on ? 1 : 0; this.dirty = true; }
  setFlat(on: boolean) {
    this.planet.view.flat = on ? 1 : 0;
    this.target = { lon: this.planet.view.lon, lat: on ? 12 : this.planet.view.lat, radius: this.home };
    this.dirty = true;
  }
  setWorld(incidents: Incident[], histories: Record<string, History>) { this.incidents = incidents; this.histories = histories; this.relight(true); }
  setClock(t: number) { this.clock = t; this.relight(false); }

  /** Opens an event: turns the planet to it and frames the ground it affects. */
  open(incident: Incident | null, fly = true) {
    this.focus = incident;
    this.planet.warnFocus = incident && incident.reports[0].rings ? 0.35 : 0;
    this.relight(true);
    if (incident && fly) this.frameFocus();
  }
  private frameFocus(wide = false) {
    const i = this.focus, at = i && groupCentre(i);
    if (!i || !at) return;
    let span = 30;
    const rings = i.reports.flatMap((r) => r.rings ?? []);
    if (rings.length) { const b = box(rings); span = Math.max(4, b.north - b.south, (b.east - b.west) * Math.cos((at[1] * Math.PI) / 180)) * 1.25; }
    if (i.hazard === "cyclone") span = 34;
    const radius = i.hazard === "earthquake" || wide ? this.home : Math.min(this.home * 7, Math.max(this.home, this.layout.room / ((span * Math.PI) / 180) / 1.1));
    // A storm is a standing column, so it is looked at from the side rather than from straight above.
    // The lean is limited by how close the camera is, so the storm never slides out of the frame.
    const lean = (Math.asin(Math.min(0.4, (this.layout.room * 0.26) / radius)) * 180) / Math.PI;
    const tilt = i.hazard === "cyclone" ? (at[1] > 0 ? -lean : lean) : Math.sign(at[1]) * -Math.min(12, Math.abs(at[1]) / 3);
    this.target = { lon: at[0], lat: Math.max(-70, Math.min(70, at[1] + (radius > this.home * 1.6 && i.hazard !== "cyclone" ? 0 : tilt))), radius };
  }
  zoom(factor: number) { const v = this.planet.view; this.target = { lon: v.lon, lat: v.lat, radius: this.clampRadius((this.target?.radius ?? v.radius) * factor) }; }
  /** Brings the epicentral region close, or the whole planet back. */
  closer(on: boolean) {
    const i = this.focus, at = i && groupCentre(i);
    if (!i || !at) return;
    if (!on) return this.frameFocus(true);
    const r = i.reports[0], km = r.magnitude ? Math.max(120, reach(r.magnitude, r.depth ?? 10, 4) * 1.1) : 900;
    this.target = { lon: at[0], lat: at[1], radius: this.clampRadius((this.layout.room / 2 / km) * 6371) };
  }
  private clampRadius(r: number) { return Math.min(26000, Math.max(this.home * 0.8, r)); }

  /** Works out what the clock lights up. Cheap enough to run on every step of a replay. */
  private relight(all: boolean) {
    this.dirty = true;
    const now = this.clock, lamps: Lamp[] = [], shown: Incident[] = [];
    for (const i of this.incidents) {
      const r = i.reports[0], h = this.histories[r.key];
      const known = i.hazard === "earthquake" ? (h?.origins[0]?.time ?? r.start) : Math.min(...i.reports.map((x) => x.start));
      const ended = i.hazard !== "earthquake" && i.reports.every((x) => x.end !== null && x.end < now && now < Date.now() - 6e5);
      if ((now < known && i !== this.focus) || ended) continue;
      shown.push(i);
      const at = groupCentre(i);
      if (!at) continue;
      const [red, green, blue] = INK[i.hazard], strength = Math.min(1, 0.22 + i.score.value / 8), mine = i === this.focus;
      if (i.hazard === "earthquake") {
        const m = (h && asKnown(h.origins, now)?.magnitude) ?? r.magnitude!, km = reach(m, r.depth ?? 10, 5);
        if (!mine) lamps.push({ at, km, px: 2.5 + Math.max(0, m - 4) * 2.6, ink: [red, green, blue, strength * 0.75] });
        for (const f of i.followers) if (f.at && now >= (this.histories[f.key]?.origins[0]?.time ?? f.start)) lamps.push({ at: f.at, km: 0, px: 2, ink: [red, green, blue, 0.35] });
      } else if (i.hazard === "cyclone") lamps.push({ at, km: 0, px: 5, ink: [red, green, blue, 0.4] });
      else if (!i.reports[0].rings) lamps.push({ at, km: 0, px: 2.5 + i.score.step * 4, ink: [red, green, blue, strength * (i.hazard === "wildfire" ? 0.5 : 0.8)] });
    }
    this.planet.setLamps(lamps);
    this.shown = shown;
    const lit = shown.map((i) => i.id).join() + this.focus?.id;
    if (all || lit !== this.lit) {
      this.lit = lit;
      const warned = shown.flatMap((i) => i.reports.filter((r) => r.rings?.length).map((r) => ({ rings: r.rings!, channel: CHANNEL[r.hazard] ?? 2, strength: (0.4 + 0.2 * (r.step ?? 0)) * (this.focus?.reports[0].rings && i !== this.focus ? 0.5 : 1) })));
      this.planet.setWarnings(warned);
      this.planet.setStorms(shown.flatMap((i) => {
        const c = i.extra.cyclone, at = i.reports[0].at;
        if (!c?.track.length || !at) return [];
        const eye = [...c.track].reverse().find((t) => !t.forecast) ?? c.track[0], gale = c.winds.find((w) => w.kmh === 60);
        const wide = gale ? Math.max(...gale.rings.flat().map((p) => arc(eye.at, p))) * 111 : 250;
        return [{ track: c.track, at: eye.at, km: Math.min(500, Math.max(180, wide * 0.6)), windKmh: i.reports[0].windKmh ?? 80, strength: this.focus && i !== this.focus ? 0.55 : 1 }];
      }));
    }
    this.outline();
  }
  private shown: Incident[] = [];

  private outline() {
    const i = this.focus, lines: Outline[] = [], p = this.planet;
    p.quake = null;
    if (!i) { p.setOutlines([]); return; }
    const r = i.reports[0];
    if (i.hazard === "earthquake" && r.at) {
      const h = this.histories[r.key], then = h ? asKnown(h.origins, this.clock) : null, minutes = (this.clock - r.start) / 60000;
      const at = then?.at ?? r.at, m = then?.magnitude ?? null, depth = then?.depth ?? r.depth ?? 10;
      p.quake = { at, shaken: m === null ? [0, 0, 0, 0, 0] : SHAKING.map((b) => reach(m, depth, b.mmi)), power: m === null ? 0 : 1 };
      const contours = i.extra.shake && h && h.shakes.length && this.clock >= h.shakes[0].time ? i.extra.shake.contours : null;
      if (contours) for (const c of contours) for (const points of c.lines) lines.push({ points, ink: [0.8, 0.9, 1, 0.16 + (c.mmi - 4) * 0.14], width: 1.2 });
      else if (m !== null) for (const b of SHAKING) { const km = reach(m, depth, b.mmi); if (km > 0) lines.push({ points: circle(at, km), ink: [0.8, 0.9, 1, 0.2 + (b.mmi - 5) * 0.12], width: 1 }); }
      if (then && this.trust) {
        const s = this.trust.shift[kindOf(then.type)][ageBand(minutes)];
        // The dashed ring is how far nine in ten epicentres of this kind and age ended up from where they were.
        if (s && s[2] >= 20 && s[1] >= 1) lines.push({ points: circle(at, s[1]), ink: [...CANARY, 0.9], width: 1.6, dash: true });
      }
    }
    const c = i.extra.cyclone;
    if (c) {
      for (const w of c.winds) for (const points of w.rings) lines.push({ points, ink: [0.42, 0.95, 0.9, w.kmh / 260], width: 1.2 });
      const bulletin = [...c.track].reverse().find((t) => !t.forecast);
      if (bulletin && this.trust) for (const t of c.track.filter((x) => x.forecast)) {
        const hours = (t.time - bulletin.time) / 36e5, s = this.trust.storms.find((x) => x.hours === Math.round(hours));
        if (s && Math.round(hours) % 24 === 0) lines.push({ points: circle(t.at, s.p90), ink: [...CANARY, 0.85], width: 1.5, dash: true });
      }
    }
    if (!c && i.hazard !== "earthquake") for (const x of i.reports) for (const points of x.rings ?? []) lines.push({ points: [...points, points[0]], ink: [...INK[i.hazard], 0.1 + 0.09 * (x.step ?? 0)] as Outline["ink"], width: 1 });
    p.setOutlines(lines);
  }

  private times(depth: number) {
    const key = Math.round(depth / 5) * 5;
    if (!this.curves.has(key)) this.curves.set(key, { P: curve("P", key), S: curve("S", key) });
    return this.curves.get(key)!;
  }
  /** Travel times from the open earthquake to a place. */
  arrivals(at: LonLat) {
    const r = this.focus?.hazard === "earthquake" ? this.focus.reports[0] : null;
    if (!r?.at) return null;
    const d = arc(r.at, at), t = this.times(r.depth ?? 10);
    return { degrees: d, p: arrival(t.P, d), s: arrival({ mantle: t.S.mantle, core: t.S.core }, d) };
  }
  private waves() {
    const r = this.focus?.hazard === "earthquake" ? this.focus.reports[0] : null, w = this.planet.wave;
    const seconds = r ? (this.clock - r.start) / 1000 : -1;
    if (!r || seconds < 0 || seconds > 1650) { w.strength = 0; return; }
    const t = this.times(r.depth ?? 10);
    w.p = front(t.P.mantle, seconds); w.s = front(t.S.mantle, seconds);
    // Beyond the shadow the core delivers P again; the first strong arrivals come near 143 degrees.
    w.core = front(t.P.core, seconds, 143);
    w.strength = Math.min(1, seconds / 20) * Math.min(1, (1650 - seconds) / 200);
  }

  private move(dt: number) {
    const v = this.planet.view, to = this.shift;
    if (to) {
      const k = this.still ? 1 : ease(6, dt);
      v.shift = [v.shift[0] + (to[0] - v.shift[0]) * k, v.shift[1] + (to[1] - v.shift[1]) * k];
      if (Math.hypot(to[0] - v.shift[0], to[1] - v.shift[1]) < 0.3) { v.shift = to; this.shift = null; }
      this.dirty = true;
    }
    if (this.target) {
      const k = this.still ? 1 : ease(3.4, dt), dx = wrap(this.target.lon - v.lon);
      v.lon = wrap(v.lon + dx * k); v.lat += (this.target.lat - v.lat) * k;
      v.radius *= (this.target.radius / v.radius) ** k;
      if (Math.abs(dx) < 0.02 && Math.abs(this.target.lat - v.lat) < 0.02 && Math.abs(this.target.radius / v.radius - 1) < 0.001) this.target = null;
      return true;
    }
    if (!this.pointers.size && (Math.abs(this.spin.x) > 0.01 || Math.abs(this.spin.y) > 0.01)) {
      this.turn(this.spin.x * dt * 60, this.spin.y * dt * 60);
      const drag = 1 - ease(3.2, dt);
      this.spin.x *= drag; this.spin.y *= drag;
      return true;
    }
    return false;
  }
  private turn(dx: number, dy: number) {
    const v = this.planet.view, k = 180 / Math.PI / v.radius / (v.morph ? 1.2 : 1);
    v.lon = wrap(v.lon - (dx * k) / Math.max(0.35, Math.cos((v.lat * Math.PI) / 180)));
    v.lat = Math.max(-85, Math.min(85, v.lat + dy * k));
  }

  private input() {
    const c = this.canvas;
    let travelled = 0, pinch = 0;
    const local = (e: PointerEvent | WheelEvent) => { const b = c.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
    c.addEventListener("pointerdown", (e) => { c.setPointerCapture(e.pointerId); this.pointers.set(e.pointerId, local(e)); travelled = 0; pinch = 0; this.target = null; this.spin = { x: 0, y: 0 }; });
    c.addEventListener("pointermove", (e) => {
      const p = local(e), was = this.pointers.get(e.pointerId);
      if (!was) { this.hover = e.pointerType === "mouse" ? p : null; c.style.cursor = this.pick(p) ? "pointer" : "grab"; this.dirty = true; return; }
      this.pointers.set(e.pointerId, p);
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) this.planet.view.radius = this.clampRadius((this.planet.view.radius * d) / pinch);
        pinch = d; travelled = 99;
      } else {
        const dx = p.x - was.x, dy = p.y - was.y;
        travelled += Math.hypot(dx, dy);
        this.turn(dx, dy);
        this.spin = { x: this.spin.x * 0.6 + dx * 0.4, y: this.spin.y * 0.6 + dy * 0.4 };
        this.seenAt = performance.now();
      }
      this.hover = null; this.dirty = true;
    });
    const up = (e: PointerEvent) => {
      if (!this.pointers.delete(e.pointerId)) return;
      pinch = 0;
      if (performance.now() - this.seenAt > 80) this.spin = { x: 0, y: 0 };
      if (e.type === "pointerup" && travelled < 6) { const p = local(e), hit = this.pick(p); if (hit) this.onPick(hit); else { this.hover = p; this.dirty = true; } }
    };
    c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
    c.addEventListener("pointerleave", () => { this.hover = null; this.dirty = true; });
    c.addEventListener("wheel", (e) => {
      // On phones and in the stacked layout the page scrolls; a trackpad pinch or the wide layout zooms.
      if (!e.ctrlKey && getComputedStyle(c).getPropertyValue("--wheel").trim() !== "zoom") return;
      e.preventDefault();
      const v = this.planet.view, p = local(e), before = v.unproject(p.x, p.y);
      this.target = null;
      v.radius = this.clampRadius(v.radius * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
      const after = v.unproject(p.x, p.y);
      if (before && after) { v.lon = wrap(v.lon + wrap(before[0] - after[0])); v.lat = Math.max(-85, Math.min(85, v.lat + before[1] - after[1])); }
      this.dirty = true;
    }, { passive: false });
    c.addEventListener("keydown", (e) => {
      const step = 60, act: Record<string, () => void> = { ArrowLeft: () => this.turn(step, 0), ArrowRight: () => this.turn(-step, 0), ArrowUp: () => this.turn(0, step), ArrowDown: () => this.turn(0, -step), "+": () => this.zoom(1.5), "=": () => this.zoom(1.5), "-": () => this.zoom(1 / 1.5) };
      if (act[e.key]) { act[e.key](); e.preventDefault(); this.dirty = true; }
    });
  }
  private pick(p: { x: number; y: number }) {
    let best: string | null = null, near = 22;
    for (const i of this.shown) {
      const at = groupCentre(i);
      if (!at) continue;
      const q = this.planet.view.project(at);
      if (q.front <= 0) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y) - Math.min(6, i.score.value);
      if (d < near) { near = d; best = i.id; }
    }
    return best;
  }

  private paint(seconds: number) {
    this.planet.sun = this.clock;
    this.waves();
    this.planet.draw(this.still ? 0 : seconds);
    this.labels();
  }

  private labels() {
    const g = this.overlay, v = this.planet.view, dpr = Math.min(2, devicePixelRatio || 1), taken = [...this.covered];
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, v.width, v.height);
    g.textBaseline = "middle"; g.lineJoin = "round";
    const face = `"Schibsted Grotesk", sans-serif`;
    const write = (text: string, x: number, y: number, font: string, ink: string, force = false) => {
      g.font = font;
      const w = g.measureText(text).width;
      if (x + w > v.width - 6) x -= w + 18;
      const b: [number, number, number, number] = [x - 3, y - 9, x + w + 3, y + 9];
      if (!force && taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1])) return false;
      taken.push(b);
      g.strokeStyle = "rgba(5,8,22,.85)"; g.lineWidth = 3.5; g.strokeText(text, x, y);
      g.fillStyle = ink; g.fillText(text, x, y);
      return true;
    };
    const f = this.focus, r = f?.reports[0], epicentre = f && groupCentre(f);
    if (f && r && epicentre) {
      const q = v.project(epicentre);
      if (q.front > 0) {
        if (f.hazard === "earthquake") {
          g.strokeStyle = "#FBEB9A"; g.lineWidth = 1.6; g.beginPath();
          for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) { g.moveTo(q.x + dx * 4, q.y + dy * 4); g.lineTo(q.x + dx * 11, q.y + dy * 11); }
          g.stroke();
        }
        taken.push([q.x - 12, q.y - 12, q.x + 12, q.y + 12]);
      }
      if (f.hazard === "earthquake" && this.planet.quake?.power) {
        this.planet.quake.shaken.forEach((km, k) => { if (km * v.radius / 6371 < 26) return; const p = v.project(travel(epicentre, 0, km / 111.195)); if (p.front > 0) write(ROMAN[k + 5], p.x - 4, p.y, `600 12px ${face}`, "#CFE0FF"); });
      }
      const w = this.planet.wave;
      if (w.strength > 0.1) for (const [name, d] of [["P", w.p], ["S", w.s]] as const) {
        if (d === null || d < 4) continue;
        for (const bearing of [70, 290, 120, 240, 20, 160]) { const p = v.project(travel(epicentre, bearing, d)); if (p.front > 0.15) { write(name, p.x + 4, p.y, `700 13px ${face}`, "#EAF1FF", true); break; } }
      }
    }
    // Events first, by consequence, then towns by size.
    const room = v.width < 700 ? 3 : 7;
    let named = 0;
    for (const i of this.shown) {
      if (named >= room || i === f) continue;
      const at = groupCentre(i), q = at && v.project(at);
      if (!q || q.front < 0.25 || i.score.value < 1.5) continue;
      const name = this.short(i);
      if (write(name, q.x + 9, q.y, `600 12px ${face}`, "rgba(226,234,255,.92)")) named++;
    }
    const zoom = v.radius / 6371, smallest = zoom > 1.2 ? 60 : zoom > 0.6 ? 200 : zoom > 0.3 ? 700 : zoom > 0.16 ? 2500 : Infinity;
    let towns = 0;
    if (smallest < Infinity) for (const [name, , lon, lat, k] of this.cities) {
      if (k < smallest || towns > 34) break;
      const q = v.project([lon, lat]);
      if (q.front < 0.2 || q.x < 0 || q.y < 0 || q.x > v.width || q.y > v.height) continue;
      if (write(name, q.x + 5, q.y, `400 12px ${face}`, "rgba(255,226,178,.78)")) { towns++; g.fillStyle = "rgba(255,226,178,.9)"; g.fillRect(q.x - 1, q.y - 1, 2, 2); }
    }
    if (this.hover) this.tip(this.hover, face);
  }
  private short(i: Incident) {
    const r = i.reports[0];
    if (i.hazard === "earthquake") { const h = this.histories[r.key], m = (h && asKnown(h.origins, this.clock)?.magnitude) ?? r.magnitude!; return `M ${m.toFixed(1)}`; }
    if (i.hazard === "cyclone") return (r.name ?? "Cyclone").replace(/-\d+$/, "").toLowerCase().replace(/^./, (c) => c.toUpperCase());
    return { flood: "Flood", volcano: "Eruption", wildfire: "Wildfire", drought: "Drought", storm: "Storms", winter: "Snow and ice", wind: "Wind", heat: "Heat", cold: "Cold" }[i.hazard as string] ?? "";
  }
  private tip(p: { x: number; y: number }, face: string) {
    const at = this.planet.view.unproject(p.x, p.y), t = at && this.arrivals(at);
    if (!at || !t || t.degrees < 0.5) return;
    const clock = (s: number) => `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, "0")} s`;
    const lines = [t.p !== null ? `P wave after ${clock(t.p)}` : "In the core's shadow: no direct P wave", ...(t.s !== null ? [`S wave after ${clock(t.s)}`] : [])];
    const g = this.overlay, v = this.planet.view;
    g.font = `500 12.5px ${face}`;
    const w = Math.max(...lines.map((l) => g.measureText(l).width)) + 18, x = Math.min(v.width - w - 6, p.x + 14), y = Math.max(8, p.y - 20 * lines.length - 6);
    g.fillStyle = "#FBEB9A"; g.fillRect(x, y, w, 18 * lines.length + 10);
    g.fillStyle = "#11173A";
    lines.forEach((l, k) => g.fillText(l, x + 9, y + 14 + k * 18));
  }
}
