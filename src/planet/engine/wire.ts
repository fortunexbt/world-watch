import { type History, type Level, LEVELS, asKnown, lossAt } from "./history.js";
import { km } from "./geo.js";
import { ROMAN } from "./shaking.js";
import { AGES, KIND_NAME, type Trust, ageBand, kindOf, movedAtLeast, range, size } from "./trust.js";
import type { Group } from "./fuse.js";
import type { Hazard, Report } from "./types.js";
import type { Incident } from "./world.js";

/** Every sentence on the page about an event comes from here, built from issuers' fields and counts. */

export const REGION: Record<string, string> = Object.fromEntries(
  ("US-AL Alabama|US-AK Alaska|US-AZ Arizona|US-AR Arkansas|US-CA California|US-CO Colorado|US-CT Connecticut|US-DE Delaware|US-DC Washington, D.C.|US-FL Florida|US-GA Georgia|US-HI Hawaii|US-ID Idaho|US-IL Illinois|US-IN Indiana|US-IA Iowa|US-KS Kansas|US-KY Kentucky|US-LA Louisiana|US-ME Maine|US-MD Maryland|US-MA Massachusetts|US-MI Michigan|US-MN Minnesota|US-MS Mississippi|US-MO Missouri|US-MT Montana|US-NE Nebraska|US-NV Nevada|US-NH New Hampshire|US-NJ New Jersey|US-NM New Mexico|US-NY New York|US-NC North Carolina|US-ND North Dakota|US-OH Ohio|US-OK Oklahoma|US-OR Oregon|US-PA Pennsylvania|US-RI Rhode Island|US-SC South Carolina|US-SD South Dakota|US-TN Tennessee|US-TX Texas|US-UT Utah|US-VT Vermont|US-VA Virginia|US-WA Washington|US-WV West Virginia|US-WI Wisconsin|US-WY Wyoming|US-PR Puerto Rico|US-GU Guam|US-AS American Samoa|US-VI U.S. Virgin Islands|US-MP Northern Mariana Islands|" +
    "CA-AB Alberta|CA-BC British Columbia|CA-MB Manitoba|CA-NB New Brunswick|CA-NL Newfoundland and Labrador|CA-NS Nova Scotia|CA-NT Northwest Territories|CA-NU Nunavut|CA-ON Ontario|CA-PE Prince Edward Island|CA-QC Quebec|CA-SK Saskatchewan|CA-YT Yukon").split("|").map((r) => [r.slice(0, 5), r.slice(6)]),
);
export const listing = (items: string[], most = 3) => {
  const v = items.length > most + 1 ? [...items.slice(0, most), `${items.length - most} more`] : items;
  return v.length < 2 ? (v[0] ?? "") : `${v.slice(0, -1).join(", ")} and ${v.at(-1)}`;
};
const tidy = (n: number) => { const p = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1); return Math.round(n / p) * p; };
/** Two significant figures; the estimates are not better than that. */
export function people(n: number) {
  if (n < 50) return "almost nobody";
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} billion people`;
  if (n >= 995000) return `${tidy(n) / 1e6} million people`.replace(/^(\d+)\.0 /, "$1 ");
  return `${tidy(n).toLocaleString("en")} people`;
}
const about = (n: number) => (n < 50 ? "Almost nobody" : `About ${people(n)}`);
const COMPASS: Record<string, string> = { N: "north", S: "south", E: "east", W: "west" };
export const spell = (place: string) =>
  place.replace(/^(\d+) km ([NSEW]{1,3}) of /, (_, d, c: string) => `${d} km ${[...c].map((l) => COMPASS[l]).join("-").replace(/^(north|south)-(east|west)$/, "$1$2").replace(/-(north|south)-(east|west)$/, "-$1$2")} of `);

const NOUN: Record<Hazard, string> = { earthquake: "Earthquake", cyclone: "Cyclone", flood: "Flood", volcano: "Eruption", wildfire: "Wildfire", drought: "Drought", storm: "Storm", winter: "Winter storm", wind: "Wind", heat: "Heat", cold: "Cold" };
const regions = (g: Group) => {
  const count = new Map<string, number>();
  for (const r of g.reports) for (const c of r.affected ?? []) if (REGION[c]) count.set(c, (count.get(c) ?? 0) + (r.zones?.length || 1));
  return [...count].sort((a, b) => b[1] - a[1]).map(([c]) => REGION[c]);
};
const countries = (place: string) => place.split(/,\s*/).filter(Boolean);

export function headline(g: Group): string {
  const [r] = g.reports;
  if (g.hazard === "earthquake") return `Magnitude ${r.magnitude!.toFixed(1)}, ${spell(r.place || "place not given")}`;
  if (r.source === "gdacs") {
    const where = listing(countries(r.place), 2);
    if (g.hazard === "cyclone") return `Cyclone ${(r.name ?? "unnamed").replace(/-\d+$/, "").toLowerCase().replace(/^./, (c) => c.toUpperCase())}${where ? `, ${where}` : " at sea"}`;
    return `${NOUN[g.hazard]}${where ? ` in ${where}` : ""}`;
  }
  const kinds = [...g.reports.reduce((m, x) => m.set(x.title.toLowerCase().replace(/ warning$/, ""), (m.get(x.title.toLowerCase().replace(/ warning$/, "")) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const what = listing(kinds.slice(0, 2)), where = listing(regions(g), 2);
  return `${what[0].toUpperCase()}${what.slice(1)} warning${g.reports.length > 1 ? "s" : ""}${where ? ` in ${where}` : ""}`;
}

/** The few words an event gets while it is one of several: where, then what. */
export function short(g: Group): { where: string; what: string } {
  const [r] = g.reports, far = /^(\d+) km [NSEW]{1,3} of (.+)$/.exec(r.place);
  if (g.hazard === "earthquake") return { where: far && +far[1] <= 100 ? `Near ${far[2]}` : spell(r.place || "Place not given").replace(/^./, (c) => c.toUpperCase()), what: `Magnitude ${r.magnitude!.toFixed(1)}` };
  const where = listing(r.source === "gdacs" ? countries(r.place) : regions(g), 1);
  if (g.hazard === "cyclone") return { where: headline(g).split(",")[0], what: where || "At sea" };
  return { where: where || headline(g), what: NOUN[g.hazard] };
}

/** One line on who is affected. States the count's nature every time: estimated, warned, or nearby. */
export function reachLine(i: Incident): string {
  const e = i.exposure;
  if (!e) return i.reports[0].areaKm2 ? `${tidy(i.reports[0].areaKm2).toLocaleString("en")} km² affected, by GDACS. No count of people.` : "No outline to count people in.";
  const total = e.bands.reduce((s, b) => s + b.people, 0);
  if (e.method === "shaking") {
    const strong = [...e.bands].reverse().find((b) => b.people >= 500);
    if (!strong) return "Nobody we can count was in strong shaking.";
    const above = e.bands.slice(e.bands.indexOf(strong)).reduce((s, b) => s + b.people, 0);
    return `About ${people(above)} in shaking of intensity ${strong.label.replace(" and above", "")} or more.`;
  }
  if (e.method === "wind") return total >= 50 ? `About ${people(total)} inside winds of 60 km/h or more, forecast track included.` : "Almost nobody inside its winds so far.";
  if (e.method === "warned area") return `${about(total)} inside the warned area.`;
  return `${about(total)} ${e.bands[0].label}.`;
}

const AGENCY: Record<string, string> = { us: "USGS", pt: "Pacific Tsunami Warning Center", at: "National Tsunami Warning Center", ak: "Alaska Earthquake Center", ci: "Southern California network", nc: "Northern California network", hv: "Hawaiian Volcano Observatory", pr: "Puerto Rico network", uw: "Pacific Northwest network", nn: "Nevada network", uu: "Utah network" };
export const agency = (code: string) => AGENCY[code] ?? `${code.toUpperCase()} network`;
export function since(ms: number) {
  const m = Math.max(0, ms) / 60000;
  if (m < 1) return "under a minute";
  if (m < 90) return `${Math.round(m)} min`;
  if (m < 2880) return `${Math.round(m / 60)} h`;
  return `${Math.round(m / 1440)} days`;
}

export interface Take { time: number; who: string; text: string; kind: "first" | "change" | "same" }
/** The event as a wire desk would file it: a first take, then each correction. */
export function takes(h: History): Take[] {
  const out: Take[] = [], moments = [...h.origins.map((o) => o.time), ...h.shakes.map((s) => s.time), ...h.losses.map((l) => l.time)].sort((a, b) => a - b);
  let number = "", shaking = "", loss = "";
  const spoken = new Map<string, string>();
  let quiet = 0;
  for (const time of [...new Set(moments)]) {
    const before = out.length;
    for (const o of h.origins.filter((x) => x.time === time)) {
      const depth = o.depth === null ? "" : `, ${Math.round(o.depth)} km deep`, says = `${o.magnitude.toFixed(1)}${depth}`;
      if (spoken.get(o.code) === says) continue;
      const again = spoken.has(o.code);
      spoken.set(o.code, says);
      const text = `Magnitude ${says}`;
      out.push({ time, who: agency(o.source), text, kind: again ? "change" : "first" });
      number = text;
    }
    const s = asKnown(h.shakes, time);
    if (s) {
      const peak = ROMAN[Math.min(10, Math.max(1, Math.round(s.mmi)))];
      if (peak !== shaking) out.push({ time, who: agency(s.source), text: `Strongest shaking mapped at intensity ${peak}`, kind: shaking ? "change" : "first" });
      shaking = peak;
    }
    const l = lossAt(h.losses, time);
    if (l && l.level !== loss) { out.push({ time, who: "USGS PAGER", text: `Loss alert ${l.level}`, kind: loss ? "change" : "first" }); loss = l.level; }
    if (out.length === before) quiet++;
  }
  if (quiet && number) out.push({ time: moments.at(-1)!, who: "", text: `${quiet} reissue${quiet > 1 ? "s" : ""} with the same numbers`, kind: "same" });
  return out;
}

export interface Reading { minutes: number; magnitude: number | null; type: string; who: string; loss: Level | null; at: [number, number] | null; depth: number | null; mmi: number | null }
/** The numbers a reader would have found at this age. */
export function reading(h: History, minutes: number): Reading {
  const t = h.origin + minutes * 60000, o = asKnown(h.origins, t), s = asKnown(h.shakes, t);
  return { minutes, magnitude: o?.magnitude ?? null, type: o?.type ?? "", who: o ? agency(o.source) : "", loss: lossAt(h.losses, t)?.level ?? null, at: o?.at ?? null, depth: o?.depth ?? null, mmi: s?.mmi ?? null };
}

const ENOUGH = 20;
export function trustLines(trust: Trust, r: Reading): { magnitude: string; place: string; loss: string } {
  const band = ageBand(r.minutes), when = AGES[band].label;
  if (r.magnitude === null) return { magnitude: "Nobody had published a number yet.", place: "", loss: "" };
  const kind = kindOf(r.type), moves = trust.magnitude[kind][band], n = size(moves), shift = trust.shift[kind][band];
  let magnitude = `Only ${n} past ${KIND_NAME[kind]} to compare with at this age, too few to say how far it may move.`;
  if (n >= ENOUGH) {
    const one = movedAtLeast(moves, 1), three = movedAtLeast(moves, 3);
    magnitude = `Of ${n.toLocaleString("en")} past ${KIND_NAME[kind]} ${when}, ${one ? `${one.toLocaleString("en")} later moved` : "none later moved"}${one ? (three ? `, ${three.toLocaleString("en")} of them by 0.3 or more` : ", none by 0.3 or more") : ""}.`;
  }
  let loss = "";
  if (r.loss) {
    const row = trust.loss[band][LEVELS.indexOf(r.loss)], total = row.reduce((s, v) => s + v, 0), at = LEVELS.indexOf(r.loss);
    const lower = row.slice(0, at).reduce((s, v) => s + v, 0), higher = row.slice(at + 1).reduce((s, v) => s + v, 0);
    loss = total >= ENOUGH ? `Of ${total.toLocaleString("en")} past ${r.loss} alerts at this age, ${row[at].toLocaleString("en")} stayed ${r.loss}, ${lower} ended lower and ${higher} higher.` : `Only ${total} past ${r.loss} alert${total === 1 ? "" : "s"} at this age, too few to say if it will hold.`;
  }
  return { magnitude, place: shift && shift[2] >= ENOUGH ? `Nine in ten epicentres stayed within ${shift[1]} km.` : "", loss };
}
/** The range nine in ten past numbers of this kind and age ended in, or null with too few to say. */
export function likely(trust: Trust, r: Reading): [number, number] | null {
  if (r.magnitude === null) return null;
  const m = trust.magnitude[kindOf(r.type)][ageBand(r.minutes)];
  if (size(m) < ENOUGH) return null;
  const [lo, hi] = range(m, 0.9);
  return [r.magnitude + lo / 10, r.magnitude + hi / 10];
}

/** Where the agencies' accounts differ by more than rounding. */
export function disagreements(i: Incident, h?: History): string[] {
  const out: string[] = [], u = i.reports.find((r) => r.source === "usgs"), g = i.reports.find((r) => r.source === "gdacs");
  if (u && g && i.hazard === "earthquake") {
    if (Math.abs(u.magnitude! - g.magnitude!) >= 0.05) out.push(`GDACS still carries magnitude ${g.magnitude!.toFixed(1)}. USGS has ${u.magnitude!.toFixed(1)}.`);
    if (u.depth !== undefined && g.depth !== undefined && Math.abs(u.depth - g.depth) >= 5) out.push(`GDACS puts it ${Math.round(g.depth)} km deep, USGS ${Math.round(u.depth)} km.`);
    const apart = km(u.at!, g.at!);
    if (apart >= 5) out.push(`Their epicentres are ${Math.round(apart)} km apart.`);
    if (u.step !== null && g.step !== null && u.step !== g.step) out.push(`GDACS rates it ${g.level}. ${u.level!.replace("PAGER", "USGS PAGER says")}.`);
  }
  if (i.extra?.shake?.pager && i.rough) {
    const strong = (e: Incident["rough"]) => e!.bands.slice(2).reduce((t, b) => t + b.people, 0), theirs = strong(i.exposure), mine = strong(i.rough);
    if (Math.max(mine, theirs) >= 1000 && Math.max(mine, theirs) > 2 * Math.min(mine, theirs)) out.push(`USGS counts ${people(theirs)} at intensity VII or more. My estimate from distance alone says ${people(mine)}, so treat it as rough where no USGS count exists.`);
  }
  if (h) {
    const settled = asKnown(h.origins, Infinity);
    for (const source of ["pt", "at"]) {
      const o = h.origins.find((x) => x.source === source);
      if (o && settled && Math.abs(o.magnitude - settled.magnitude) >= 0.05) out.push(`${agency(source)} said ${o.magnitude.toFixed(1)} after ${since(o.time - h.origin)}, ${Math.abs(o.magnitude - settled.magnitude).toFixed(1)} ${o.magnitude > settled.magnitude ? "above" : "below"} today's number.`);
    }
  }
  return out;
}

/** The score written out with this event's own numbers. */
export function formula(i: Incident): string {
  const w = i.score.weighted;
  return `log₁₀(1 + ${w >= 100 ? Math.round(w).toLocaleString("en") : w.toFixed(1)}) + ${i.score.step} = ${i.score.value.toFixed(2)}`;
}
export const issuers = (g: Group) => [...new Set(g.reports.map((r: Report) => r.source))];
