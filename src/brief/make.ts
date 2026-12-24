import { readCyclone, readQuake } from "../planet/engine/extras.js";
import { type Brief, type Fact, check, facts, plainLines } from "../planet/engine/brief.js";
import { readFeeds } from "../planet/engine/feeds.js";
import { reason } from "./ask.js";
import type { LonLat } from "../planet/engine/geo.js";
import type { History } from "../planet/engine/history.js";
import type { People } from "../planet/engine/people.js";
import type { Extras } from "../planet/engine/types.js";
import { type Incident, assess, drawZones } from "../planet/engine/world.js";

const HOUR = 36e5;
/** What is kept between visits. `calls` counts the model calls spoken for on one UTC day. */
export interface Kept { day: string; calls: number; print: string; asked: number; ok: boolean; good: Brief | null }
/** Durable and shared by every visitor. `write` succeeds only if nobody has written since `tag` was read. */
export interface Store { read(): Promise<{ kept: Kept | null; tag: string | null }>; write(kept: Kept, tag: string | null): Promise<string | null> }
export interface Reply { sentences: unknown; usage: { input: number; output: number }; ms: number }
export interface Ground { people: People | null; zones: Map<string, LonLat[][]>; get?: (url: string) => Promise<any> }
export interface World { incidents: Incident[]; histories: Record<string, History> }
export interface Writer {
  now: number;
  store: Store;
  /** The model that writes, then the one that gets a single try when it fails. */
  models: string[];
  /** Asks one model once. Throws when it is unavailable. */
  ask: (model: string, input: string) => Promise<Reply>;
  /** The least time between two attempts, and the most calls in one UTC day. */
  every?: number;
  daily?: number;
  log?: (note: Record<string, unknown>) => void;
}

async function print(s: string) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The feeds as the page reads them, joined and ranked, with the detail of the leading events. */
export async function readWorld(now: number, { people, zones, get }: Ground): Promise<World> {
  const feeds = await readFeeds(now, get), reports = drawZones(feeds.flatMap((f) => f.reports ?? []), zones), extras: Extras = {}, histories: Record<string, History> = {};
  // Only the leading events need their detail, and a missing detail only makes a fact shorter.
  const rough = assess(reports, extras, people).slice(0, 12).map((i) => i.reports[0]).filter((r) => r.source === "usgs" || r.hazard === "cyclone");
  await Promise.all(rough.map(async (r) => {
    try {
      if (r.source === "usgs") { const q = await readQuake(r.id, get); histories[r.key] = q.history; if (q.shake) extras[r.key] = { shake: q.shake }; }
      else extras[r.key] = { cyclone: await readCyclone(r, get) };
    } catch { /* The record still stands on its own fields. */ }
  }));
  return { incidents: assess(reports, extras, people), histories };
}
/** How facts are put to a model: one record a line. */
export const written = (known: Fact[]) => known.map((f) => JSON.stringify({ id: f.id, facts: f.text })).join("\n");

/** Reads the feeds, picks what is new, and returns a brief that is safe to publish whatever fails. */
export const makeBrief = async (t: Writer & Ground) => writeBrief(await readWorld(t.now, t), t);
export async function writeBrief({ incidents, histories }: World, { now, store, ask, models, every = HOUR, daily = 40, log = () => {} }: Writer): Promise<Brief> {
  const known = facts(incidents, histories, now), plain: Brief = { time: now, by: null, lines: plainLines(incidents, known) };
  if (!known.length) return plain;

  const input = written(known), mark = await print(input), day = new Date(now).toISOString().slice(0, 10);
  let kept: Kept | null = null, tag: string | null = null;
  // A call that can't be counted isn't made.
  try { ({ kept, tag } = await store.read()); } catch (e) { log({ store: reason(e) }); return plain; }
  // Unchanged records need no new sentences.
  if (kept?.good && kept.ok && kept.print === mark) return kept.good;
  let good = kept?.good ?? null;
  const calls = kept?.day === day ? kept.calls : 0, chain = models.slice(0, Math.min(2, Math.max(0, daily - calls)));
  if (chain.length && now - (kept?.asked ?? 0) >= every) {
    // Every call this attempt could make is counted before the first is made, so a crash or a race can only undercount what is left.
    const next: Kept = { day, calls: calls + chain.length, print: mark, asked: now, ok: false, good };
    const mine = await store.write(next, tag).catch((e) => { log({ store: reason(e) }); return null; });
    if (mine) {
      next.calls = calls;
      for (const model of chain) {
        next.calls++;
        try {
          const { sentences, usage, ms } = await ask(model, input), { lines, dropped } = check(sentences, known);
          log({ model, ms, ...usage, kept: lines.length, dropped: dropped.map((d) => d.why) });
          if (lines.length) { good = { time: now, by: model, lines }; next.ok = true; break; }
        } catch (e) { log({ model, failed: reason(e) }); }
      }
      await store.write({ ...next, good }, mine).catch((e) => log({ store: reason(e) }));
    }
  }
  // The last good brief stands in for six hours, under its own time. After that the fields speak for themselves.
  return good && now - good.time < 6 * HOUR ? good : plain;
}
