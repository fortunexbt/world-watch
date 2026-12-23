// Builds the trust tables the page shows and measures whether they hold on earthquakes they never saw.
//   npm run eval:revisions
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { matchQuakes } from "../src/planet/engine/fuse";
import { type History, LEVELS, asKnown } from "../src/planet/engine/history";
import { AGES, type Kind, type Moves, type Trust, buildTrust, movedAtLeast, range, readings, size, tenths } from "../src/planet/engine/trust";
import type { Report } from "../src/planet/engine/types";

type Row = History & { set: "all" | "sample"; shown: { magnitude: number; type: string; alert: string | null; at: number[] } };
const rows: Row[] = gunzipSync(readFileSync("eval/revisions/histories.jsonl.gz")).toString().trim().split("\n").map((l) => JSON.parse(l));
rows.sort((a, b) => a.origin - b.origin || (a.id < b.id ? -1 : 1));
const iso = (t: number) => new Date(t).toISOString().slice(0, 10), pct = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : null);

// 1. Does the replay end where the catalogue is? If the rule for "what was shown" is wrong, this fails.
const settled = rows.filter((r) => r.origins.length), agree = settled.filter((r) => Math.abs(asKnown(r.origins, Infinity)!.magnitude - r.shown.magnitude) < 0.051);

// 2. Split by time: tables from the first sixteen months, tested on what came after.
const CUT = Date.parse("2026-01-01"), train = settled.filter((r) => r.origin < CUT), test = settled.filter((r) => r.origin >= CUT);
const learned = buildTrust(train, [iso(train[0].origin), iso(train.at(-1)!.origin)]);
const pooled: Moves = {};
for (const kind of Object.values(learned.magnitude)) for (const m of kind) for (const [k, v] of Object.entries(m)) pooled[k] = (pooled[k] ?? 0) + v;
/** Interval score at 90% (Gneiting and Raftery, 2007): width plus a penalty for each miss. Lower is better. */
const interval = ([lo, hi]: [number, number], x: number) => hi - lo + (x < lo ? 20 * (lo - x) : x > hi ? 20 * (x - hi) : 0);
interface Cell { n: number; inside: number; width: number; score: number; pooled: number; pooledInside: number; still: number }
const zero = (): Cell => ({ n: 0, inside: 0, width: 0, score: 0, pooled: 0, pooledInside: 0, still: 0 });
const byBand = AGES.map(zero), byKind: Record<Kind, Cell> = { early: zero(), body: zero(), moment: zero(), local: zero() }, all = zero();
const loss = AGES.map(() => ({ n: 0, held: 0, saidHold: 0 }));
for (const h of test) for (const r of readings(h)) {
  if (r.kind && r.moved !== null && size(learned.magnitude[r.kind][r.band]) >= 20) {
    const said = range(learned.magnitude[r.kind][r.band], 0.9), flat = range(pooled, 0.9), x = r.moved;
    for (const c of [byBand[r.band], byKind[r.kind], all]) {
      c.n++; c.width += said[1] - said[0]; c.score += interval(said, x); c.pooled += interval(flat, x);
      if (x >= said[0] && x <= said[1]) c.inside++;
      if (x >= flat[0] && x <= flat[1]) c.pooledInside++;
      if (x === 0) c.still++;
    }
  }
  if (r.loss) {
    const row = learned.loss[r.band][LEVELS.indexOf(r.loss[0])], total = row.reduce((s, v) => s + v, 0);
    if (total >= 20) { loss[r.band].n++; loss[r.band].saidHold += row[LEVELS.indexOf(r.loss[0])] / total; if (r.loss[0] === r.loss[1]) loss[r.band].held++; }
  }
}
const show = (c: Cell) => ({ n: c.n, insidePercent: pct(c.inside, c.n), meanWidth: c.n ? Math.round((c.width / c.n) * 10) / 100 : null, intervalScore: c.n ? Math.round((c.score / c.n) * 10) / 100 : null, oneBandForAll: c.n ? { insidePercent: pct(c.pooledInside, c.n), intervalScore: Math.round((c.pooled / c.n) * 10) / 100 } : null, neverMovedPercent: pct(c.still, c.n) });

// 3. Who was early, and how close: the Pacific Tsunami Warning Center against the first USGS number.
const pairs = settled.flatMap((r) => {
  const pt = r.origins.find((o) => o.source === "pt"), us = r.origins.find((o) => o.source === "us"), last = asKnown(r.origins, Infinity)!;
  return pt && us ? [{ lead: (us.time - pt.time) / 6e4, pt: Math.abs(tenths(last.magnitude, pt.magnitude)), us: Math.abs(tenths(last.magnitude, us.magnitude)), bias: tenths(pt.magnitude, last.magnitude) }] : [];
});
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? Math.round(s[s.length >> 1] * 10) / 10 : null; };
const mean = (v: number[]) => Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 100;

// 4. Joining agencies, with GDACS's own pointer to the USGS record hidden from the matcher.
const m = JSON.parse(readFileSync("eval/revisions/matches.json", "utf8")) as { gdacs: Report[]; usgs: Report[]; from: string; to: string };
const joined = matchQuakes(m.usgs, m.gdacs, false), truth = new Map(m.gdacs.map((g) => [g.key, m.usgs.find((u) => g.aliases!.includes(u.id) || u.aliases?.some((a) => g.aliases!.includes(a)))?.key]));
let right = 0, wrong = 0;
for (const [u, g] of joined) if (truth.get(g.key) === u) right++; else wrong++;
const findable = [...truth.values()].filter(Boolean).length;

const results = {
  earthquakes: settled.length, everyEventFromM53: rows.filter((r) => r.set === "all").length, sampledBelow: rows.filter((r) => r.set === "sample").length, span: [iso(settled[0].origin), iso(settled.at(-1)!.origin)],
  replayEndsAtCatalogueValue: { events: settled.length, agree: agree.length, percent: pct(agree.length, settled.length) },
  everMoved: { percent: pct(settled.filter((r) => new Set(r.origins.filter((o) => o.source === "us").map((o) => o.magnitude.toFixed(1))).size > 1).length, settled.length) },
  heldOut: { trainedOn: train.length, testedOn: test.length, from: iso(CUT), all: show(all), byAge: AGES.map((a, i) => ({ age: a.label, ...show(byBand[i]) })), byKind: Object.fromEntries(Object.entries(byKind).map(([k, c]) => [k, show(c)])) },
  pagerHolds: AGES.map((a, i) => ({ age: a.label, n: loss[i].n, saidPercent: loss[i].n ? Math.round((1000 * loss[i].saidHold) / loss[i].n) / 10 : null, heldPercent: pct(loss[i].held, loss[i].n) })),
  tsunamiCentre: { pairs: pairs.length, medianLeadMinutes: median(pairs.map((p) => p.lead)), meanMissPtwc: mean(pairs.map((p) => p.pt)), meanMissFirstUsgs: mean(pairs.map((p) => p.us)), meanBiasPtwc: mean(pairs.map((p) => p.bias)) },
  joiningAgencies: { gdacsQuakes: m.gdacs.length, withUsgsRecord: findable, joined: joined.size, right, wrong, precisionPercent: pct(right, right + wrong), recallPercent: pct(right, findable), span: [m.from, m.to] },
};
writeFileSync("eval/revisions/results.json", JSON.stringify(results, null, 1) + "\n");

const storms = new Map<number, number[]>();
for (const s of JSON.parse(readFileSync("eval/revisions/tracks.json", "utf8"))) for (const e of s.errors) storms.set(e.hours, [...(storms.get(e.hours) ?? []), e.km]);
const trust: Trust = buildTrust(settled, [iso(settled[0].origin), iso(settled.at(-1)!.origin)], [...storms].filter(([, v]) => v.length >= 20).sort((a, b) => a[0] - b[0]).map(([hours, v]) => { v.sort((a, b) => a - b); return { hours, n: v.length, median: v[v.length >> 1], p90: v[Math.floor(v.length * 0.9)] }; }));
writeFileSync("public/data/trust.json", JSON.stringify(trust) + "\n");
console.log(JSON.stringify(results, null, 1));
for (const k of ["early", "body", "moment", "local"] as Kind[]) console.log(k, trust.magnitude[k].map((x) => `${size(x)}/${movedAtLeast(x, 1)}/${movedAtLeast(x, 3)}`).join("  "), "| shift", trust.shift[k].map((x) => x?.join("/")).join("  "));
console.log(trust.loss.map((b) => b.map((r) => r.join(",")).join(" | ")).join("\n"));
