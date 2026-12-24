// Writes what the page and feed readers are given between visits: a fresh copy of the records, the year's earthquakes, and one
// Atom feed for each country, US state, Canadian province and for major events. Runs on Node alone, with nothing installed.
//   npm run feeds [folder]        reads the live feeds, and what was published last time, and writes work/feeds
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { type Year, politely, takeSnapshot, takeYear } from "../src/live/snapshot";
import { unpackZones } from "../src/planet/data";
import { type Entry, type Kept, MAJOR, PUBLISHED, SITE, atom, carry, entry, feedSays, feedTitle, isMajor, regionsOf } from "../src/planet/engine/atom";
import { People } from "../src/planet/engine/people";
import { exposureOf } from "../src/planet/engine/rank";
import { Towns, regionName } from "../src/planet/engine/towns";
import type { Trust } from "../src/planet/engine/trust";
import type { Snapshot } from "../src/planet/engine/world";

// Node gives each address a quarter of a second to answer, which is too short from far away.
setDefaultAutoSelectFamilyAttemptTimeout(5000);
interface State { began: number; feeds: Record<string, Kept[]> }
const root = path.resolve(import.meta.dirname, ".."), out = path.resolve(process.argv[2] ?? "work/feeds"), from = process.env.WORLD_WATCH_PUBLISHED ?? PUBLISHED;
const file = (name: string) => readFileSync(path.join(root, "public/data", name)), unpack = (name: string) => new Uint8Array(gunzipSync(file(name)));
let requests = 0;
const now = Date.now(), ask = politely(), get: typeof ask = (url) => { requests++; return ask(url); }, log = (line: string) => console.log(line);

/** What the last run published, or null if there never was one. Any other failure stops this run: starting over would tell every subscriber everything again. */
async function last<T>(name: string): Promise<T | null> {
  if (!/^https?:/.test(from)) try { return JSON.parse(readFileSync(path.join(from, name), "utf8")); } catch { return null; }
  const read = () => fetch(`${from}${name}?at=${now}`, { signal: AbortSignal.timeout(60000) });
  const r = await read().then((r) => (r.status >= 500 ? read() : r), read);
  if (r.status === 404) return null;
  if (!r.ok) throw Error(`the published ${name} answered ${r.status}`);
  return r.json();
}

const [was, state, year] = await Promise.all([last<Snapshot>("snapshot.json"), last<State>("state.json"), last<Year>("quakes.json")]);
log(was ? `last copy ${Math.round((now - was.taken) / 6e4)} min old` : "no earlier copy: this is the first");
const people = new People(unpack("people.bin.gz")), trust: Trust = JSON.parse(file("trust.json").toString()), towns = [...new Towns(gunzipSync(file("towns.txt.gz")).toString()).all()];
const [{ snapshot, incidents }, quakes] = await Promise.all([
  takeSnapshot({ now, people, zones: unpackZones(unpack("nws-zones.bin.gz")), get, was, log }),
  // The page adds the last seven days itself, so a year read once a day is never short.
  year && now - year.taken < 864e5 ? year : takeYear(now, get).catch((e) => { if (!year) throw e; log(`year of earthquakes kept from last time: ${e.message}`); return year; }),
]);

const codes = [...new Set([...towns.map((t) => t.code), "US", "CA"])].sort(), countries = codes.filter((c) => c.length === 2), mine = new Map<string, Entry[]>([MAJOR, ...codes].map((c) => [c, []])), all: Entry[] = [];
for (const i of incidents) {
  const whole = entry(i, snapshot.histories[i.reports[0].key], trust, now), warned = i.reports.filter((r) => r.source === "nws" || r.source === "eccc");
  all.push(whole);
  if (isMajor(i)) mine.get(MAJOR)!.push(whole);
  for (const code of regionsOf(i, towns, countries)) {
    // A storm over many states is told to each one through its own warnings.
    const own = code.includes("-") && warned.length === i.reports.length ? i.reports.filter((r) => r.affected?.includes(code)) : null;
    if (!own) mine.get(code)?.push(whole);
    else if (own.length) { const g = { ...i, reports: own }; mine.get(code)?.push(entry({ ...g, exposure: exposureOf(people, g) }, undefined, trust, now, code)); }
  }
}
const next: State = { began: state?.began ?? now, feeds: {} };
for (const [code, entries] of mine) next.feeds[code] = carry(state?.feeds[code] ?? null, entries, all, now);

mkdirSync(out, { recursive: true });
const write = (name: string, text: string) => writeFileSync(path.join(out, name), text);
write("snapshot.json", JSON.stringify(snapshot)); write("quakes.json", JSON.stringify(quakes)); write("state.json", JSON.stringify(next));
for (const [code, entries] of Object.entries(next.feeds)) write(`${code.toLowerCase()}.xml`, atom(code, entries, next.began));
const link = (c: string) => `<li><a href="${c.toLowerCase()}.xml">${feedTitle(c).slice(13)}</a></li>`, list = (cs: string[]) => `<ul>${cs.sort((a, b) => regionName(a).localeCompare(regionName(b), "en")).map(link).join("")}</ul>`;
write("index.html", `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>World Watch feeds</title>
<style>:root{color-scheme:dark;background:#03050d;color:#dfe6ff;font:15px/1.5 system-ui,sans-serif}body{max-width:920px;margin:0 auto;padding:24px 20px 60px}h1{font-size:25px;letter-spacing:-.02em}h2{font-size:17px;margin:32px 0 4px}a{color:#fbeb9a;text-underline-offset:3px}ul{list-style:none;padding:0;margin:0;columns:210px}li a{display:block;padding:7px 0}p{max-width:62ch}</style>
<h1>World Watch feeds</h1><p>Paste the address of one of these into a feed reader and it tells you when something new is reported there. No account, and nothing about you is kept. Everything else is on <a href="${SITE}">the globe</a>.</p>
<h2>Everywhere</h2><ul><li><a href="major.xml">Major events</a></li></ul><p>${feedSays(MAJOR)}</p>
<h2>Countries</h2>${list(countries)}<h2>US states</h2>${list(codes.filter((c) => c.startsWith("US-")))}<h2>Canadian provinces and territories</h2>${list(codes.filter((c) => c.startsWith("CA-")))}</html>
`);
log(`${mine.size} feeds, ${Object.values(next.feeds).filter((f) => f.length).length} with something in them, ${Object.values(next.feeds).flat().length} entries, ${quakes.quakes.length} earthquakes in the year, ${requests} requests to the agencies in ${Math.round((Date.now() - now) / 1000)} s`);
