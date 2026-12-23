// Compares the two brief models on real feed data. Costs money, so it runs only when named models are given.
//   VERCEL_OIDC_TOKEN in .env.local, then: npx tsx scripts/brief-eval.ts inputs | openai/gpt-6-luna | anthropic/claude-haiku-5.5
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { askGateway } from "../src/brief/make";
import { unpackZones } from "../src/planet/data";
import { type Fact, check, facts } from "../src/planet/engine/brief";
import { readCyclone, readQuake } from "../src/planet/engine/extras";
import { readFeeds } from "../src/planet/engine/feeds";
import type { History } from "../src/planet/engine/history";
import { People } from "../src/planet/engine/people";
import type { Extras } from "../src/planet/engine/types";
import { assess, drawZones } from "../src/planet/engine/world";

const [what] = process.argv.slice(2), out = "work/brief", file = (n: string) => new Uint8Array(gunzipSync(readFileSync(`public/data/${n}`)));
mkdirSync(out, { recursive: true });
const written = (known: Fact[]) => known.map((f) => JSON.stringify({ id: f.id, facts: f.text })).join("\n");
if (what === "inputs") {
  // Twenty inputs from one real reading: ten cuts through the week, twelve hours apart, then today with more and more of its leading events removed.
  const now = Date.now(), people = new People(file("people.bin.gz")), reports = drawZones((await readFeeds(now)).flatMap((f) => f.reports ?? []), unpackZones(file("nws-zones.bin.gz"))), extras: Extras = {}, histories: Record<string, History> = {};
  for (const r of assess(reports, extras, people).slice(0, 40).map((i) => i.reports[0])) try {
    if (r.source === "usgs") { const q = await readQuake(r.id); histories[r.key] = q.history; if (q.shake) extras[r.key] = { shake: q.shake }; } else if (r.hazard === "cyclone") extras[r.key] = { cyclone: await readCyclone(r) };
  } catch { /* Shorter facts. */ }
  const inputs: Fact[][] = [];
  for (let k = 0; inputs.length < 10; k++) { const t = now - k * 432e5, known = facts(assess(reports.filter((r) => r.start <= t), extras, people), histories, t); if (known.length) inputs.push(known); }
  const all = assess(reports, extras, people);
  for (let k = 1; inputs.length < 20; k++) inputs.push(facts(all.slice(k * 5), histories, now));
  writeFileSync(`${out}/inputs.json`, JSON.stringify(inputs));
  console.log(inputs.map((i) => `${new Set(i.map((f) => f.event)).size} events, ${i.length} records, ${written(i).length} characters`).join("\n"));
} else if (what) {
  const name = `${out}/${what.replace(/\W+/g, "-")}.json`;
  if (existsSync(name)) throw Error(`${name} exists; the calls were already paid for`);
  const inputs = JSON.parse(readFileSync(`${out}/inputs.json`, "utf8")) as Fact[][], rows = [];
  for (const known of inputs) {
    try { const r = await askGateway(process.env.VERCEL_OIDC_TOKEN!, what, written(known)); rows.push({ ...r, ...check(r.sentences, known) }); }
    catch (e) { rows.push({ failed: String(e) }); if (/40[123]/.test(String(e))) { console.log(String(e)); break; } }
    writeFileSync(name, JSON.stringify(rows, null, 1));
  }
  console.log(rows.length, "calls,", rows.filter((r) => "failed" in r).length, "failed");
}
