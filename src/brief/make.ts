import { readCyclone, readQuake } from "../planet/engine/extras.js";
import { type Brief, PROMPT, SCHEMA, check, facts, plainLines } from "../planet/engine/brief.js";
import { readFeeds } from "../planet/engine/feeds.js";
import type { LonLat } from "../planet/engine/geo.js";
import type { History } from "../planet/engine/history.js";
import type { People } from "../planet/engine/people.js";
import type { Extras } from "../planet/engine/types.js";
import { assess, drawZones } from "../planet/engine/world.js";

/** The first writes the brief. The second gets one try when the first fails. */
export const MODELS = ["openai/gpt-6-luna", "anthropic/claude-haiku-5.5"];
const HOUR = 36e5;
export interface Store { get(key: string): Promise<unknown>; set(key: string, value: unknown, seconds: number): Promise<void> }
export interface Reply { sentences: unknown; usage: { input: number; output: number; cost: number | null }; ms: number }
export interface Tools {
  now: number;
  people: People | null;
  zones: Map<string, LonLat[][]>;
  store: Store;
  /** Asks one model once. Throws when it is unavailable. */
  ask: (model: string, input: string) => Promise<Reply>;
  models?: string[];
  get?: (url: string) => Promise<any>;
  log?: (note: Record<string, unknown>) => void;
}
interface Kept { print: string; asked: number; ok: boolean; good: Brief | null }

async function print(s: string) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Reads the feeds, picks what is new, and returns a brief that is safe to publish whatever fails. */
export async function makeBrief({ now, people, zones, store, ask, models = MODELS, get, log = () => {} }: Tools): Promise<Brief> {
  const feeds = await readFeeds(now, get), reports = drawZones(feeds.flatMap((f) => f.reports ?? []), zones), extras: Extras = {}, histories: Record<string, History> = {};
  // Only the leading events need their detail, and a missing detail only makes a fact shorter.
  const rough = assess(reports, extras, people).slice(0, 12).map((i) => i.reports[0]).filter((r) => r.source === "usgs" || r.hazard === "cyclone");
  await Promise.all(rough.map(async (r) => {
    try {
      if (r.source === "usgs") { const q = await readQuake(r.id, get); histories[r.key] = q.history; if (q.shake) extras[r.key] = { shake: q.shake }; }
      else extras[r.key] = { cyclone: await readCyclone(r, get) };
    } catch { /* The record still stands on its own fields. */ }
  }));
  const incidents = assess(reports, extras, people), known = facts(incidents, histories, now), plain: Brief = { time: now, by: null, lines: plainLines(incidents, known) };
  if (!known.length) return plain;

  const input = known.map((f) => JSON.stringify({ id: f.id, facts: f.text })).join("\n"), mark = await print(input);
  const kept = (await store.get("brief").catch(() => null)) as Kept | null;
  // Unchanged records need no new sentences.
  if (kept?.good && kept.ok && kept.print === mark) return kept.good;
  let good = kept?.good ?? null, asked = kept?.asked ?? 0, ok = false;
  if (now - asked >= HOUR) {
    asked = now;
    for (const model of models.slice(0, 2)) {
      try {
        const { sentences, usage, ms } = await ask(model, input), { lines, dropped } = check(sentences, known);
        log({ model, ms, ...usage, kept: lines.length, dropped });
        if (lines.length) { good = { time: now, by: model, lines }; ok = true; break; }
      } catch (e) { log({ model, failed: String(e).slice(0, 200) }); }
    }
    await store.set("brief", { print: mark, asked, ok, good } satisfies Kept, 86400).catch(() => {});
  }
  // The last good brief stands in for six hours, under its own time. After that the fields speak for themselves.
  return good && now - good.time < 6 * HOUR ? good : plain;
}

/** One structured request to Vercel AI Gateway. */
export async function askGateway(token: string, model: string, input: string, call: typeof fetch = fetch, timeout = 12000): Promise<Reply> {
  const begin = performance.now();
  const r = await call("https://ai-gateway.vercel.sh/v1/chat/completions", {
    method: "POST", signal: AbortSignal.timeout(timeout), headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ model, max_tokens: 500, ...(model.startsWith("openai/") && { reasoning_effort: "none" }), messages: [{ role: "system", content: PROMPT }, { role: "user", content: input }], response_format: { type: "json_schema", json_schema: { name: "brief", strict: true, schema: SCHEMA } } }),
  });
  if (!r.ok) throw Error(`gateway answered ${r.status}: ${(await r.text()).slice(0, 160)}`);
  const body = await r.json() as any, cost = Number(body.usage?.cost ?? body.choices[0].message.provider_metadata?.gateway?.cost);
  return { sentences: JSON.parse(body.choices[0].message.content), usage: { input: body.usage?.prompt_tokens ?? 0, output: body.usage?.completion_tokens ?? 0, cost: Number.isFinite(cost) ? cost : null }, ms: Math.round(performance.now() - begin) };
}
