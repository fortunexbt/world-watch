import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import type { LonLat } from "../src/planet/engine/geo";
import { travel } from "../src/planet/engine/geo";
import { type Past, answer, covers, inBrief, shaken } from "../src/planet/engine/place";
import { reach } from "../src/planet/engine/shaking";
import { Towns, label } from "../src/planet/engine/towns";
import type { Report, ShakeShape } from "../src/planet/engine/types";
import type { Trust } from "../src/planet/engine/trust";
import { assess } from "../src/planet/engine/world";
import { parseCyclone } from "../src/planet/engine/cyclone";

const HOUR = 36e5, NOW = Date.parse("2026-12-24T12:00:00Z"), HOME: LonLat = [27.14, 38.41];
const report = (over: Partial<Report>): Report => ({ key: "usgs:a", source: "usgs", id: "a", hazard: "earthquake", title: "M", url: "https://example.org/a", start: NOW - 3 * HOUR, end: NOW - 3 * HOUR, updated: NOW - 2 * HOUR, current: false, at: HOME, place: "10 km S of Town, Land", level: null, step: null, magnitude: 6, depth: 10, ...over });
const square = ([x, y]: LonLat, d: number): LonLat[] => [[x - d, y - d], [x + d, y - d], [x + d, y + d], [x - d, y + d], [x - d, y - d]];
const warning = (over: Partial<Report>): Report => report({ key: "nws:w", source: "nws", id: "w", hazard: "winter", title: "Winter Storm Warning", current: true, magnitude: undefined, rings: [square(HOME, 1)], start: NOW - HOUR, end: NOW + 14 * HOUR, updated: NOW - 40 * 6e4, level: "Severe", step: 2, affected: ["US-NY"], ...over });
const ask = (reports: Report[], past: Past[] | null = null, extras = {}, at = HOME) => answer(at, assess(reports, extras, null), past, NOW, null);

test("an earthquake reaches a place out to where its shaking falls to intensity IV, and no further", () => {
  const far = reach(6, 10, 4), away = (km: number) => report({ at: travel(HOME, 225, km / 111.195) });
  const near = ask([away(far - 2)]);
  assert.equal(near.now.length, 1);
  assert.equal(near.now[0].what + near.now[0].says, `Magnitude 6.0, ${Math.round((far - 2) / 10) * 10} km southwest, 3 h ago. Light shaking here, about intensity IV by my estimate.`);
  assert.equal(inBrief(near), "shaken 3 h ago");
  const beyond = ask([away(far + 2)]);
  assert.deepEqual([beyond.now, beyond.last, inBrief(beyond)], [[], null, "nothing now"]);
  assert.match(beyond.nearest!.what + beyond.nearest!.says, /^Magnitude 6\.0, \d+ km southwest, 3 h ago$/);
  assert.match(ask([report({})]).now[0].says, /^, right here, 3 h ago\. Very strong shaking here, about intensity VII by my estimate\.$/);
  assert.equal(ask([report({ start: NOW + HOUR })]).now.length, 0, "nothing from after the moment asked about");
});
test("the USGS shaking map outranks my estimate, inside its contours and outside them", () => {
  const q = { magnitude: 6, depth: 10, at: HOME }, map = (lines: LonLat[][], mmi = 6): ShakeShape => ({ contours: [{ mmi: 4, lines: [square(HOME, 2)] }, { mmi, lines }], maxMmi: 7, pager: null, url: "" });
  assert.deepEqual(shaken(q, HOME, map([square(HOME, 0.2)])), { mmi: 6, mapped: true });
  assert.deepEqual(shaken(q, [HOME[0] + 1, HOME[1]], map([square(HOME, 0.2)])), { mmi: 4, mapped: true });
  const outside: LonLat = [HOME[0], HOME[1] + 2.1];
  assert.deepEqual(shaken({ ...q, magnitude: 7.5 }, outside, map([square(HOME, 0.2)])), { mmi: 3, mapped: true }, "outside a closed map it was weaker than IV whatever I would have guessed");
  assert.equal(shaken({ ...q, magnitude: 7.5 }, outside, map([square(HOME, 0.2).slice(0, 4)])).mapped, false, "a contour cut off by the map's edge settles nothing");
});
test("a warning covers the ground inside its outline, across the date line too, until it ends", () => {
  const a = ask([warning({})]);
  assert.equal(a.now[0].what + a.now[0].says, "Winter storm warning until 25 Dec, 02:00 UTC, for another 14 h. Rated severe by NWS, issued 40 min ago.");
  assert.equal(inBrief(a), "winter storm warning");
  assert.equal(ask([warning({ start: NOW + 6 * HOUR })]).now[0].says, " from 24 Dec, 18:00 UTC, in 6 h, until 25 Dec, 02:00 UTC. Rated severe by NWS, issued 40 min ago.");
  assert.equal(ask([warning({ end: NOW - 1 })]).now.length, 0, "one that has ended since the feed was read is not in force");
  assert.equal(ask([warning({ rings: [square([30, 38.4], 1)] })]).now.length, 0);
  assert.equal(ask([warning({}), warning({ key: "nws:x", id: "x", step: 1, level: "Moderate" })]).now.length, 1, "the same words are not said twice");
  assert.ok(covers([[[179, -17], [-179, -17], [-179, -15], [179, -15], [179, -17]]], [-179.5, -16]) && !covers([[[179, -17], [-179, -17], [-179, -15], [179, -15], [179, -17]]], [0, -16]));
});
test("a cyclone says when it passes, how close, and how far such forecasts missed", () => {
  const shape = parseCyclone(JSON.parse(readFileSync("tests/fixtures/gdacs-cyclone.json", "utf8"))), now = shape.issued, storm = report({ key: "gdacs:TC-1", source: "gdacs", id: "TC-1", hazard: "cyclone", name: "ZITA-27", at: shape.track[3].at, start: now - 48 * HOUR, end: null, current: true, magnitude: undefined, url: "https://www.gdacs.org/r" });
  const incidents = assess([storm], { "gdacs:TC-1": { cyclone: shape } }, null), trust = { storms: [{ hours: 24, median: 60, p90: 120, n: 80 }, { hours: 60, median: 90, p90: 230, n: 80 }] } as unknown as Trust;
  const [h] = answer([-149.2, -17], incidents, null, now, trust).now, says = h.what + h.says;
  assert.match(says, /^Cyclone Zita, 3\d\d km north at its last fix, forecast to pass nearest on 2\d Dec, \d\d:\d\d UTC, in 2 days, about \d+ km away\. Nine in ten forecasts that far ahead were within \d+ km\. Inside the area GDACS draws for winds of (60|90|120) km\/h or more along the whole track\.$/);
  assert.equal(h.brief, "Cyclone Zita forecast near");
  assert.equal(answer([-120, -17], incidents, null, now, trust).now.length, 0);
});
test("a flood known only by a centre point says that it is only that", () => {
  const flood = report({ key: "gdacs:FL-1", source: "gdacs", id: "FL-1", hazard: "flood", at: travel(HOME, 0, 22 / 111.195), start: NOW - 72 * HOUR, end: null, current: true, magnitude: undefined });
  assert.equal(ask([flood]).now[0].what + ask([flood]).now[0].says, "Flood centred 22 km north, listed for 3 days. GDACS gives a point and no outline, so how much of it is here is unknown.");
  assert.equal(ask([{ ...flood, current: false, end: NOW - 24 * HOUR }]).last!.brief, "flood until 24 h ago");
});
test("the year's list gives the last one before this week, and is never counted twice with it", () => {
  const row = (days: number, tenths: number, lon = HOME[0]): Past => [Math.round((NOW - days * 24 * HOUR) / 6e4), tenths, 10, Math.round(lon * 100), Math.round(HOME[1] * 100), `us${days}`];
  const a = ask([], [row(3, 60), row(40, 55), row(200, 60), row(210, 60, 60), row(380, 60)]);
  assert.equal(a.year, 2, "three days ago belongs to the live feed, one is too far away and one too long ago");
  assert.match(a.last!.what + a.last!.says, /^Magnitude 5\.5, right here, 40 days ago/);
  assert.equal(a.last!.url, "https://earthquake.usgs.gov/earthquakes/eventpage/us40");
  assert.equal(ask([report({})], [row(40, 55)]).year, 2);
  assert.equal(ask([]).year, null, "without the list nothing is claimed about the year");
});

const towns = new Towns(gunzipSync(readFileSync("public/data/towns.txt.gz")).toString()), first = (q: string) => { const [t] = towns.find(q); return t && label(t); };
test("a town is found as people type it", () => {
  const said = Object.fromEntries(["izmir", "Sao Paulo", "münchen", "東京", "Москва", "rome, ga", "paris, texas", "paris", "st johns", "washington", "singapore", "köln", "new york"].map((q) => [q, first(q)]));
  assert.deepEqual(said, { izmir: "İzmir, Türkiye", "Sao Paulo": "São Paulo, Brazil", münchen: "Munich, Germany", 東京: "Tokyo, Japan", Москва: "Moscow, Russia", "rome, ga": "Rome, Georgia", "paris, texas": "Paris, Texas", paris: "Paris, France", "st johns": "St. John's, Newfoundland and Labrador", washington: "Washington, D.C.", singapore: "Singapore", köln: "Köln, Germany", "new york": "New York City, New York" });
  assert.deepEqual(towns.find("san jose, philippines", 3).map((t) => t.near), [undefined, "Mansalay", "Surigao"], "smaller towns of one name are told apart");
  assert.deepEqual([towns.find(""), towns.find("a"), towns.find("zzqqx"), towns.find("|"), towns.find("\n")], [[], [], [], [], []]);
});
test("a point is named after the large town around it, in its own country", () => {
  assert.equal(label(towns.around([27.07, 38.4])!), "İzmir, Türkiye");
  assert.equal(label(towns.around([-83.03, 42.3])!), "Windsor, Ontario");
  assert.equal(towns.around([-140, -40]), null);
  assert.ok([...towns.all()].length > 34000 && new Set([...towns.all()].map((t) => t.code)).size === 305);
});
