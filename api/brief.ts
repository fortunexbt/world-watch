import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { getCache } from "@vercel/functions";
import { getVercelOidcToken } from "@vercel/functions/oidc";
import { askGateway, makeBrief } from "../src/brief/make.js";
import { unpackZones } from "../src/planet/data.js";
import { People } from "../src/planet/engine/people.js";

const file = (name: string) => new Uint8Array(gunzipSync(readFileSync(path.join(process.cwd(), "public/data", name))));
let ground: { people: People; zones: ReturnType<typeof unpackZones> } | undefined;

/** The hourly brief. Takes nothing from the request, and refuses queries so they cannot slip past the shared cache. */
export function GET(request: Request) {
  if (new URL(request.url).search) return new Response("Not found", { status: 404, headers: { "cache-control": "public, s-maxage=86400" } });
  return answer();
}
async function answer() {
  ground ??= { people: new People(file("people.bin.gz")), zones: unpackZones(file("nws-zones.bin.gz")) };
  const cache = getCache({ namespace: "brief" });
  const brief = await makeBrief({
    now: Date.now(), ...ground,
    store: { get: (key) => cache.get(key), set: (key, value, ttl) => cache.set(key, value, { ttl }) },
    ask: async (model, input) => askGateway(await getVercelOidcToken(), model, input),
    log: (note) => console.log(JSON.stringify(note)),
  });
  // An empty brief means the feeds were down or quiet, which is worth asking about again sooner.
  return Response.json(brief, { headers: { "cache-control": `public, max-age=0, s-maxage=${brief.lines.length ? 3600 : 300}, stale-while-revalidate=21600` } });
}
