import { getCache } from "@vercel/functions";
import { isPart, readPart } from "../../src/live/parts.js";

/** One layer of the globe, read once for everybody. Any other name or query gets nothing, so the shared cache can't be slipped past. */
export async function GET(request: Request) {
  const url = new URL(request.url), part = url.pathname.split("/").at(-1)!;
  // Vercel repeats the name from the path as a query of its own.
  url.searchParams.delete("part");
  if (!isPart(part) || url.searchParams.size) return new Response("Not found", { status: 404, headers: { "cache-control": "public, s-maxage=86400" } });
  const cache = getCache({ namespace: "live" });
  const made = await readPart(part, Date.now(), { get: (k) => cache.get(k), set: (k, v, ttl) => cache.set(k, v, { ttl }) });
  if (!made) return Response.json({ error: "The source did not answer." }, { status: 503, headers: { "cache-control": "public, max-age=0, s-maxage=60" } });
  return Response.json(made.reading, { headers: { "cache-control": `public, max-age=0, s-maxage=${made.seconds}, stale-while-revalidate=60` } });
}
