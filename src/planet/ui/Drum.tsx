import { useEffect, useRef } from "react";
import type { History } from "../engine/history";
import type { Incident } from "../engine/world";

const DAY = 864e5;
/** Midnight UTC that begins the first of the seven lines. */
export const drumStart = (now: number) => Math.floor(now / DAY) * DAY - 6 * DAY;

/**
 * The week as a drum record: one line per UTC day, the way a seismograph writes. Each earthquake
 * swings the line by its magnitude; warnings and storms lie under it as bars from the hour they began.
 */
export function Drum({ incidents, histories, clock, now, live, focus, onClock, onLive }: { incidents: Incident[]; histories: Record<string, History>; clock: number; now: number; live: boolean; focus: string | null; onClock: (t: number) => void; onLive: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), holding = useRef<{ x: number; t: number } | null>(null), start = drumStart(now);
  useEffect(() => {
    const c = canvas.current!;
    const draw = () => {
      const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, devicePixelRatio || 1), g = c.getContext("2d")!;
      if (!w) return;
      c.width = w * dpr; c.height = h * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const left = 50, wide = w - left - 8, row = h / 7, X = (t: number) => left + (((t - start) % DAY) / DAY) * wide, Y = (d: number) => (d + 0.5) * row;
      const swing = new Float32Array(Math.ceil(wide * 7) + 1), mine = new Uint8Array(swing.length);
      for (const i of incidents) if (i.hazard === "earthquake") for (const r of [i.reports[0], ...i.followers]) {
        const from = ((r.start - start) / DAY) * wide, m = r.magnitude!, size = Math.min(1, (m - 3.8) / 3.4) ** 1.5, coda = 4 + size * 46;
        for (let k = 0; k < coda * 4; k++) { const p = Math.floor(from) + k; if (p < 0 || p >= swing.length) continue; const a = size * Math.exp(-k / coda) * Math.sin(k * 2.1 + (p % 3)); if (Math.abs(a) > Math.abs(swing[p])) { swing[p] = a; if (i.id === focus) mine[p] = 1; } }
      }
      g.font = `500 11px "Schibsted Grotesk", sans-serif`; g.textBaseline = "middle";
      for (let d = 0; d < 7; d++) {
        const y = Y(d), t0 = start + d * DAY;
        g.fillStyle = clock >= t0 && clock < t0 + DAY ? "#FBEB9A" : "rgba(196,208,248,.72)";
        g.fillText(new Date(t0).toLocaleDateString("en", { weekday: "short", day: "numeric", timeZone: "UTC" }).replace(/^(\w+) (\d+)$/, "$2 $1").replace(/^(\d+ \w+).*$/, "$1"), 2, y);
        for (const bright of [false, true]) {
          g.beginPath();
          for (let x = 0; x <= wide; x++) {
            const p = Math.floor(d * wide + x), t = t0 + (x / wide) * DAY;
            if (t > now) break;
            const on = mine[p] === 1;
            const yy = y - swing[p] * row * 1.25;
            if (bright && !on) { g.moveTo(left + x, yy); continue; }
            if (x) g.lineTo(left + x, yy); else g.moveTo(left + x, yy);
          }
          g.lineWidth = bright ? 1.4 : 1;
          g.strokeStyle = bright ? "#FBEB9A" : "rgba(168,190,255,.62)";
          g.stroke();
        }
      }
      if (clock < now - 6e4) {
        // What had not happened yet at this moment is dimmed, not hidden.
        g.fillStyle = "rgba(5,8,22,.62)";
        const d = Math.floor((clock - start) / DAY);
        g.fillRect(X(clock), d * row, w, row);
        g.fillRect(left, (d + 1) * row, w, h);
      }
      const d = Math.max(0, Math.min(6, Math.floor((clock - start) / DAY))), x = clock < start ? left : X(clock);
      g.fillStyle = "#FBEB9A";
      g.fillRect(x - 1, d * row, 2, row);
      g.beginPath(); g.arc(x, Y(d), 4, 0, 7); g.fill();
    };
    draw();
    const watch = new ResizeObserver(draw);
    watch.observe(c);
    return () => watch.disconnect();
  }, [incidents, histories, clock, now, focus, start]);
  const go = (t: number) => { if (t >= now) onLive(); else onClock(Math.max(start, t)); };
  const at = (e: { clientX: number; clientY: number }) => {
    const b = canvas.current!.getBoundingClientRect(), d = Math.max(0, Math.min(6, Math.floor(((e.clientY - b.top) / b.height) * 7))), f = Math.max(0, Math.min(0.9999, (e.clientX - b.left - 50) / (b.width - 58)));
    return start + (d + f) * DAY;
  };
  return (
    <canvas
      ref={canvas} className="drum" role="slider" tabIndex={0} aria-label="The last seven days, one line per UTC day" aria-valuemin={start} aria-valuemax={now} aria-valuenow={Math.round(clock)}
      aria-valuetext={live ? "Now" : new Date(clock).toUTCString()}
      onPointerDown={(e) => { const t = at(e); holding.current = { x: e.clientX, t }; e.currentTarget.setPointerCapture(e.pointerId); go(t); }}
      onPointerMove={(e) => {
        const h = holding.current;
        // The lines are thinner than a fingertip, so a finger moves along time and never hops a day by accident.
        if (h) go(e.pointerType === "touch" ? h.t + ((e.clientX - h.x) / (e.currentTarget.clientWidth - 58)) * DAY : at(e));
      }} onPointerUp={() => (holding.current = null)} onPointerCancel={() => (holding.current = null)}
      onKeyDown={(e) => { const s = { ArrowLeft: -9e5, ArrowRight: 9e5, ArrowUp: -DAY, ArrowDown: DAY }[e.key]; if (e.key === "End") { e.preventDefault(); onLive(); } else if (s) { e.preventDefault(); go(clock + s); } }}
    />
  );
}
