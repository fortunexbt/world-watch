import { FELT, shaken, covers } from "./place.js";
import { reach } from "./shaking.js";
import { type Town, fold, regionName } from "./towns.js";
import type { History } from "./history.js";
import type { Trust } from "./trust.js";
import { type Hazard, ISSUER } from "./types.js";
import { REGION, disagreements, headline, issuers, likely, listing, reachLine, reading } from "./wire.js";
import type { Incident } from "./world.js";

export const SITE = "https://fortunexbt-world-watch.vercel.app/";
/** Where the scheduled job publishes the feeds, the hourly copy of the records and the year's earthquakes. */
export const PUBLISHED = "https://fortunexbt.github.io/world-watch/";
export const MAJOR = "major";
export const feedUrl = (code: string) => `${PUBLISHED}${code.toLowerCase()}.xml`;

/** One event as a feed tells it. `keys` are the records behind it, by which it is recognised next time, and `kinds` the warnings in it. */
export interface Entry { id: string; hazard: Hazard; title: string; page: string; lines: string[]; records: { name: string; url: string }[]; keys: string[]; kinds: string[]; began: number; magnitude: number | null; step: number; level: string }
/** An entry with what the feed remembers of it: when it first told it, when it last changed in a way worth hearing, what changed, and when its issuers stopped listing it. */
export interface Kept extends Entry { first: number; changed: number; note?: string; gone?: number }

const DAY = 864e5;
const when = (t: number) => `${new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })} at ${new Date(t).toISOString().slice(11, 16)} UTC`;

/** US territories have a country code of their own, which is where their towns are listed. */
const TERRITORY = /^US-(PR|GU|VI|AS|MP)$/;
let byName: Map<string, string> | undefined;
/** The state, province or country at the end of a USGS place, such as "10 km S of Town, Nevada". */
export function placeCode(place: string, countries: string[]) {
  byName ??= new Map([...countries.map((c) => [fold(regionName(c)), c]), ...Object.entries(REGION).flatMap(([c, n]) => [[fold(n), c], ...(c.startsWith("US") ? [[c.slice(3).toLowerCase(), c]] : [])]), ["turkey", "TR"], ["burma", "MM"], ["georgia", ""]] as [string, string][]);
  return (place.includes(", ") && byName.get(fold(place.split(", ").at(-1)!))) || null;
}

/** The countries, states and provinces an event belongs to: named by its issuers, or with a town in its shaking or its winds. */
export function regionsOf(i: Incident, towns: Town[], countries: string[]): Set<string> {
  const out = new Set<string>(), [r] = i.reports, wind = i.extra.cyclone?.winds.find((w) => w.kmh === 60)?.rings;
  for (const x of i.reports) for (const c of x.affected ?? []) out.add(TERRITORY.test(c) ? c.slice(3) : c);
  if (i.hazard === "earthquake" && r.at && r.magnitude !== undefined) {
    const named = r.source === "usgs" && placeCode(r.place, countries), q = { magnitude: r.magnitude, depth: r.depth ?? 10, at: r.at };
    if (named) out.add(named);
    // The USGS map can put intensity IV further out than the estimate does.
    const span = Math.max(300, reach(q.magnitude, q.depth, FELT) * 2) / 111;
    for (const t of towns) if (!out.has(t.code) && Math.abs(t.at[1] - q.at[1]) < span && shaken(q, t.at, i.extra.shake).mmi >= FELT) out.add(t.code);
  }
  if (wind) for (const t of towns) if (!out.has(t.code) && covers(wind, t.at)) out.add(t.code);
  for (const c of [...out]) if (c.includes("-")) out.add(c.slice(0, 2));
  return out;
}

/** Orange or red from an agency's own alert, or magnitude 7. Nothing here is my own ranking. */
export const isMajor = (i: Incident) => i.score.step >= 2 || (i.reports[0].magnitude ?? 0) >= 7;

export function entry(i: Incident, history: History | undefined, trust: Trust, now: number, region?: string): Entry {
  const [r] = i.reports, quake = i.hazard === "earthquake", warned = i.reports.filter((x) => x.source === "nws" || x.source === "eccc"), who = issuers(i).map((s) => ISSUER[s].short);
  const top = i.reports.reduce((a, b) => ((b.step ?? -1) > (a.step ?? -1) ? b : a)), step = top.step ?? 0, level = top.level ? `${top.level.replace("PAGER ", "").toLowerCase()} by ${top.source === "usgs" ? "USGS PAGER" : ISSUER[top.source].short}` : "";
  const lines = [reachLine(i)];
  if (quake) {
    const band = history && likely(trust, reading(history, (now - r.start) / 6e4));
    if (band) lines.push(band[0].toFixed(1) === band[1].toFixed(1) ? `Nine in ten numbers of this kind and age stayed at ${band[0].toFixed(1)}.` : `Nine in ten numbers of this kind and age ended between ${band[0].toFixed(1)} and ${band[1].toFixed(1)}.`);
    lines.push(...disagreements(i, history).slice(0, 2), `It struck on ${when(r.start)}${r.depth === undefined ? "" : `, ${Math.round(r.depth)} km deep`}.`);
  } else {
    const ends = warned.map((x) => x.end).filter((t) => t !== null);
    if (warned.length) lines.push(`${warned.length > 1 ? `${warned.length} warnings, the earliest` : "One warning,"} from ${when(Math.min(...warned.map((x) => x.start)))}${ends.length === warned.length ? `${warned.length > 1 ? ", the last" : ""} until ${when(Math.max(...ends))}` : ""}.`);
    if (r.source === "gdacs") lines.push(`GDACS has listed it since ${when(r.start)}.`);
  }
  if (level) lines.push(`Alert level ${level}.`);
  lines.push(`From ${listing(who)}, as of ${when(now)}.`);
  const area = i.hazard === "wildfire" && r.areaKm2 ? `, ${Math.round(r.areaKm2)} km²` : "";
  return {
    id: region ? `${region.toLowerCase()}/${i.id}` : i.id, hazard: i.hazard, title: headline(i) + area, page: `${SITE}#${i.id}`, lines,
    records: i.reports.slice(0, 5).map((x) => ({ name: x.source === "nws" || x.source === "eccc" ? `${ISSUER[x.source].short}, ${x.title.toLowerCase()}, ${x.place.split(";")[0]}` : `${ISSUER[x.source].short} record`, url: x.url })),
    keys: i.reports.map((x) => x.key), kinds: [...new Set(warned.map((x) => x.title.toLowerCase()))].sort(), began: Math.min(...i.reports.map((x) => x.start)), magnitude: quake ? r.magnitude! : null, step, level,
  };
}

const KEEP = 7 * DAY, MOST = 60;
/**
 * What the feed says now, given what it said before. An event keeps its identity while it shares a record with an earlier entry,
 * so a storm whose warnings come and go is told once. `all` holds every event now listed: one that stopped qualifying here has
 * not ended. An entry counts as changed only for a corrected magnitude, a new alert level, a kind of warning it did not have
 * before or an earthquake that was withdrawn.
 */
export function carry(before: Kept[] | null, mine: Entry[], all: Entry[], now: number): Kept[] {
  const out: Kept[] = [], taken = new Set<Kept>();
  const still = (before ?? []).flatMap((k) => (mine.some((e) => e.keys.some((x) => k.keys.includes(x))) ? [] : all.find((e) => e.keys.some((x) => k.keys.includes(x))) ?? []));
  for (const e of [...mine, ...new Set(still)]) {
    const k = before?.find((x) => !taken.has(x) && x.hazard === e.hazard && x.keys.some((y) => e.keys.includes(y)));
    if (!k) {
      // A feed's first issue dates each event by when it began. After that, an event is new when the feed first hears of it.
      const first = before ? now : Math.min(now, e.began), id = out.some((x) => x.id === e.id) || before?.some((x) => x.id === e.id) ? `${e.id}/${Math.round(now / 6e4)}` : e.id;
      out.push({ ...e, id, first, changed: first });
      continue;
    }
    taken.add(k);
    const moved = e.magnitude !== null && k.magnitude !== null && e.magnitude.toFixed(1) !== k.magnitude.toFixed(1) ? `Magnitude corrected from ${k.magnitude.toFixed(1)} to ${e.magnitude.toFixed(1)}.` : "";
    const alert = e.step !== k.step ? `Alert level ${e.step > k.step ? "raised" : "lowered"}${k.level ? `, was ${k.level}` : ""}.` : "", joined = e.kinds.filter((x) => !k.kinds.includes(x)), kinds = joined.length ? `${listing(joined).replace(/^./, (c) => c.toUpperCase())} added.` : "", fresh = moved || alert || kinds;
    out.push({ ...e, id: k.id, kinds: [...new Set([...k.kinds, ...e.kinds])], first: k.first, changed: fresh ? now : k.changed, ...(fresh ? { note: [moved, alert, kinds].filter(Boolean).join(" ") } : k.note ? { note: k.note } : {}) });
  }
  for (const k of before ?? []) {
    if (taken.has(k)) continue;
    const quake = k.hazard === "earthquake", withdrawn = quake && !k.gone && now - k.began < KEEP - DAY / 2, gone = k.gone ?? now;
    if (now - gone > KEEP) continue;
    // An earthquake a week old leaves the lists by itself, which is not news.
    const note = k.gone ? k.note : withdrawn ? `No longer in the lists on ${when(now)}, so it was withdrawn, or corrected to below magnitude 4.5.` : quake ? k.note : `No longer listed on ${when(now)}, so it has ended or was withdrawn.`;
    out.push({ ...k, gone, changed: withdrawn ? now : k.changed, ...(note ? { note } : {}) });
  }
  return out.sort((a, b) => b.changed - a.changed || (a.id < b.id ? -1 : 1)).slice(0, MOST);
}

const xml = (s: string) => s.replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const iso = (t: number) => new Date(t).toISOString().replace(/\.\d+/, "");
const tag = (id: string) => `tag:fortunexbt.github.io,2026:world-watch/${encodeURI(id)}`;
export const CREDIT = "USGS and NWS records are in the US public domain. GDACS, European Commission: CC BY 4.0. Data Source: Environment and Climate Change Canada. People counts: Kontur, CC BY 4.0.";

export function feedSays(code: string) {
  if (code === MAJOR) return "Events with an orange or red alert from GDACS or USGS PAGER, and earthquakes of magnitude 7 or more. Read from the agencies every half hour. Not a warning service.";
  const weather = /^US/.test(code) || TERRITORY.test(`US-${code}`) ? " and National Weather Service warnings" : /^CA/.test(code) ? " and Environment and Climate Change Canada warnings" : "";
  return `Earthquakes of magnitude 4.5 or more, cyclones, floods, eruptions, droughts, large wildfires${weather}. ${weather ? "" : "Local weather warnings are not covered. "}Read from the agencies every half hour. Not a warning service.`;
}
export const feedTitle = (code: string) => `World Watch: ${code === MAJOR ? "major events" : regionName(code)}`;

/** One Atom feed, RFC 4287. */
export function atom(code: string, entries: Kept[], began: number): string {
  const body = (e: Kept) => [...(e.note ? [e.note] : []), ...e.lines].map((l) => `<p>${xml(l)}</p>`).join("") + `<p>${e.records.map((r) => `<a href="${xml(r.url)}">${xml(r.name)}</a>`).join("<br>")}</p>`;
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">
<id>${tag(code.toLowerCase())}</id>
<title>${xml(feedTitle(code))}</title>
<subtitle>${xml(feedSays(code))}</subtitle>
<updated>${iso(Math.max(began, ...entries.map((e) => e.changed)))}</updated>
<link rel="self" type="application/atom+xml" href="${feedUrl(code)}"/>
<link rel="alternate" type="text/html" href="${SITE}"/>
<author><name>World Watch</name><uri>${SITE}</uri></author>
<rights>${xml(CREDIT)}</rights>
${entries.map((e) => `<entry>
<id>${xml(tag(e.id))}</id>
<title>${xml(e.title)}</title>
<published>${iso(e.first)}</published>
<updated>${iso(e.changed)}</updated>
<link rel="alternate" type="text/html" href="${xml(e.page)}"/>
<content type="html">${xml(body(e))}</content>
</entry>
`).join("")}</feed>
`;
}
