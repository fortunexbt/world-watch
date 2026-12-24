import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { getCache } from "@vercel/functions";
import { ask, ready } from "../src/brief/ask.js";
import { makeBrief } from "../src/brief/make.js";
import { blobStore } from "../src/brief/store.js";
import { unpackZones } from "../src/planet/data.js";
import type { Brief } from "../src/planet/engine/brief.js";
import { People } from "../src/planet/engine/people.js";

const file = (name: string) => new Uint8Array(gunzipSync(readFileSync(path.join(process.cwd(), "public/data", name))));
let ground: { people: People; zones: ReturnType<typeof unpackZones> } | undefined;

/** The hourly brief. Takes nothing from the request, and refuses queries so they cannot slip past the shared cache. */
export async function GET(request: Request) {
  if (new URL(request.url).search) return new Response("Not found", { status: 404, headers: { "cache-control": "public, s-maxage=86400" } });
  // This function runs in one region, so its cache is the same for every visitor whichever edge they reach.
  const cache = getCache({ namespace: "brief" }), now = Date.now();
  let made = (await cache.get("answer").catch(() => null)) as { at: number; brief: Brief } | null | undefined;
  if (!made) {
    ground ??= { people: new People(file("people.bin.gz")), zones: unpackZones(file("nws-zones.bin.gz")) };
    let busy = false;
    const brief = await makeBrief({
      now, ...ground, store: blobStore(`brief/${process.env.VERCEL_ENV ?? "development"}.json`),
      models: ready(process.env), ask: (model, input) => ask(process.env, model, input), log: (note) => console.log(JSON.stringify(note)), busy: () => { busy = true; },
    });
    // Whoever is writing the new brief will store it. Keeping this answer would hide it for an hour.
    if (busy) return Response.json(brief, { headers: { "cache-control": "public, max-age=0, s-maxage=10" } });
    made = { at: now, brief };
    // An empty brief means the feeds were down or quiet, which is worth asking about again sooner.
    await cache.set("answer", made, { ttl: brief.lines.length ? 3600 : 300 }).catch(() => {});
  }
  const left = Math.max(60, Math.round((made.at + (made.brief.lines.length ? 36e5 : 3e5) - now) / 1000));
  return Response.json(made.brief, { headers: { "cache-control": `public, max-age=0, s-maxage=${left}, stale-while-revalidate=3600` } });
}
