import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { takeSnapshot, takeYear } from "../src/live/snapshot";
import { type Entry, atom, carry, entry, feedSays, isMajor, placeCode, regionsOf } from "../src/planet/engine/atom";
import type { LonLat } from "../src/planet/engine/geo";
import { People } from "../src/planet/engine/people";
import { Towns } from "../src/planet/engine/towns";
import type { Trust } from "../src/planet/engine/trust";
import type { Report } from "../src/planet/engine/types";
import { assess } from "../src/planet/engine/world";

const load = (name: string) => JSON.parse(readFileSync(`tests/fixtures/${name}.json`, "utf8")), bin = (name: string) => new Uint8Array(gunzipSync(readFileSync(`public/data/${name}`)));
const HOUR = 36e5, DAY = 24 * HOUR, NOW = Date.parse("2026-12-24T12:00:00Z"), trust = JSON.parse(readFileSync("public/data/trust.json", "utf8")) as Trust;
const towns = [...new Towns(new TextDecoder().decode(bin("towns.txt.gz"))).all()], countries = [...new Set(towns.map((t) => t.code.slice(0, 2)))];
const quake = (over: Partial<Report> = {}): Report => ({ key: "usgs:a", source: "usgs", id: "a", hazard: "earthquake", title: "M", url: "https://example.org/a?x=1&y=2", start: NOW - 3 * HOUR, end: NOW - 3 * HOUR, updated: NOW, current: false, at: [27.14, 38.41], place: "10 km S of Town, Turkey", level: "PAGER green", step: 0, magnitude: 6, depth: 10, ...over });
const warning = (id: string, states: string[], west: number, over: Partial<Report> = {}): Report => ({ key: `nws:${id}`, source: "nws", id, hazard: "winter", title: "Winter Storm Warning", url: `https://example.org/${id}`, start: NOW - HOUR, end: NOW + 9 * HOUR, updated: NOW, current: true, at: [west, 45], rings: [[[west, 45], [west + 1, 45], [west + 1, 46], [west, 46], [west, 45]] as LonLat[]], place: "Here", level: "Severe", step: 2, affected: states, ...over });
const whole = (reports: Report[]) => assess(reports, {}, null), told = (reports: Report[], now = NOW): Entry[] => whole(reports).map((i) => entry(i, undefined, trust, now));

test("an event goes to the places that felt it or are named in its record", () => {
  const [strait] = whole([quake({ at: [26.2, 39.2], place: "Aegean Sea" })]);
  assert.deepEqual([...regionsOf(strait, towns, countries)].sort(), ["GR", "TR"]);
  const [deep] = whole([quake({ at: [-178, -20], depth: 550, magnitude: 5, place: "Fiji region" })]);
  assert.deepEqual([...regionsOf(deep, towns, countries)], [], "nobody felt it and no country is named");
  const [border] = whole([quake({ at: [-83, 42.3], magnitude: 5, place: "2 km N of Detroit, Michigan" })]), got = regionsOf(border, towns, countries);
  for (const c of ["US-MI", "US", "CA-ON", "CA"]) assert.ok(got.has(c), c);
  const [storm] = whole([warning("w", ["US-MT", "US-ND"], -105)]), [island] = whole([warning("p", ["US-PR"], -66)]);
  assert.deepEqual([...regionsOf(storm, towns, countries)].sort(), ["US", "US-MT", "US-ND"]);
  assert.deepEqual([...regionsOf(island, towns, countries)], ["PR"], "Puerto Rico's towns are listed under its own code");
  assert.deepEqual(["5 km N of A, CA", "5 km N of A, Nevada", "5 km N of A, Turkey", "5 km N of Tbilisi, Georgia", "South of Fiji"].map((p) => placeCode(p, countries)), ["US-CA", "US-NV", "TR", null, null]);
});
test("major means an agency's own orange or red, or magnitude 7", () => {
  const major = (over: Partial<Report>) => isMajor(whole([quake(over)])[0]);
  assert.deepEqual([major({}), major({ step: 1 }), major({ step: 2, level: "PAGER orange" }), major({ magnitude: 7 })], [false, false, true, true]);
  assert.equal(isMajor(whole([warning("w", ["US-MT"], -105, { step: 3, level: "Extreme" })])[0]), false, "a warning says harm may come");
});
test("an entry is told once, and changes only when the agencies change what matters", () => {
  const first = carry(null, told([quake()]), told([quake()]), NOW);
  assert.deepEqual([first[0].first, first[0].changed], [NOW - 3 * HOUR, NOW - 3 * HOUR], "a new feed dates events by when they began");
  const same = told([quake({ updated: NOW + HOUR })], NOW + HOUR), again = carry(first, same, same, NOW + HOUR);
  assert.equal(again[0].changed, first[0].changed, "a reissue with the same number is not news");
  const fixed = told([quake({ magnitude: 5.8 })], NOW + 2 * HOUR), moved = carry(again, fixed, fixed, NOW + 2 * HOUR);
  assert.deepEqual([moved.length, moved[0].id, moved[0].changed, moved[0].note], [1, "usgs:a", NOW + 2 * HOUR, "Magnitude corrected from 6.0 to 5.8."]);
  const raised = told([quake({ magnitude: 5.8, step: 2, level: "PAGER orange" })], NOW + 3 * HOUR);
  assert.equal(carry(moved, raised, raised, NOW + 3 * HOUR)[0].note, "Alert level raised, was green by USGS PAGER.");
  const next = [...fixed, ...told([quake({ key: "usgs:b", id: "b", at: [100, 0] })])], added = carry(moved, next, next, NOW + 4 * HOUR);
  assert.equal(added.find((e) => e.id === "usgs:b")!.first, NOW + 4 * HOUR, "after that, an event is new when the feed hears of it");
});
test("a withdrawn earthquake is news, one that is a week old and a warning that ended are not", () => {
  const before = carry(null, told([quake()]), told([quake()]), NOW), gone = carry(before, [], [], NOW + HOUR);
  assert.match(gone[0].note!, /^No longer in the lists on 24 December at 13:00 UTC, so it was withdrawn, or corrected to below magnitude 4\.5\.$/);
  assert.equal(gone[0].changed, NOW + HOUR);
  assert.deepEqual(carry(gone, [], [], NOW + 2 * HOUR), gone, "it is said once");
  assert.equal(carry(gone, [], [], NOW + 9 * DAY).length, 0);
  const aged = carry(before, [], [], NOW + 7 * DAY)[0];
  assert.deepEqual([aged.note, aged.changed], [undefined, before[0].changed]);
  const storm = told([warning("w", ["US-MT"], -105)]), over = carry(carry(null, storm, storm, NOW), [], [], NOW + 9 * HOUR)[0];
  assert.match(over.note!, /so it has ended or was withdrawn\.$/);
  assert.equal(over.changed, NOW - HOUR);
});
test("a storm keeps its entry while its warnings come and go, and one that stops qualifying has not ended", () => {
  const a = warning("a", ["US-MT"], -105, { start: NOW - 5 * HOUR }), b = warning("b", ["US-MT"], -104), c = warning("c", ["US-MT"], -103);
  const one = carry(null, told([a, b]), told([a, b]), NOW), two = carry(one, told([b, c]), told([b, c]), NOW + HOUR);
  assert.deepEqual([one[0].id, two.length, two[0].id, two[0].changed], ["nws:a", 1, "nws:a", one[0].changed]);
  const flash = [a, b, warning("f", ["US-MT"], -103.5, { title: "Ice Storm Warning" })], ice = carry(one, told(flash), told(flash), NOW + HOUR);
  assert.deepEqual([ice.length, ice[0].changed, ice[0].note], [1, NOW + HOUR, "Ice storm warning added."]);
  assert.equal(carry(carry(ice, told([a, b]), told([a, b]), NOW + 2 * HOUR), told(flash), told(flash), NOW + 3 * HOUR)[0].changed, NOW + HOUR, "a kind of warning that comes back is not told again");
  const split = carry(one, told([a, warning("b", ["US-MT"], -90)]), told([a, warning("b", ["US-MT"], -90)]), NOW + HOUR);
  assert.deepEqual([split.length, new Set(split.map((e) => e.id)).size], [2, 2], "two storms made of one get two names");
  const orange = told([quake({ step: 2, level: "PAGER orange" })]), green = told([quake()]), kept = carry(carry(null, orange, orange, NOW), [], green, NOW + HOUR)[0];
  assert.deepEqual([kept.gone, kept.note], [undefined, "Alert level lowered, was orange by USGS PAGER."]);
});
test("a feed is well-formed Atom, whatever an agency puts in a name", () => {
  const nasty = told([quake({ place: `5 km S of <b>"A" & 'B'</b>\u0007, Turkey` }), warning("w", ["US-MT"], -105)]), xml = atom("US-MT", carry(null, nasty, nasty, NOW), NOW);
  assert.equal(XMLValidator.validate(xml), true);
  const { feed } = new XMLParser({ ignoreAttributes: false, isArray: (n) => n === "entry", htmlEntities: true }).parse(xml);
  assert.equal(feed.title, "World Watch: Montana");
  assert.equal(feed.link[0]["@_href"], "https://fortunexbt.github.io/world-watch/us-mt.xml");
  assert.equal(feed.entry.length, 2);
  for (const e of feed.entry) {
    for (const k of ["id", "title", "updated", "published", "content", "link"]) assert.ok(e[k], k);
    assert.match(e.updated, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    assert.match(e.link["@_href"], /^https:\/\/fortunexbt-world-watch\.vercel\.app\/#(usgs|nws):/);
  }
  const q = feed.entry.find((e: any) => /Magnitude/.test(e.title));
  assert.equal(q.title, `Magnitude 6.0, 5 km south of <b>"A" & 'B'</b>, Turkey`);
  assert.match(q.content["#text"], /<a href="https:\/\/example\.org\/a\?x=1&#38;y=2">USGS record<\/a>/, "the record is linked, and still escaped inside the HTML");
  assert.equal(XMLValidator.validate(atom("NE", [], NOW)), true, "a quiet country has a feed too");
  assert.match(feedSays("NE"), /Local weather warnings are not covered/);
  assert.match(feedSays("US-MT"), /National Weather Service/);
});

const people = new People(bin("people.bin.gz")), zones = new Map<string, LonLat[][]>();
/** The four feeds from their fixtures, a count of what was asked, and any of them down. */
const world = (down: RegExp = /^$/) => {
  const asked: string[] = [];
  return { asked, get: async (url: string) => {
    asked.push(url);
    if (down.test(url)) throw Error("answered 503");
    if (/summary/.test(url)) return load("usgs-summary");
    if (/geteventlist/.test(url)) return /pagenumber|EVENTS4APP/.test(url) ? load("gdacs-events") : null;
    if (/api\.weather\.gov/.test(url)) return load("nws-alerts");
    if (/api\.weather\.gc\.ca/.test(url)) return load("eccc-alerts");
    if (/fdsnws/.test(url)) return load("usgs-history");
    throw Error("no such page");
  } };
};
const when = Math.max(...load("usgs-summary").features.map((f: any) => f.properties.time)) + HOUR;
test("the second copy asks only about records that changed", async () => {
  const one = world(), first = await takeSnapshot({ now: when, people, zones, get: one.get }), details = (w: typeof one) => w.asked.filter((u) => /fdsnws/.test(u)).length;
  assert.ok(details(one) > 0 && Object.keys(first.snapshot.histories).length > 0);
  const two = world(), second = await takeSnapshot({ now: when + HOUR / 2, people, zones, get: two.get, was: first.snapshot });
  assert.equal(details(two), 0);
  assert.deepEqual(Object.keys(second.snapshot.histories), Object.keys(first.snapshot.histories));
  assert.equal(second.snapshot.taken, when + HOUR / 2);
});
test("a feed that fails leaves its last records and makes the copy as old as they are", async () => {
  const first = await takeSnapshot({ now: when, people, zones, get: world().get }), nws = (s: typeof first) => s.snapshot.reports.filter((r) => r.source === "nws");
  const second = await takeSnapshot({ now: when + HOUR / 2, people, zones, get: world(/weather\.gov/).get, was: first.snapshot });
  assert.equal(second.snapshot.taken, when, "the page says the age of its oldest part");
  assert.equal(second.snapshot.states.find((s) => s.source === "nws")!.ok, false);
  assert.ok(nws(second).every((r) => r.end === null || r.end > when + HOUR / 2) && nws(second).length <= nws(first).length);
  await assert.rejects(takeSnapshot({ now: when, people, zones, get: world(/weather\.gov/).get }), /nws failed and there is no earlier copy/);
});
test("the year keeps only what could be felt, and refuses a list that changed shape", async () => {
  const head = "time,latitude,longitude,depth,mag,magType,nst,gap,dmin,rms,net,id,updated,place,type", rows = (n: number, extra = "") => [head, ...Array.from({ length: n }, (_, k) => `2026-12-01T00:00:0${k % 10}.000Z,-31.2808,58.4175,10,5.1,mb,65,86,10.5,0.46,us,us${k},x,"a, b",earthquake`), extra].join("\n");
  const year = await takeYear(NOW, async () => rows(1000, `2026-11-01T00:00:00.000Z,1,2,600,4.5,mb,,,,,us,usdeep,x,"y",earthquake`));
  assert.equal(year.quakes.length, 1000);
  assert.deepEqual(year.quakes[0], [Math.round(Date.parse("2026-12-01T00:00:00Z") / 6e4), 51, 10, 5842, -3128, "us0"]);
  await assert.rejects(takeYear(NOW, async () => rows(1000).replace("depth,mag", "mag,depth")), /another shape/);
  await assert.rejects(takeYear(NOW, async () => rows(3)), /another shape/);
});
