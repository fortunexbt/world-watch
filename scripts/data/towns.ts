// Builds the list a visitor finds their town in, from the GeoNames extract in src/shared/gazetteer.json.
//   npx tsx scripts/data/towns.ts
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { km } from "../../src/planet/engine/geo";
import { People } from "../../src/planet/engine/people";
import { fold } from "../../src/planet/engine/towns";

const read = (name: string) => JSON.parse(readFileSync(name, "utf8"));
const people = new People(new Uint8Array(gunzipSync(readFileSync("public/data/people.bin.gz"))));
const cities: [string, string, number, number, number][] = read("public/data/cities.json");
/** GeoNames numbers the provinces that everybody else writes with letters. */
const PROVINCE: Record<string, string> = { "01": "AB", "02": "BC", "03": "MB", "04": "NB", "05": "NL", "07": "NS", "08": "ON", "09": "PE", "10": "QC", "11": "SK", "12": "YT", "13": "NT", "14": "NU" };
/** This many of the largest towns are found under every spelling GeoNames has. The rest are found by their name, and by their name in the script their country writes. */
const WELL_KNOWN = 1000;
const WRITES = Object.entries({ Cyrillic: "RU UA BY BG RS MK KZ KG TJ MN", Han: "CN TW HK MO JP", Hangul: "KR KP", Greek: "GR CY", Hebrew: "IL", Arabic: "SA EG IQ SY JO LB YE OM AE QA BH KW LY TN DZ MA SD PS IR AF PK", Thai: "TH", Devanagari: "IN NP", Bengali: "BD", Georgian: "GE", Armenian: "AM", Ethiopic: "ET ER", Myanmar: "MM", Khmer: "KH", Lao: "LA", Sinhala: "LK" });
const own = (country: string) => { const script = WRITES.find(([, c]) => c.includes(country))?.[0]; return script ? new RegExp(`^[\\p{Script=${script}}\\P{L}]+$`, "u") : null; };

const rows = (read("src/shared/gazetteer.json") as string[]).map((line) => {
  const [, name, country, admin, lat, lon, others] = line.split("|"), at: [number, number] = [+(+lon).toFixed(2), +(+lat).toFixed(2)];
  const code = country === "US" ? `US-${admin}` : country === "CA" ? `CA-${PROVINCE[admin]}` : country;
  const city = cities.find((c) => Math.abs(c[3] - at[1]) < 0.3 && fold(c[0]) === fold(name) && km([c[2], c[3]], at) < 30);
  // A suburb stands among its city's people, so the grid alone would rank it with the city.
  return { name, code, at, country, others: others.split(","), size: city ? city[4] * 1000 : Math.min(3e5, people.rings(at, [6])[0]) / 2 };
}).sort((a, b) => b.size - a.size);

/** A smaller town of the same name in the same country or state is told apart by the largest town within 60 km, or the nearest. */
const largest = new Map<string, number>(), twin = (r: (typeof rows)[number], i: number) => {
  const key = `${fold(r.name)}|${r.code}`;
  if (!largest.has(key)) { largest.set(key, i); return ""; }
  const others = rows.filter((o) => fold(o.name) !== fold(r.name) && Math.abs(o.at[1] - r.at[1]) < 5);
  return `|${(others.find((o) => km(o.at, r.at) < 60) ?? others.reduce((a, b) => (km(b.at, r.at) < km(a.at, r.at) ? b : a))).name}`;
};
const text = rows.map((r, i) => {
  const folded = fold(r.name), keys = new Set([folded]), script = own(r.country);
  for (const o of i < WELL_KNOWN ? r.others : r.others.filter((x) => script?.test(x)).slice(0, 2)) {
    // Airport codes and spellings that only add a word to the name find nothing a reader would type.
    if (!o || /^[A-Z]{3}$/.test(o)) continue;
    const k = fold(o);
    if (k && ![...keys].some((x) => k.startsWith(`${x} `))) keys.add(k);
  }
  return `${r.name}|${r.code}|${r.at.join("|")}${twin(r, i)}${folded === r.name.toLowerCase() ? "" : `\t${folded}`}${[...keys].slice(1).map((k) => `\v${k}`).join("")}\n`;
}).join("");
const packed = gzipSync(text, { level: 9 });
writeFileSync("public/data/towns.txt.gz", packed);
console.log({ towns: rows.length, regions: new Set(rows.map((r) => r.code)).size, kilobytes: Math.round(text.length / 1024), packed: Math.round(packed.length / 1024) });
