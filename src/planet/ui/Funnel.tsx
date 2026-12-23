import { useEffect, useRef } from "react";
import { type History, asKnown } from "../engine/history";
import { AGES, type Trust, kindOf, range, size } from "../engine/trust";
import { since } from "../engine/wire";

/** Ages on the axis, in minutes: five minutes to sixty days, evenly spaced by factor. */
export const FIRST = 5, LAST = 86400;
export const toX = (minutes: number) => Math.log(Math.max(FIRST, minutes) / FIRST) / Math.log(LAST / FIRST);
export const toMinutes = (x: number) => FIRST * (LAST / FIRST) ** Math.min(1, Math.max(0, x));
const TICKS: [number, string][] = [[10, "10 min"], [60, "1 hour"], [1440, "1 day"], [10080, "1 week"], [43200, "1 month"]];
const INK = "17,23,58";

/**
 * Hundreds of past magnitudes on their way to the value they settled at, with this one drawn over
 * them. Dragging along it moves the page's clock.
 */
export function Funnel({ history, trust, minutes, nowMinutes, onMinutes }: { history: History; trust: Trust; minutes: number; nowMinutes: number; onMinutes: (m: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), holding = useRef(false);
  useEffect(() => {
    const c = canvas.current!;
    const draw = () => {
      const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, devicePixelRatio || 1), g = c.getContext("2d")!;
      if (!w) return;
      c.width = w * dpr; c.height = h * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const left = 34, right = 6, top = 10, foot = 22, wide = w - left - right, tall = h - top - foot, mid = top + tall / 2;
      const X = (m: number) => left + toX(m) * wide, Y = (d: number) => mid - (Math.max(-0.65, Math.min(0.65, d)) / 0.65) * (tall / 2);
      const known = asKnown(history.origins, history.origin + minutes * 60000), current = asKnown(history.origins, Infinity), kind = kindOf((known ?? current)?.type ?? "mww");

      // Nine in ten past numbers of this kind lay inside this band, age by age.
      g.fillStyle = `rgba(${INK},.09)`;
      let from = FIRST;
      for (const [i, a] of AGES.entries()) {
        const moves = trust.magnitude[kind][i], to = i === AGES.length - 1 ? LAST : a.until;
        if (size(moves) >= 20) { const [lo, hi] = range(moves, 0.9), y1 = Y(-lo / 10 + 0.03), y2 = Y(-hi / 10 - 0.03); g.fillRect(X(from), y1, X(to) - X(from), y2 - y1); }
        from = to;
      }
      g.lineWidth = 1;
      // A tenth of a pixel of scatter keeps hundreds of identical paths from reading as one line.
      trust.traces.forEach((t, i) => {
        if (t.kind !== kind && t.kind !== "early") return;
        const wobble = (((i * 7919) % 97) / 97 - 0.5) * 0.045;
        g.strokeStyle = `rgba(${INK},${t.steps.length > 1 ? 0.34 : 0.09})`;
        g.beginPath();
        t.steps.forEach(([m, d], k) => { const x = X(m), y = Y(d / 10 + wobble); if (k) g.lineTo(x, Y(t.steps[k - 1][1] / 10 + wobble)); if (k) g.lineTo(x, y); else g.moveTo(x, y); });
        g.lineTo(X(LAST), Y(wobble));
        g.stroke();
      });

      if (current) {
        g.strokeStyle = g.fillStyle = `rgb(${INK})`;
        g.lineWidth = 2.6; g.lineJoin = "round";
        const steps: [number, number][] = [];
        for (const { time } of history.origins) { const d = asKnown(history.origins, time)!.magnitude - current.magnitude; if (steps.at(-1)?.[1] !== d) steps.push([(time - history.origin) / 60000, d]); }
        g.beginPath();
        steps.forEach(([m, d], k) => { if (k) { g.lineTo(X(m), Y(steps[k - 1][1])); g.lineTo(X(m), Y(d)); } else g.moveTo(X(m), Y(d)); });
        g.lineTo(X(Math.max(nowMinutes, steps[0]?.[0] ?? 0)), Y(0));
        g.stroke();
        for (const [m, d] of steps) { g.beginPath(); g.arc(X(m), Y(d), 3.6, 0, 7); g.fill(); }
      }
      g.font = `500 11.5px "Schibsted Grotesk", sans-serif`; g.textBaseline = "middle";
      g.fillStyle = `rgba(${INK},.78)`;
      g.textAlign = "right";
      for (const d of [0.5, 0, -0.5]) g.fillText(d > 0 ? `+${d}` : d ? `−${-d}` : "0", left - 7, Y(d));
      g.textAlign = "center";
      for (const [m, label] of TICKS) { g.fillText(label, Math.min(w - 22, X(m)), h - 8); g.fillRect(X(m), h - foot, 1, 4); }

      const x = X(minutes);
      g.fillStyle = `rgb(${INK})`; g.fillRect(x - 1, top - 4, 2, tall + 8);
      g.beginPath(); g.arc(x, top + tall + 4, 7, 0, 7); g.fill();
      g.fillStyle = "#FBEB9A"; g.beginPath(); g.arc(x, top + tall + 4, 2.6, 0, 7); g.fill();
    };
    draw();
    const watch = new ResizeObserver(draw);
    watch.observe(c);
    void document.fonts?.ready.then(draw);
    return () => watch.disconnect();
  }, [history, trust, minutes, nowMinutes]);
  const at = (clientX: number) => { const b = canvas.current!.getBoundingClientRect(); onMinutes(Math.min(nowMinutes, toMinutes((clientX - b.left - 34) / (b.width - 40)))); };
  return (
    <canvas
      ref={canvas} className="funnel" role="slider" tabIndex={0}
      aria-label="Age of the numbers since the earthquake" aria-valuemin={FIRST} aria-valuemax={Math.round(nowMinutes)} aria-valuenow={Math.round(minutes)} aria-valuetext={`${since(minutes * 60000)} after the earthquake`}
      onPointerDown={(e) => { holding.current = true; e.currentTarget.setPointerCapture(e.pointerId); at(e.clientX); }}
      onPointerMove={(e) => holding.current && at(e.clientX)}
      onPointerUp={() => (holding.current = false)} onPointerCancel={() => (holding.current = false)}
      onKeyDown={(e) => { const s = { ArrowLeft: -0.02, ArrowRight: 0.02, Home: -9, End: 9 }[e.key]; if (s) { e.preventDefault(); onMinutes(Math.min(nowMinutes, toMinutes(toX(minutes) + s))); } }}
    />
  );
}
