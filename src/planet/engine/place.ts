import { type LonLat, direction, inside, km, unwrap } from "./geo.js";
import { intensity } from "./shaking.js";
import type { Trust } from "./trust.js";
import { ISSUER, type Report, type ShakeShape, type Source } from "./types.js";
import { since } from "./wire.js";
import type { Incident } from "./world.js";

/** Something that reached a point, or will. `at` is when it was felt, or when the issuer says it begins or passes. `what` and `says` read as one sentence. */
export interface Hit { event: string; at: number; now: boolean; brief: string; what: string; says: string; by: Source; url: string }
export interface Answer {
  /** In force here now, forecast to come, or shaken within the last day. */
  now: Hit[];
  /** The last thing before that. */
  last: Hit | null;
  /** Earthquakes that reached it in the past year, or null where the year isn't at hand. */
  year: number | null;
  /** The closest earthquake of the week, given only when nothing at all has reached the place. */
  nearest: Hit | null;
}
/** An earthquake of the past year as the published list holds it: minutes since 1970, tenths of magnitude, km deep, hundredths of a degree east and north, USGS id. */
export type Past = [minute: number, tenths: number, depth: number, lon: number, lat: number, id: string];

const DAY = 864e5, WEEK = 7 * DAY;
/** The weakest shaking that counts as reaching a place: intensity IV, felt indoors by many. */
export const FELT = 4;
/** The scale's own words for shaking, from intensity IV up. */
const SHAKEN = ["Light", "Moderate", "Strong", "Very strong", "Severe", "Violent", "Extreme"];
const NUMERAL = ["IV", "V", "VI", "VII", "VIII", "IX", "X"];
/** GDACS gives these a centre point only. The same distances count people on the event's own sheet. */
const NEAR: Partial<Record<Report["hazard"], number>> = { flood: 50, volcano: 30, wildfire: 10 };
const NOUN: Partial<Record<Report["hazard"], string>> = { flood: "Flood", volcano: "Eruption", wildfire: "Wildfire" };

export const covers = (rings: LonLat[][], [lon, lat]: LonLat) => rings.some((r) => {
  let above = false, below = false;
  for (const p of r) { if (p[1] >= lat) above = true; if (p[1] <= lat) below = true; if (above && below) break; }
  return above && below && inside(lon, lat, unwrap(r));
});
const stamp = (t: number) => `${new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}, ${new Date(t).toISOString().slice(11, 16)} UTC`;
const far = (d: number) => `${d < 10 ? Math.max(1, Math.round(d)) : d < 100 ? Math.round(d) : Math.round(d / 10) * 10} km`;
const away = (from: LonLat, to: LonLat) => { const d = km(from, to); return d < 3 ? "right here" : `${far(d)} ${direction(from, to)}`; };

/**
 * Shaking at a point as a whole intensity, rounded down, and whether it is read off the USGS shaking map or is my estimate from
 * magnitude, depth and distance. The map is a set of contours, so it says "at least this" inside a closed one and "less than IV"
 * outside them all. A contour cut by the edge of the map says neither.
 */
export function shaken(q: { magnitude: number; depth: number; at: LonLat }, p: LonLat, shake?: ShakeShape): { mmi: number; mapped: boolean } {
  const guess = Math.floor(intensity(q.magnitude, Math.hypot(km(q.at, p), Math.max(q.depth, 1))));
  if (!shake) return { mmi: guess, mapped: false };
  const closed = (l: LonLat[]) => l[0][0] === l.at(-1)![0] && l[0][1] === l.at(-1)![1];
  const inner = Math.max(0, ...shake.contours.filter((c) => covers(c.lines.filter(closed), p)).map((c) => c.mmi));
  if (inner) return { mmi: inner, mapped: true };
  return shake.contours.every((c) => c.lines.every(closed)) ? { mmi: Math.min(guess, FELT - 1), mapped: true } : { mmi: guess, mapped: false };
}
const felt = (mmi: number, mapped: boolean) => { const k = Math.min(mmi, 10) - FELT; return `${SHAKEN[k]} shaking here, ${mapped ? `intensity ${NUMERAL[k]} on the USGS map` : `about intensity ${NUMERAL[k]} by my estimate`}.`; };

function quakeHit(event: string, r: Pick<Report, "start" | "url" | "source"> & { magnitude: number; depth: number; at: LonLat }, p: LonLat, now: number, shake?: ShakeShape): Hit | null {
  const { mmi, mapped } = shaken(r, p, shake);
  if (mmi < FELT) return null;
  const ago = since(now - r.start);
  return { event, at: r.start, now: now - r.start < DAY, brief: `shaken ${ago} ago`, what: `Magnitude ${r.magnitude.toFixed(1)}`, says: `, ${away(p, r.at)}, ${ago} ago. ${felt(mmi, mapped)}`, by: r.source, url: r.url };
}

function warningHit(event: string, r: Report, now: number): Hit | null {
  if (r.end !== null && r.end <= now) return null;
  const from = r.start > now ? ` from ${stamp(r.start)}, in ${since(r.start - now)}` : "", to = r.end ? `${from && ","} until ${stamp(r.end)}${from ? "" : `, for another ${since(r.end - now)}`}` : "";
  const rated = r.level ? `Rated ${r.level.toLowerCase()} by ${ISSUER[r.source].short}, issued` : "Issued";
  const what = r.title[0] + r.title.slice(1).toLowerCase();
  return { event, at: r.start, now: true, brief: what.toLowerCase(), what, says: `${from}${to}. ${rated} ${since(now - r.updated)} ago.`, by: r.source, url: r.url };
}

function cycloneHit(i: Incident, p: LonLat, now: number, trust: Trust | null): Hit | null {
  const c = i.extra.cyclone, r = i.reports[0], ring = c && [...c.winds].reverse().find((w) => covers(w.rings, p));
  if (!c?.track.length || !ring) return null;
  const closest = c.track.reduce((a, b) => (km(b.at, p) < km(a.at, p) ? b : a)), fix = [...c.track].reverse().find((t) => !t.forecast) ?? c.track[0], ahead = closest.time > now;
  const name = `Cyclone ${(r.name ?? "").replace(/-\d+$/, "").toLowerCase().replace(/^./, (x) => x.toUpperCase())}`.trim();
  const past = trust?.storms.filter((s) => s.n >= 50).find((s) => s.hours >= (closest.time - fix.time) / 36e5);
  const passes = ahead ? `forecast to pass nearest on ${stamp(closest.time)}, in ${since(closest.time - now)}, about ${far(km(closest.at, p))} away` : `passed nearest ${since(now - closest.time)} ago, about ${far(km(closest.at, p))} away`;
  return {
    event: i.id, at: closest.time, now: ahead || now - closest.time < DAY, brief: ahead ? `${name} forecast near` : `${name} passed ${since(now - closest.time)} ago`,
    what: name, says: `, ${away(p, fix.at)} at its last fix, ${passes}.${ahead && past ? ` Nine in ten forecasts that far ahead were within ${past.p90} km.` : ""} Inside the area GDACS draws for winds of ${ring.kmh} km/h or more along the whole track.`,
    by: r.source, url: r.url,
  };
}

function pointHit(i: Incident, r: Report, p: LonLat, now: number): Hit | null {
  const limit = NEAR[r.hazard], d = r.at ? km(r.at, p) : Infinity;
  if (!limit || d > limit || r.source !== "gdacs") return null;
  const over = !r.current && r.end !== null && r.end <= now, noun = NOUN[r.hazard]!;
  return { event: i.id, at: over ? r.end! : r.start, now: !over, brief: over ? `${noun.toLowerCase()} until ${since(now - r.end!)} ago` : `${noun.toLowerCase()} nearby`, what: noun, says: ` centred ${away(p, r.at!)}, ${over ? `listed until ${since(now - r.end!)} ago` : `listed for ${since(now - r.start)}`}. GDACS gives a point and no outline, so how much of it is here is unknown.`, by: r.source, url: r.url };
}

/** What is reaching a point and what last did, from the records on the page and, where it is at hand, the year's earthquakes. */
export function answer(p: LonLat, incidents: Incident[], past: Past[] | null, now: number, trust: Trust | null = null): Answer {
  const hits: Hit[] = [];
  let nearest: Hit | null = null, least = Infinity, shocks = 0;
  for (const i of incidents) {
    if (i.hazard === "earthquake") {
      for (const r of [i.reports[0], ...i.followers]) {
        if (!r.at || r.magnitude === undefined || r.start > now) continue;
        const q = { ...r, magnitude: r.magnitude, depth: r.depth ?? 10, at: r.at }, hit = quakeHit(i.id, q, p, now, r === i.reports[0] ? i.extra.shake : undefined), d = km(r.at, p);
        if (hit) { hits.push(hit); shocks++; }
        if (d < least) { least = d; const ago = since(now - r.start); nearest = { event: i.id, at: r.start, now: false, brief: "", what: `Magnitude ${r.magnitude.toFixed(1)}`, says: `, ${away(p, r.at)}, ${ago} ago`, by: r.source, url: r.url }; }
      }
      continue;
    }
    if (i.hazard === "cyclone") { const h = cycloneHit(i, p, now, trust); if (h) hits.push(h); }
    for (const r of i.reports) {
      const h = r.source === "gdacs" ? pointHit(i, r, p, now) : r.rings && covers(r.rings, p) ? warningHit(i.id, r, now) : null;
      // One issuer can have the same warning out twice over one place. The list starts with the highest rated.
      if (h && !hits.some((x) => x.by === h.by && x.brief === h.brief && x.now === h.now)) hits.push(h);
    }
  }
  if (past) for (const [minute, tenths, depth, lon, lat, id] of past) {
    const start = minute * 6e4;
    // The page's own records cover the last seven days, corrected and joined.
    if (start > now - WEEK || start < now - 365 * DAY) continue;
    const hit = quakeHit(`usgs:${id}`, { start, magnitude: tenths / 10, depth, at: [lon / 100, lat / 100], source: "usgs", url: `https://earthquake.usgs.gov/earthquakes/eventpage/${encodeURIComponent(id)}` }, p, now);
    if (hit) { hits.push(hit); shocks++; }
  }
  const current = hits.filter((h) => h.now).sort((a, b) => a.at - b.at), over = hits.filter((h) => !h.now).sort((a, b) => b.at - a.at);
  return { now: current, last: over[0] ?? null, year: past ? shocks : null, nearest: hits.length ? null : nearest };
}
/** The answer in the two or three words the resting page has room for. */
export const inBrief = (a: Answer) => (a.now.length ? `${a.now[0].brief}${a.now.length > 1 ? ` and ${a.now.length - 1} more` : ""}` : "nothing now");
