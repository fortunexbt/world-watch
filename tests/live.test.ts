import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { type Shelf, isPart, readPart } from "../src/live/parts";
import { arc } from "../src/planet/engine/geo";
import { auroraSheet, cloudSheet, locate, parseAircraft, parseAsh, parseLaunches, parseSatellites, parseShips, strikes } from "../src/planet/engine/live";

// One real answer from each feed, 24 December 2026, cut down. Ship numbers are made up.
const real = JSON.parse(readFileSync("tests/fixtures/live.json", "utf8")), now: number = real.taken;

test("the space station is where wheretheiss.at said it was at that second", () => {
  const [iss] = parseSatellites(real.satellites), { at, km } = locate(iss, now), off = arc(at, [real.iss.longitude, real.iss.latitude]) * 111.195;
  assert.match(iss.name, /^ISS/);
  assert.ok(off < 12, `off by ${off.toFixed(1)} km`);
  assert.ok(Math.abs(km - real.iss.altitude) < 15, `height ${km.toFixed(1)}, published ${real.iss.altitude}`);
  assert.ok(Math.abs(locate(iss, now + (864e5 / iss.motion)).at[1] - at[1]) < 0.5, "one turn later it is back at the same latitude");
  assert.throws(() => parseSatellites("Invalid query"), /not an element table/);
});

test("aircraft on the ground, without a position or long unseen are left out", () => {
  const all = parseAircraft(real.aircraft), a = { lat: 1, lon: 2, alt_baro: 10000, gs: 100, track: 90, seen_pos: 1, flight: "RCH1 ", t: "C17" };
  assert.equal(all.length, 3);
  assert.deepEqual(parseAircraft({ ac: [a, { ...a, alt_baro: "ground" }, { ...a, lat: undefined }, { ...a, seen_pos: 900 }] }), [{ at: [2, 1], heading: 90, kmh: 185, metres: 3000, type: "C17", call: "RCH1" }]);
  assert.throws(() => parseAircraft({}), /no aircraft list/);
});

test("only cargo ships, tankers and passenger ships are kept, and no names or numbers", () => {
  const ships = parseShips(real.norway, real.finland, real.types, now);
  assert.deepEqual(ships.map((s) => s.kind).sort(), ["Cargo ship", "Tanker"]);
  assert.deepEqual(Object.keys(ships[0]).sort(), ["at", "heading", "kind", "knots"]);
  assert.equal(parseShips(real.norway, real.finland, real.types, now + 36e5).length, 0, "an hour-old position is not now");
});

test("ash and launches keep what is current", () => {
  const ash = parseAsh(real.ash, now);
  assert.equal(ash.length, 1);
  assert.ok(ash[0].topMetres > 0 && ash[0].rings[0].length > 3);
  assert.equal(parseAsh(real.ash, ash[0].until + 1).length, 0);
  const l = parseLaunches(real.launches, now);
  assert.ok(l.length > 0 && l.every((x) => x.time > now - 36e5 && x.pad));
  assert.equal(parseLaunches(real.launches, now + 30 * 864e5).length, 0);
});

test("pictures become sheets and points in the right place", () => {
  const { sheet, at } = auroraSheet({ "Forecast Time": "2026-12-24T05:01:00Z", coordinates: [[0, 65, 50], [200, -70, 100], [359, 90, 3]] });
  assert.equal(at, Date.UTC(2026, 11, 24, 5, 1));
  assert.equal(sheet.values[(90 - 65) * 360 + 180], 127);
  assert.equal(sheet.values[(90 + 70) * 360 + 20], 255);
  const grey = new Uint8ClampedArray(128 * 32 * 4).fill(255);
  for (let i = 0; i < 128 * 32; i++) grey.fill(i % 128 < 96 ? 90 : 210, i * 4, i * 4 + 3);
  grey.fill(0, 0, 3);
  const clouds = cloudSheet(grey, 128, 32);
  assert.deepEqual([clouds.values[0], clouds.values[128 * 16 + 5]], [0, 0], "unseen and clear");
  assert.ok(clouds.values[128 * 16 + 120] > 200, "cold cloud");
  const p = new Uint8ClampedArray(10 * 10 * 4); p.set([200, 40, 0, 255], (2 * 10 + 7) * 4); p.set([255, 255, 255, 255], 0);
  assert.deepEqual(strikes(p, 10, 10, { west: -10, east: 10, north: 10, south: -10 }).map((s) => s.at), [[5, 5]]);
  assert.equal(strikes(p, 10, 10, { west: -10, east: 10, north: 10, south: -10 }, ([x]) => x < 0).length, 0);
});

test("one reading serves everybody, and the last good one stands in for a feed that is down", async () => {
  const held = new Map<string, unknown>(), shelf: Shelf = { get: async (k) => held.get(k), set: async (k, v) => held.set(k, v) };
  let asked = 0, down = false;
  const from = async () => { asked++; if (down) throw Error("down"); return Response.json(real.aircraft); };
  const first = await readPart("aircraft", now, shelf, from);
  assert.deepEqual([first!.reading.count, first!.reading.at, first!.seconds], [3, now, 240]);
  await readPart("aircraft", now + 1e5, shelf, from);
  assert.equal(asked, 1);
  down = true;
  assert.equal((await readPart("aircraft", now + 3e5, shelf, from))!.reading.at, now, "under its own time");
  await readPart("aircraft", now + 3.5e5, shelf, from);
  assert.equal(asked, 2, "a feed that failed is left alone for a while");
  assert.equal(await readPart("aircraft", now + 6e6, shelf, from), null, "too old to call the present");
  assert.ok(!isPart("toString") && !isPart("clouds"));
});
