const plots = new WeakMap<Element, { from: unknown[]; draw: () => void }>();
const watch = new ResizeObserver((all) => { for (const { target } of all) if (target.isConnected) plots.get(target)?.draw(); else watch.unobserve(target); });

/** Draws on a canvas when what it is drawn from has changed, and again when its size does. */
export function plot(c: HTMLCanvasElement, from: unknown[], picture: (g: CanvasRenderingContext2D, width: number, height: number) => void) {
  const last = plots.get(c);
  if (last && from.every((x, k) => x === last.from[k])) return;
  const draw = () => {
    const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, devicePixelRatio || 1), g = c.getContext("2d")!;
    if (!w) return;
    c.width = w * dpr; c.height = h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    picture(g, w, h);
  };
  plots.set(c, { from, draw });
  draw();
  if (last) return;
  watch.observe(c);
  void document.fonts?.ready.then(() => plots.get(c)?.draw());
}
