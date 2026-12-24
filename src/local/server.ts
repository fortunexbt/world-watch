import { createReadStream, statSync } from "node:fs";
import { type IncomingMessage, type ServerResponse, createServer } from "node:http";
import path from "node:path";
import { reason } from "../brief/ask.js";
import { type Ground, type Kept, type Reply, type Store, type World, readWorld, writeBrief, written } from "../brief/make.js";
import { type Shelf, isPart, readPart } from "../live/parts.js";
import { ASKS, type Brief, type Dropped, type Fact, type Line, PROMPT, check, facts, pastFact, picked, picks, plainLines } from "../planet/engine/brief.js";
import { type Model, shown } from "./model.js";

const MINUTE = 6e4, TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".gz": "application/gzip", ".txt": "text/plain; charset=utf-8" };
export interface Answer { by: string | null; lines: Line[]; dropped: Dropped[]; note?: string }
export interface Local extends Ground {
  dist: string;
  headers: Record<string, string>;
  find: () => Promise<Model | null>;
  ask: (m: Model, task: string, input: string, schema?: object) => Promise<Reply>;
  every?: number;
}

/** The page, a brief that follows the feeds, and answers about the events on it. Listens only where the caller binds it. */
export function localServer({ dist, headers, find, ask, every = 5 * MINUTE, ...ground }: Local) {
  let world: World | null = null, readAt = 0, model: Model | null = null, brief: Brief | null = null, dropped: Dropped[] = [], working: Promise<void> | null = null, kept: Kept | null = null, tag = 0;
  const store: Store = { read: async () => ({ kept, tag: String(tag) }), write: async (k) => { kept = k; return String(++tag); } };
  // A local model does one thing at a time.
  let line: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(f: () => Promise<T>): Promise<T> => { const next = line.then(f, f); line = next.catch(() => {}); return next; };

  const held = new Map<string, unknown>(), shelf: Shelf = { get: async (k) => held.get(k), set: async (k, v) => held.set(k, v) };

  const refresh = () => (working ??= (async () => {
    const now = Date.now();
    world = await readWorld(now, ground);
    readAt = now;
    model = await find();
    brief ??= { time: now, by: null, lines: plainLines(world.incidents, facts(world.incidents, world.histories, now)) };
    const mine = model;
    let lost: Dropped[] | null = null;
    const made = await writeBrief(world, {
      now, store, every, daily: Infinity, monthly: Infinity, models: mine ? [shown(mine.name)] : [],
      ask: (_, input) => inTurn(async () => { const r = await ask(mine!, PROMPT, input); lost = check(r.sentences, facts(world!.incidents, world!.histories, now)).dropped; return r; }),
    });
    if (lost) dropped = lost;
    brief = made;
  })().catch((e) => console.error(`Could not read the feeds: ${reason(e)}`)).finally(() => { working = null; }));

  async function answer(q: any): Promise<Answer> {
    if (!world) await refresh();
    if (!world) return { by: null, lines: [], dropped: [], note: "The feeds did not answer." };
    const { incidents, histories } = world, now = Date.now(), ids: string[] = Array.isArray(q.ids) ? q.ids.filter((x: unknown) => typeof x === "string").slice(0, 12) : [];
    let task: string, known: Fact[], asked = "";
    if (q.kind === "event") { const i = incidents.find((x) => x.id === ids[0]); task = ASKS.event; known = i ? [...facts(incidents, histories, now, { ids: [i.id] }), ...pastFact(i, histories)] : []; }
    else if (q.kind === "since" && Number.isFinite(q.since)) { task = ASKS.since; known = facts(incidents, histories, now, { since: q.since }); if (!known.length) return { by: null, lines: [], dropped: [], note: "Nothing new has been reported since then." }; }
    else if (q.kind === "question" && typeof q.question === "string" && q.question.trim()) { task = ASKS.question; known = facts(incidents, histories, now, { ids }); asked = `\n\nThe reader's question: ${JSON.stringify(q.question.trim().slice(0, 300))}`; }
    else throw Error("unknown request");
    if (!known.length) return { by: null, lines: [], dropped: [], note: "There is no record of that here." };
    model ??= await find();
    const mine = model, plain = asked ? [] : plainLines(incidents, known);
    if (!mine) return { by: null, lines: plain, dropped: [], note: asked ? "Questions need a model, and none is running on this computer." : "No model is running, so this is from the agencies' own fields." };
    try {
      if (asked) {
        const { sentences } = await inTurn(() => ask(mine, task, written(known) + asked, picks(known))), lines = picked(sentences, known);
        return { by: null, lines, dropped: [], note: lines.length ? `${shown(mine.name)} picked these from the events listed, and it can pick wrong. The words are the agencies' own fields.` : "The records on screen don't answer that." };
      }
      const { sentences } = await inTurn(() => ask(mine, task, written(known))), r = check(sentences, known, false);
      if (r.lines.length) return { by: shown(mine.name), ...r };
      return { by: null, lines: plain, dropped: r.dropped, note: r.dropped.length ? "Nothing the model wrote passed the check." : "The model wrote nothing." };
    } catch (e) {
      model = null;
      return { by: null, lines: plain, dropped: [], note: `The model failed: ${reason(e)}.` };
    }
  }

  const send = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { ...headers, "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
  async function handle(req: IncomingMessage, res: ServerResponse) {
    // Another site's page can reach this port through a name that points here, so the name must be ours.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? "")) return send(res, 403, {});
    const { pathname } = new URL(req.url ?? "/", "http://127.0.0.1");
    if (pathname === "/api/brief" && req.method === "GET") {
      if (!world) { void refresh(); for (let k = 0; !brief && working && k < 600; k++) await new Promise((r) => setTimeout(r, 100)); }
      else if (Date.now() - readAt > every) void refresh();
      return send(res, 200, { ...(brief ?? { time: Date.now(), by: null, lines: [] }), local: { model: model && shown(model.name), dropped } });
    }
    const part = /^\/api\/live\/([a-z]+)$/.exec(pathname)?.[1];
    if (part && isPart(part) && req.method === "GET") { const made = await readPart(part, Date.now(), shelf); return send(res, made ? 200 : 503, made?.reading ?? {}); }
    if (pathname === "/api/ask" && req.method === "POST") {
      // A page elsewhere can't send this type without asking first, and is never told yes.
      if (req.headers["content-type"] !== "application/json" || (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)) return send(res, 403, {});
      let text = "";
      for await (const c of req) if ((text += c).length > 8000) return send(res, 413, {});
      try { return send(res, 200, await answer(JSON.parse(text))); } catch { return send(res, 400, {}); }
    }
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, {});
    const file = path.join(dist, path.normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, ""), pathname.endsWith("/") ? "index.html" : "");
    if (!file.startsWith(dist + path.sep) || !statSync(file, { throwIfNoEntry: false })?.isFile()) return send(res, 404, {});
    res.writeHead(200, { ...headers, "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    if (req.method === "HEAD") res.end(); else createReadStream(file).pipe(res);
  }
  return createServer((req, res) => void handle(req, res).catch(() => { if (!res.headersSent) send(res, 400, {}); else res.end(); }));
}
