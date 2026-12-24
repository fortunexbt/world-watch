import { useEffect, useRef } from "react";
import type { History } from "../engine/history";
import type { Incident } from "../engine/world";

const DAY = 864e5, WEEK = 7 * DAY;
/** Midnight UTC that begins the first of the seven days. */
export const drumStart = (now: number) => Math.floor(now / DAY) * DAY - 6 * DAY;

/** The week as one seismograph line. Each earthquake swings it by its magnitude, and the open one is lit. */
export function Drum({ incidents, histories, clock, now, live, focus, onClock, onLive }: { incidents: Incident[]; histories: Record<string, History>; clock: number; now: number; live: boolean; focus: string | null; onClock: (t: number) => void; onLive: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), holding = useRef(false), start = drumStart(now);
  useEffect(() => {
    const c = canvas.current!;
    const draw = () => {
      const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, devicePixelRatio || 1), g = c.getContext("2d")!;
      if (!w) return;
      c.width = w * dpr; c.height = h * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const X = (t: number) => ((t - start) / WEEK) * w, y = (h - 16) / 2, end = X(now), at = X(Math.max(start, clock));
      const swing = new Float32Array(Math.ceil(w) + 1), mine = new Uint8Array(swing.length);
      for (const i of incidents) if (i.hazard === "earthquake") for (const r of [i.reports[0], ...i.followers]) {
        const from = Math.floor(X(r.start)), size = Math.min(1, (r.magnitude! - 3.8) / 3.4) ** 1.5, coda = 1 + size * 0.012 * w;
        for (let k = 0; k < coda * 4; k++) { const p = from + k; if (p < 0 || p >= swing.length) continue; const a = size * Math.exp(-k / coda) * Math.cos(k * 2.4); if (Math.abs(a) > Math.abs(swing[p])) swing[p] = a; if (i.id === focus && k < coda * 2) mine[p] = 1; }
      }
      for (const bright of [false, true]) for (const past of [true, false]) {
        g.beginPath();
        let on = false;
        for (let x = 0; x <= Math.min(w, end); x++) {
          // What had not happened yet at this moment is dimmed, not hidden.
          if ((mine[x] === 1) !== bright || x <= at !== past) { on = false; continue; }
          const yy = y - swing[x] * y;
          if (on) g.lineTo(x, yy); else g.moveTo(x ? x - 1 : 0, y - (swing[x - 1] ?? 0) * y), g.lineTo(x, yy);
          on = true;
        }
        g.globalAlpha = past ? 1 : 0.35; g.lineWidth = bright ? 1.5 : 1; g.strokeStyle = bright ? "#FBEB9A" : "rgba(168,190,255,.7)";
        g.stroke();
      }
      g.globalAlpha = 1; g.font = `500 11px "Schibsted Grotesk", sans-serif`; g.textBaseline = "alphabetic";
      for (let d = 0; d < 7; d++) {
        const t = start + d * DAY;
        g.fillStyle = clock >= t && clock < t + DAY ? "#FBEB9A" : "rgba(196,208,248,.72)";
        g.fillText(new Date(t).toLocaleDateString("en", { weekday: "short", timeZone: "UTC" }), X(t), h - 2);
      }
      g.fillStyle = "#FBEB9A";
      g.fillRect(at - 1, 0, 2, h - 16);
      g.beginPath(); g.arc(Math.max(5, Math.min(w - 5, at)), y, 5, 0, 7); g.fill();
    };
    draw();
    const watch = new ResizeObserver(draw);
    watch.observe(c);
    return () => watch.disconnect();
  }, [incidents, histories, clock, now, focus, start]);
  const go = (t: number) => { if (t >= now) onLive(); else onClock(Math.max(start, t)); };
  const at = (e: { clientX: number }) => { const b = canvas.current!.getBoundingClientRect(); return start + ((e.clientX - b.left) / b.width) * WEEK; };
  return (
    <canvas
      ref={canvas} className="drum" role="slider" tabIndex={0} aria-label="The last seven days, in UTC" aria-valuemin={start} aria-valuemax={now} aria-valuenow={Math.round(clock)}
      aria-valuetext={live ? "Now" : new Date(clock).toUTCString()}
      onPointerDown={(e) => { holding.current = true; e.currentTarget.setPointerCapture(e.pointerId); go(at(e)); }}
      onPointerMove={(e) => { if (holding.current) go(at(e)); }} onPointerUp={() => (holding.current = false)} onPointerCancel={() => (holding.current = false)}
      onKeyDown={(e) => { const s = { ArrowLeft: -9e5, ArrowRight: 9e5, ArrowUp: -DAY, ArrowDown: DAY }[e.key]; if (e.key === "End") { e.preventDefault(); onLive(); } else if (s) { e.preventDefault(); go(clock + s); } }}
    />
  );
}
