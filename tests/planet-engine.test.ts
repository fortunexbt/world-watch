import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { parseCyclone, trackErrors } from "../src/planet/engine/cyclone";
import { arrival, curve, front } from "../src/planet/engine/earth";
import { ecccHazard, parseEccc, parseGdacs, parseNws, parseUsgs, readFeeds } from "../src/planet/engine/feeds";
import { aftershockWindow, fuse, joinWarnings, matchQuakes } from "../src/planet/engine/fuse";
import { type LonLat, arc, box, centre, inside, km, travel } from "../src/planet/engine/geo";
import { asKnown, parseHistory } from "../src/planet/engine/history";
import { People } from "../src/planet/engine/people";
import { exposureOf, score, shakingExposure } from "../src/planet/engine/rank";
import { intensity, reach } from "../src/planet/engine/shaking";
import { changes, remember } from "../src/planet/engine/since";
import { type Trust, ageBand, buildTrust, range, readings } from "../src/planet/engine/trust";
import type { Report } from "../src/planet/engine/types";
import { disagreements, headline, people, reading, spell, takes, trustLines } from "../src/planet/engine/wire";
import { assess, drawZones } from "../src/planet/engine/world";
import { unpackLights, unpackMap, unpackZones } from "../src/planet/data";
import { View, equalEarth } from "../src/planet/gl/view";
import { subsolar } from "../src/planet/gl/planet";

const load = (name: string) => JSON.parse(readFileSync(`tests/fixtures/${name}.json`, "utf8"));
const bin = (name: string) => new Uint8Array(gunzipSync(readFileSync(`public/data/${name}.bin.gz`)));

test("P, S and core arrivals match ObsPy TauP to a twentieth of a second", () => {
  const rows = load("ak135-taup").rows as { depth: number; deg: number; P?: number; S?: number; PKP?: number }[];
  const curves = new Map([10, 35, 80, 300, 600].map((d) => [d, { P: curve("P", d), S: curve("S", d) }]));
  let checked = 0;
  for (const r of rows) {
    const c = curves.get(r.depth)!, none = new Float64Array(721).fill(NaN);
    for (const phase of ["P", "S"] as const) if (r[phase] !== undefined) { checked++; assert.ok(Math.abs(arrival({ mantle: c[phase].mantle, core: none }, r.deg)! - r[phase]!) < 0.05, `${phase} ${r.depth} km ${r.deg}°`); }
    if (r.PKP !== undefined && r.deg >= 145) { checked++; assert.ok(Math.abs(arrival({ mantle: c.P.core, core: none }, r.deg)! - r.PKP) < 0.05, `core ${r.depth} km ${r.deg}°`); }
  }
  assert.equal(checked, 168);
});
test("the core casts a shadow, and fronts invert the travel-time curve", () => {
  const p = curve("P", 10), s = curve("S", 10);
  assert.equal(arrival({ mantle: p.mantle, core: new Float64Array(721).fill(NaN) }, 110), null);
  for (const d of [12.3, 45, 77.7]) assert.ok(Math.abs(front(p.mantle, arrival(p, d)!)! - d) < 0.05);
  assert.ok(front(p.mantle, 400)! > front(s.mantle, 400)!, "P runs ahead of S");
  assert.equal(front(s.mantle, 4000), null);
});
test("shaking follows the published relation and its reach inverts it", () => {
  // By hand from the published coefficients: rm 5.342, so 2.085 + 8.568 - 1.402 ln 20.70.
  assert.ok(Math.abs(intensity(6, 20) - 6.405) < 0.001, String(intensity(6, 20)));
  const d = reach(7, 15, 6);
  assert.ok(Math.abs(intensity(7, Math.hypot(d, 15)) - 6) < 0.001);
  assert.equal(reach(4.5, 200, 5), 0);
});

test("geometry survives the date line", () => {
  const fiji: LonLat[] = [[177, -19], [-178, -19], [-178, -15], [177, -15], [177, -19]], b = box([fiji]);
  assert.ok(Math.abs(centre(b)[0] - 179.5) < 1e-9);
  assert.ok(Math.abs(km([179.5, 0], [-179.5, 0]) - 111.19) < 0.1);
  assert.ok(Math.abs(arc([10, 20], travel([10, 20], 77, 33)) - 33) < 1e-9);
  assert.ok(inside(-179, -17, [[177, -19], [182, -19], [182, -15], [177, -15], [177, -19]]));
});
test("the camera's inverse returns the place it drew, on the globe and the map", () => {
  for (const flat of [0, 1]) {
    const v = new View();
    Object.assign(v, { lon: 171, lat: -20, radius: 300, flat, width: 900, height: 700, shift: [40, -12] });
    for (const at of [[-170, -5], [150, 30], [171, -60]] as LonLat[]) {
      const p = v.project(at), back = v.unproject(p.x, p.y)!;
      assert.ok(p.front > 0 && km(at, back) < 1, `${flat} ${at} ${back}`);
    }
  }
});
test("the flat map keeps areas true", () => {
  const cell = (lat: number) => { const [d, r] = [0.001, Math.PI / 180], a = equalEarth(1, lat * r), b = equalEarth(1 + d, lat * r), c = equalEarth(1, lat * r + d); return ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / (d * d * Math.cos((lat + d / 2) * r)); };
  for (const lat of [0, 25, 50, 70]) assert.ok(Math.abs(cell(lat) - 1) < 0.003, `${lat} ${cell(lat)}`);
});
test("the sun is overhead where the almanac puts it", () => {
  const [lon, lat] = subsolar(Date.parse("2026-12-21T12:00:00Z"));
  assert.ok(Math.abs(lat + 23.4) < 0.1 && Math.abs(lon) < 1.5, `${lon} ${lat}`);
  assert.ok(Math.abs(subsolar(Date.parse("2026-03-20T14:46:00Z"))[1]) < 0.2);
});

test("every issuer's records parse, with their own levels kept", () => {
  const u = parseUsgs(load("usgs-summary")), g = parseGdacs(load("gdacs-events")), n = parseNws(load("nws-alerts")), e = parseEccc(load("eccc-alerts"));
  assert.ok(u.length && g.length && n.length && e.length);
  for (const r of [...u, ...g, ...n, ...e]) { assert.match(r.url, /^https:\/\//); assert.ok(Number.isFinite(r.start) && Number.isFinite(r.updated)); assert.ok(r.step === null || (r.step >= 0 && r.step <= 3)); }
  assert.ok(e.every((r) => r.rings!.length));
  assert.throws(() => parseUsgs({ type: "FeatureCollection", metadata: { count: 2 }, features: [] }), /truncated/);
  assert.equal(ecccHazard("freezing rain warning"), "winter");
  assert.equal(ecccHazard("severe thunderstorm warning"), "storm");
  assert.equal(ecccHazard("rainfall warning"), "flood");
});
test("one dead feed leaves the others standing", async () => {
  const get = async (url: string) => { if (/gdacs/.test(url)) throw Error("answered 503"); return /weather\.gov/.test(url) ? load("nws-alerts") : /gc\.ca/.test(url) ? load("eccc-alerts") : load("usgs-summary"); };
  const feeds = await readFeeds(Date.now(), get);
  assert.deepEqual(feeds.map((f) => f.state.ok), [true, false, true, true]);
  assert.equal(feeds[1].reports, null);
  assert.equal(feeds[1].state.error, "answered 503");
});
test("a full page of GDACS events followed by an empty 204 is a complete answer", async (t) => {
  const event = load("gdacs-events").features[0], full = { type: "FeatureCollection", features: Array.from({ length: 100 }, (_, i) => ({ ...event, properties: { ...event.properties, eventid: i + 1 } })) };
  const answer = (first: Response) => async (url: any) => !String(url).includes("SEARCH") ? Response.json({ type: "FeatureCollection", features: [] }) : String(url).endsWith("pagenumber=1") ? first.clone() : new Response(null, { status: 204 });
  const read = async () => (await readFeeds(Date.parse(event.properties.fromdate + "Z"))).find((f) => f.state.source === "gdacs")!;
  const fetch = t.mock.method(globalThis, "fetch", answer(Response.json(full)));
  assert.deepEqual([(await read()).state.ok, (await read()).reports?.length], [true, 100]);
  fetch.mock.mockImplementation(answer(new Response(null, { status: 204 })));
  assert.equal((await read()).state.ok, false, "nothing at all is not an answer");
});

const quake = (over: Partial<Report>): Report => ({ key: "usgs:a", source: "usgs", id: "a", hazard: "earthquake", title: "M", url: "https://x", start: 1e12, end: 1e12, updated: 1e12, current: false, at: [30, 40], place: "10 km SSW of Town, Land", level: "PAGER green", step: 0, magnitude: 6, depth: 10, ...over });
test("agencies are joined on time, place and size, each record once", () => {
  const u = [quake({}), quake({ key: "usgs:b", id: "b", start: 1e12 + 9000, at: [30.1, 40], magnitude: 5 })];
  const g = [quake({ key: "gdacs:EQ-1", source: "gdacs", id: "EQ-1", start: 1e12 + 1000, magnitude: 6.1, step: 2, level: "Orange" }), quake({ key: "gdacs:EQ-2", source: "gdacs", id: "EQ-2", at: [35, 40] })];
  const m = matchQuakes(u, g);
  assert.equal(m.size, 1);
  assert.equal(m.get("usgs:a")!.key, "gdacs:EQ-1");
  const groups = fuse([...u, ...g]);
  assert.equal(groups.length, 2, "the smaller shock nine seconds later folds into the main one");
  assert.equal(groups[0].followers.length, 1);
});
test("with GDACS's own pointers hidden, joins on six weeks of real records stay right", () => {
  const m = JSON.parse(readFileSync("eval/revisions/matches.json", "utf8")) as { gdacs: Report[]; usgs: Report[] };
  const joined = matchQuakes(m.usgs, m.gdacs, false);
  let right = 0;
  for (const [u, g] of joined) { const id = u.slice(5), all = m.usgs.find((x) => x.key === u)!.aliases!; if (g.aliases!.includes(id) || all.some((a) => g.aliases!.includes(a))) right++; }
  assert.ok(right / joined.size > 0.995 && joined.size / m.gdacs.length > 0.99, `${right}/${joined.size}/${m.gdacs.length}`);
});
test("aftershock windows match Gardner and Knopoff's table", () => {
  assert.ok(Math.abs(aftershockWindow(5).km - 40) < 1 && Math.abs(aftershockWindow(7).km - 70.7) < 1);
  assert.ok(Math.abs(aftershockWindow(5).days - 143.5) < 1.5);
});
const area = (source: "nws" | "eccc", id: string, west: number, south: number, over: Partial<Report> = {}): Report => ({ key: `${source}:${id}`, source, id, hazard: "winter", title: "Blizzard Warning", url: "https://x", start: 1, end: null, updated: 1, current: true, at: [west, south], rings: [[[west, south], [west + 1, south], [west + 1, south + 1], [west, south + 1], [west, south]]], place: "Here", level: "Severe", step: 2, affected: [source === "nws" ? "US-ND" : "CA-MB"], ...over });
test("touching warnings join across a border, distant ones and other kinds do not", () => {
  const groups = joinWarnings([area("nws", "a", -98, 48), area("eccc", "b", -98, 49), area("eccc", "c", -80, 49), area("nws", "d", -98, 48, { hazard: "wind" })]);
  assert.deepEqual(groups.map((g) => g.length).sort(), [1, 1, 2]);
  assert.equal(headline(fuse([area("nws", "a", -98, 48), area("eccc", "b", -98, 49)])[0]), "Blizzard warnings in Manitoba and North Dakota");
});

test("the population grid adds up to the world and to known places", () => {
  const p = new People(bin("people")), total = p.total();
  assert.ok(total > 7.9e9 && total < 8.4e9, String(total));
  const [java] = p.rings([110.4, -7.8], [50]), [ocean] = p.rings([-140, -40], [300]);
  assert.ok(java > 3e6 && java < 9e6, String(java));
  assert.equal(ocean, 0);
  const square: LonLat[] = [[109, -8.4], [112, -8.4], [112, -6.3], [109, -6.3], [109, -8.4]], once = p.within([square]);
  assert.ok(once > 2e7 && Math.abs(p.within([square, square]) - once) < 1, "overlapping areas count people once");
  assert.ok(Math.abs(unpackLights(bin("lights")).length / 2 - total / 50000) < 700, "one light for every 50,000 people");
});
test("base map files unpack to the world", () => {
  const m = unpackMap(bin("map")), z = unpackZones(bin("nws-zones"));
  assert.ok(m.land.length > 1000 && m.borders.length > 200);
  assert.ok(m.land.flat().every(([x, y]) => Math.abs(x) <= 180.01 && Math.abs(y) <= 90.01));
  assert.ok(z.size > 3500 && z.get("MNZ060")!.length > 0);
  const [r] = drawZones([{ ...area("nws", "z", 0, 0), rings: undefined, zones: ["MNZ060"] }], z);
  assert.ok(km(centre(box(r.rings!)), [-93.3, 45]) < 80);
});

const usgsHistory = load("usgs-history");
test("an earthquake's history replays what was shown, from first voice to today", () => {
  const h = parseHistory(usgsHistory);
  assert.equal(reading(h, 3).magnitude, null);
  assert.equal(reading(h, 8).magnitude, 8);
  assert.equal(reading(h, 8).who, "Pacific Tsunami Warning Center");
  assert.equal(reading(h, 20).magnitude, 7.6);
  assert.equal(reading(h, 40).magnitude, 7.7);
  assert.equal(reading(h, 60).loss, "red");
  assert.equal(reading(h, 60 * 24 * 10).loss, "orange");
  assert.equal(asKnown(h.origins, Infinity)!.magnitude, usgsHistory.properties.mag);
  const filed = takes(h);
  assert.equal(filed[0].text.startsWith("Magnitude 8.0"), true);
  assert.ok(filed.some((t) => t.kind === "change" && t.text === "Loss alert orange"));
});
test("records stamped before the earthquake are counted, not believed", () => {
  const event = structuredClone(usgsHistory), first = event.properties.products.origin[0];
  event.properties.products.origin.push({ ...first, source: "at", code: "at1", updateTime: event.properties.time - 9e5 });
  assert.equal(parseHistory(event).undated, 1);
  assert.equal(parseHistory(event).origins.some((o) => o.source === "at"), false);
});
test("trust tables count moves and cut both tails", () => {
  assert.deepEqual(range({ "-2": 1, "0": 97, "3": 2 }, 0.9), [0, 0]);
  assert.deepEqual(range({ "-3": 10, "0": 80, "1": 10 }, 0.9), [-3, 1]);
  assert.deepEqual([4, 14, 15, 59, 1e6].map(ageBand), [0, 0, 1, 2, 5]);
  const h = parseHistory(usgsHistory), t = buildTrust([h], ["2026-01-01", "2026-12-31"]);
  assert.equal(readings(h)[1].moved, 1);
  assert.deepEqual(t.magnitude.moment[1], { "1": 1 });
  assert.match(trustLines(t, reading(h, 20)).magnitude, /^Only 1 past moment magnitudes/);
});
test("the published trust file is what the evaluation produced", () => {
  const t = JSON.parse(readFileSync("public/data/trust.json", "utf8")) as Trust, r = JSON.parse(readFileSync("eval/revisions/results.json", "utf8"));
  assert.equal(t.events, r.earthquakes);
  assert.ok(r.heldOut.all.insidePercent >= 90, "nine-in-ten ranges must hold nine in ten unseen numbers");
  assert.ok(r.heldOut.all.intervalScore < r.heldOut.all.oneBandForAll.intervalScore, "age and kind must beat one band for everything");
  assert.equal(r.replayEndsAtCatalogueValue.percent, 100);
});

test("cyclone bulletins give a dated track, winds and forecast error", () => {
  const c = parseCyclone(load("gdacs-cyclone"));
  assert.equal(new Date(c.issued).toISOString(), "2026-12-23T18:00:00.000Z");
  assert.equal(c.track.length, 9);
  assert.equal(c.track.filter((t) => t.forecast).length, 5);
  assert.ok(km(c.track[3].at, [-149, -13.6]) < 10);
  assert.deepEqual(c.winds.map((w) => w.kmh), [60, 90, 120]);
  const later = c.track.map((t) => ({ ...t, forecast: false, at: [t.at[0] + 1, t.at[1]] as LonLat }));
  assert.deepEqual(trackErrors(c, later).map((e) => e.hours), [12, 24, 36, 48, 60]);
});

test("consequence outranks recency, and the score is the sum it claims to be", () => {
  const p = new People(bin("people"));
  const city = quake({ at: [110.4, -7.8], magnitude: 6.4 }), ocean = quake({ key: "usgs:o", id: "o", at: [-140, -40], magnitude: 7.4, start: 1e12 + 5e8, updated: 1e12 + 5e8 });
  const ranked = assess([ocean, city], {}, p);
  assert.deepEqual(ranked.map((i) => i.id), ["usgs:a", "usgs:o"]);
  const e = shakingExposure(p, city), s = score(e, [{ ...city, step: 2 }]);
  assert.ok(Math.abs(s.value - (Math.log10(1 + e.bands.reduce((t, b) => t + b.people * b.weight, 0)) + 2)) < 1e-9);
  assert.equal(exposureOf(p, { id: "d", hazard: "drought", reports: [quake({ hazard: "drought", source: "gdacs" })], followers: [] }), null);
});
test("a USGS count replaces my estimate and the gap is stated", () => {
  const p = new People(bin("people")), r = quake({ at: [43.6, 38.95], magnitude: 5.8 }), pager = [0, 0, 1e6, 2e6, 309794, 36688, 37947, 6397, 0, 0];
  const [i] = assess([r], { "usgs:a": { shake: { mmi: 8, pager, contours: [] } } } as never, p);
  assert.equal(i.exposure!.bands[2].people, 37947);
  assert.notEqual(i.rough!.bands[2].people, 37947);
  assert.ok(disagreements(i).some((d) => d.startsWith("USGS counts 44,000 people at intensity VII or more.")), disagreements(i).join());
});
test("the wire says who differs, and by how much", () => {
  const [i] = assess([quake({ step: 1, level: "PAGER yellow" }), quake({ key: "gdacs:EQ-1", source: "gdacs", id: "EQ-1", magnitude: 5.8, step: 2, level: "Orange" })], {}, null);
  const d = disagreements(i);
  assert.ok(d.includes("GDACS still carries magnitude 5.8. USGS has 6.0."));
  assert.ok(d.includes("GDACS rates it Orange. USGS PAGER says yellow."));
  assert.equal(spell("76 km SSW of Ende, Indonesia"), "76 km south-southwest of Ende, Indonesia");
  assert.equal(spell("9 km NE of X"), "9 km northeast of X");
  assert.equal(people(38211), "38,000 people");
  assert.equal(people(1240000), "1.2 million people");
});
test("a returning reader hears what changed and nothing else", () => {
  const before = assess([quake({}), quake({ key: "usgs:b", id: "b", at: [-60, 10], magnitude: 5 })], {}, null), seen = remember(before, 1e12);
  assert.deepEqual(changes(seen, before, 1e12 + 1e6), []);
  const after = assess([quake({ magnitude: 6.2 }), quake({ key: "usgs:c", id: "c", at: [100, 0], magnitude: 5.5 })], {}, null), news = changes(seen, after, 1e12 + 1e6).map((c) => c.text);
  assert.ok(news[0].startsWith("Corrected from 6.0: Magnitude 6.2"));
  assert.ok(news.some((n) => n.startsWith("New: Magnitude 5.5")) && news.some((n) => n.startsWith("No longer listed: Magnitude 5.0")));
});
