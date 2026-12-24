// Drives the built front page with the headers it is hosted with. Needs `npm run build:static` first.
//   npm run test:page [chromium] [webkit]
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { type Page, chromium, webkit } from "@playwright/test";
import { preview } from "vite";
import { parseAircraft, parseAsh, parseLaunches, parseSatellites } from "../src/planet/engine/live.js";

const out = "work/page";
mkdirSync(out, { recursive: true });
for (const file of ["console.html", "countries.geojson"]) assert.ok(!existsSync(`dist-static/${file}`), `${file} must not be published`);
const code = readdirSync("dist-static/assets").map((f) => readFileSync(`dist-static/assets/${f}`, "utf8")).join("");
assert.doesNotMatch(code, /EUROPE_WATCH|\/api\/session|\/Users\//, "nothing from the console may be published");
assert.doesNotMatch(code + readFileSync("dist-static/index.html", "utf8"), /OPENAI_API_KEY|ANTHROPIC_API_KEY|api\.openai|api\.anthropic|\bsk-[A-Za-z0-9_-]{16,}/, "no key, and no code that uses one, may reach the browser");

// The engines can run side by side, each on its own port.
const port = process.argv[2] === "webkit" ? 4312 : 4311, server = await preview({ mode: "static", preview: { host: "127.0.0.1", port, strictPort: true } }), base = `http://127.0.0.1:${port}/`;
const fixture = (name: string) => readFileSync(`tests/fixtures/${name}.json`, "utf8");
const FEEDS: [string, RegExp, string][] = [["USGS", /earthquake\.usgs\.gov\/earthquakes/, "usgs-summary"], ["GDACS", /gdacs\.org.*geteventlist/, "gdacs-events"], ["NWS", /api\.weather\.gov/, "nws-alerts"], ["ECCC", /api\.weather\.gc\.ca/, "eccc-alerts"]];
/** Answers each feed from its fixture, except the ones that are down. */
async function feeds(page: Page, down: string[]) {
  await page.unrouteAll();
  await page.route(/^https:/, (r) => r.abort());
  await page.route(/\/api\/live\//, (r) => { const layer = r.request().url().split("/").at(-1)!, data = PRESENT[layer]; return data ? r.fulfill({ json: { layer, at: Date.now(), count: data.length, data } }) : r.fulfill({ status: 503, body: "" }); });
  for (const [name, url, file] of FEEDS) await page.route(url, (r) => (down.includes(name) ? r.abort() : r.fulfill({ body: fixture(file), contentType: "application/json", headers: { "access-control-allow-origin": "*" } })));
}
const held = JSON.parse(readFileSync("tests/fixtures/live.json", "utf8")), PRESENT: Record<string, unknown[]> = { satellites: parseSatellites(held.satellites), aircraft: parseAircraft(held.aircraft), ash: parseAsh(held.ash, held.taken), launches: parseLaunches(held.launches, held.taken) };
const status = (page: Page, says: RegExp) => page.locator(".status").filter({ hasText: says }).waitFor({ timeout: 60000 });

/** What the scheduled job publishes, answered from here. `null` is a GitHub Pages that isn't there. */
const publish = (page: Page, files: Record<string, unknown> | null) => page.route(/^https:\/\/fortunexbt\.github\.io\//, (r) => { const f = files?.[new URL(r.request().url()).pathname.split("/").at(-1)!]; return f ? r.fulfill({ json: f, headers: { "access-control-allow-origin": "*" } }) : r.abort(); });
const own = JSON.parse(readFileSync("public/data/snapshot.json", "utf8"));
/** A warning over Buffalo that is in force whenever the test runs. */
const snow = () => {
  const all = JSON.parse(fixture("nws-alerts")), iso = (h: number) => new Date(Date.now() + h * 36e5).toISOString(), one = structuredClone(all.features[0]);
  one.geometry = { type: "Polygon", coordinates: [[[-79.5, 42.5], [-78, 42.5], [-78, 43.5], [-79.5, 43.5], [-79.5, 42.5]]] };
  Object.assign(one.properties, { id: "urn:oid:2.49.0.1.840.0.test", event: "Lake Effect Snow Warning", status: "Actual", severity: "Severe", sent: iso(-1), onset: iso(-0.5), ends: iso(9), references: [], areaDesc: "Northern Erie", geocode: { UGC: ["NYZ010"] }, parameters: { VTEC: ["/O.NEW.KBUF.LE.W.0009.2026.000000T0000Z-000000T0000Z/"] } });
  return JSON.stringify({ ...all, features: [one] });
};

const wanted = process.argv.slice(2);
try {
  for (const engine of [chromium, webkit].filter((e) => !wanted.length || wanted.includes(e.name()))) {
    const browser = await engine.launch(engine === chromium ? { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } : {});
    for (const [size, options] of [["desktop", { viewport: { width: 1440, height: 900 } }], ["phone", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true }]] as const) {
      const page = await (await browser.newContext({ ...options, reducedMotion: "reduce" })).newPage(), errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      // A feed taken down on purpose is reported by the browser itself; everything else is ours.
      page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|due to access control checks|net::ERR_FAILED/.test(m.text())) errors.push(m.text()); });
      // WebKit screenshots start with Playwright adding a style tag of its own, which the page's policy
      // refuses. That one refusal per screenshot is dropped; any other still fails the run.
      const shot = async (name: string) => {
        const before = errors.length;
        await page.screenshot({ path: `${out}/${engine.name()}-${size}-${name}.png`, caret: "initial" });
        const own = errors.findIndex((e, k) => k >= before && engine === webkit && e.startsWith("Refused to apply a stylesheet"));
        if (own >= 0) errors.splice(own, 1);
      };

      const said = { time: Date.now() - 72e5, by: "openai/gpt-6-luna", lines: [{ text: "A magnitude 5.8 earthquake struck <b>Turkey</b> on 19 December.", records: [{ id: "usgs:x", issuer: "USGS", url: "https://earthquake.usgs.gov/x" }, { id: "gdacs:x", issuer: "GDACS", url: "https://www.gdacs.org/x" }] }] };
      const brief = (body: unknown) => page.route(/\/api\/brief$/, (r) => (body ? r.fulfill({ json: body }) : r.fallback()));
      await feeds(page, []);
      await brief(said);
      await page.goto(base);
      await page.locator(".slip h2").waitFor();
      await status(page, /^Live, read .* ago\.$/);
      assert.equal(await page.locator(".broken").count(), 0, "WebGL2 must start");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "no sideways scroll");
      await shot("live");

      const words = await page.evaluate(() => document.body.innerText.split(/\s+/).filter(Boolean).length);
      assert.ok(words <= 90, `the resting page is ${words} words`);
      assert.equal(await page.locator(".brief, .funnel, .wire footer").count(), 0, "long text waits until it is asked for");
      await page.getByRole("button", { name: "The brief" }).click();
      assert.match(await page.locator(".brief").innerText(), /struck <b>Turkey<\/b> on 19 December\. USGS\s?GDACS\s+GPT-6 Luna, a small model, wrote this 2 h ago/, "sentences are plain text");
      assert.equal(await page.locator(".brief a").first().getAttribute("href"), "https://earthquake.usgs.gov/x");
      await page.keyboard.press("Escape");
      assert.equal(await page.locator(".brief").count(), 0, "Escape closes it");

      const layers = page.locator(".layers"), layer = (name: string) => layers.locator("button", { hasText: name });
      await page.getByRole("button", { name: "Layers" }).click();
      await layer("Satellites").filter({ hasText: "3 of the brightest" }).waitFor();
      await layer("Ships").filter({ hasText: "The source did not answer." }).waitFor();
      await layer("Clouds").filter({ hasText: "The source did not answer." }).waitFor();
      assert.equal(await layers.locator("[aria-pressed=true]").count(), 9, "every layer starts on");
      await layer("Satellites").click();
      assert.equal(await layer("Satellites").getAttribute("aria-pressed"), "false");
      await shot("layers");
      await page.locator(".drum").focus();
      await page.keyboard.press("ArrowUp");
      await page.getByText("These show the present, so they wait until the clock is back at now.").waitFor();
      await page.getByRole("button", { name: "Back to now" }).click();
      await page.keyboard.press("Escape");

      // A first visit, untouched and with motion on: the page opens on now and stays there. Going back in time moves nothing in the list.
      const fresh = await (await browser.newContext(options)).newPage();
      // With motion on, software WebGL repaints without pause and starves the page. This visit is about the text, so nothing is drawn.
      await fresh.addInitScript(() => { const gl = WebGL2RenderingContext.prototype; gl.drawArrays = gl.drawElements = gl.drawArraysInstanced = gl.drawElementsInstanced = () => {}; });
      // The clock stands at the moment of the page's own copy, so what is still to come does not depend on the day the test runs.
      await fresh.clock.setFixedTime(JSON.parse(readFileSync("public/data/snapshot.json", "utf8")).taken);
      await feeds(fresh, FEEDS.map(([name]) => name));
      await fresh.route(/\/api\/brief$/, (r) => r.fulfill({ json: said }));
      await fresh.goto(base);
      await status(fresh, /^No feed answered/);
      await fresh.waitForTimeout(1500);
      assert.equal(await fresh.locator(".time button", { hasText: "Back to now" }).count(), 0, "the clock moves only when somebody moves it");
      await fresh.getByRole("button", { name: /^All \d+ events/ }).click();
      // The magnitude follows the clock, so only the places are compared.
      const order = async () => (await fresh.locator(".wire ol strong").allInnerTexts()).map((t) => t.replace(/^Magnitude [\d.]+/, "")), now = await order();
      assert.equal(await fresh.locator(".wire ol .later").count(), 0);
      await fresh.locator(".drum").focus();
      for (let day = 0; day < 5; day++) await fresh.keyboard.press("ArrowUp");
      await fresh.locator(".wire ol .later").first().waitFor({ timeout: 5000 });
      assert.deepEqual(await order(), now, "the clock dims events and never reorders them");
      await fresh.context().close();

      await feeds(page, ["GDACS"]);
      await brief({ ...said, by: null, lines: [{ text: "Magnitude 5.8, Turkey.", records: [{ id: "x", issuer: "USGS", url: "javascript:alert(1)" }] }] });
      await page.goto(base);
      await status(page, /GDACS did not answer\./);
      assert.equal(await page.getByRole("button", { name: "The brief" }).count(), 0, "a brief with a bad link is not shown");
      await feeds(page, FEEDS.map(([name]) => name));
      await page.route(/\/api\/brief$/, (r) => r.fulfill({ status: 500, body: "" }));
      await page.goto(`${base}?hours=168`);
      await status(page, /No feed answered\. Copy from \d+ \w+ \d{4}/);
      assert.equal(await page.locator(".wire ol li").count(), 5, "the dated copy still lists events");
      assert.equal(await page.getByRole("button", { name: "The brief" }).count(), 0, "a brief that fails leaves the rest of the page");
      await shot("down");

      await page.getByRole("button", { name: "Details" }).click();
      const funnel = page.locator(".funnel");
      await funnel.focus();
      await page.keyboard.press("Home");
      assert.match(await page.locator(".age").innerText(), /after the shaking, no agency had published/);
      await page.locator(".today").waitFor();
      await page.getByRole("button", { name: "Now", exact: true }).click();
      assert.match(await page.locator(".age").innerText(), /^The number now/);
      await page.locator(".slip .shut").click();
      await page.locator(".funnel").waitFor({ state: "detached" });
      const first = await page.locator(".slip h2").innerText();
      await page.locator(".wire ol button").nth(1).click();
      assert.notEqual(await page.locator(".slip h2").innerText(), first, "choosing an event opens it");
      await page.getByRole("button", { name: "Flat map" }).click();
      await shot("map");
      await page.getByRole("button", { name: "Globe", exact: true }).click();
      await page.getByRole("button", { name: /^All \d+ events/ }).click();
      assert.ok((await page.locator(".wire ol li").count()) > 5, "all of them are there");
      await page.locator(".wire ol button", { hasText: /^Cyclone/ }).first().click();
      await page.waitForTimeout(1500);
      await shot("storm");

      // Places. The answer is worked out in the browser, and nothing that leaves it says which town was asked about.
      const town = await (await browser.newContext({ ...options, reducedMotion: "reduce", geolocation: { longitude: 139.7512, latitude: 35.6861 }, permissions: ["geolocation"] })).newPage(), sent: string[] = [];
      const locates = () => town.evaluate(() => (window as any).__located as number);
      await town.addInitScript(() => { const ask = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation); (window as any).__located = 0; navigator.geolocation.getCurrentPosition = (...a) => { (window as any).__located++; ask(...a); }; });
      town.on("pageerror", (e) => errors.push(e.message));
      await feeds(town, []);
      await town.route(/api\.weather\.gov/, (r) => r.fulfill({ body: snow(), contentType: "application/json", headers: { "access-control-allow-origin": "*" } }));
      const minute = (days: number) => Math.round((Date.now() - days * 864e5) / 6e4);
      await publish(town, { "snapshot.json": { ...own, taken: Date.now() - 20 * 6e4 }, "quakes.json": { taken: Date.now(), quakes: [[minute(40), 58, 30, 13990, 3580, "us40"], [minute(90), 61, 30, 13990, 3580, "us90"]] } });
      let hold = () => {};
      const held = new Promise<void>((go) => { hold = go; });
      await town.route(/earthquake\.usgs\.gov\/earthquakes/, async (r) => { await held; return r.fulfill({ body: fixture("usgs-summary"), contentType: "application/json", headers: { "access-control-allow-origin": "*" } }); });
      await town.goto(base);
      await status(town, /^Copy from 20 min ago, reading the live feeds\.$/);
      hold();
      await status(town, /^Live/);
      const panel = town.locator(".places"), search = panel.locator("input");
      await town.getByRole("button", { name: "Your town" }).click();
      assert.equal(await town.locator("a[href$='/support']").count(), 0, "no word about support before there is an answer");
      await search.fill("zzqq");
      await panel.getByText("No town of 15,000 people or more by that name.").waitFor();
      town.on("request", (r) => sent.push(`${r.url()} ${r.postData() ?? ""}`));
      await search.fill("buffalo, ny");
      await panel.locator(".found button", { hasText: "Buffalo, New York" }).waitFor();
      await search.press("Enter");
      const buffalo = panel.locator(".place", { hasText: "Buffalo, New York" });
      assert.match(await buffalo.innerText(), /Lake effect snow warning until \d+ \w+, \d\d:\d\d UTC, for another 9 h\. Rated severe by NWS, issued 60 min ago\. NWS/);
      assert.equal(await buffalo.getByRole("link", { name: "NWS" }).getAttribute("href"), "https://api.weather.gov/alerts/urn:oid:2.49.0.1.840.0.test");
      assert.equal(await buffalo.getByRole("link", { name: "Follow this place" }).getAttribute("href"), "https://fortunexbt.github.io/world-watch/us-ny.xml");
      assert.equal(await panel.locator("a[href='https://fortunexbt.com/support']").count(), 1);
      await search.fill("tokyo");
      await panel.locator(".found button").first().click();
      const tokyo = panel.locator(".place", { hasText: "Tokyo, Japan" });
      assert.match(await tokyo.innerText(), /Nothing is reaching it now\.\s+The last thing that did: magnitude 5\.8, \d+ km northeast, 40 days ago\. Moderate shaking here, about intensity V by my estimate\. USGS\s+2 earthquakes of magnitude 4\.5 or more reached it in the past year\./);
      assert.match(await panel.locator("footer").innerText(), /^Watches and advisories aren't read, only warnings\. Local weather warnings are read for the US and Canada only\. Not a warning service\./);
      await town.waitForFunction(() => location.hash === "#place:139.69,35.69");
      assert.equal(await town.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "no sideways scroll with places open");
      await town.screenshot({ path: `${out}/${engine.name()}-${size}-places.png`, caret: "initial" });
      assert.equal(await locates(), 0, "the position is asked for only when the button is pressed");
      await panel.getByRole("button", { name: "Use my position" }).click();
      await panel.locator(".place", { hasText: "Near Tokyo, Japan" }).waitFor();
      assert.equal(await locates(), 1);
      await town.waitForFunction(() => location.hash === "#place:139.69,35.69", null, { timeout: 5000 });
      assert.doesNotMatch(sent.join("\n"), /139\.|35\.6|42\.8|-78\.|tokyo|buffalo|us-ny|jp\.xml/i, "nothing that leaves the browser says which town");
      await panel.locator(".place", { hasText: "Near Tokyo" }).getByRole("button", { name: "Remove" }).click();
      await town.locator(".drum").focus();
      await town.keyboard.press("ArrowUp");
      await panel.getByText("The answers are about now, so they wait until the clock is back at now.").waitFor();
      assert.equal(await panel.locator(".place", { hasText: "reaching it now" }).count(), 0);
      await town.getByRole("button", { name: "Back to now" }).click();
      // Coming back, the resting page says it in a few words. The one with something to say goes first.
      await town.goto("about:blank");
      await town.goto(base);
      await town.getByRole("button", { name: "Buffalo and 1 more: lake effect snow warning" }).waitFor({ timeout: 60000 });
      const rest = await town.evaluate(() => document.body.innerText.split(/\s+/).filter(Boolean).length);
      assert.ok(rest <= 90, `the resting page is ${rest} words with a place`);
      if (size === "phone") {
        // Choosing from far down the list must leave the planet centred where the page shows it.
        await town.getByRole("button", { name: /^All \d+ events/ }).click();
        await town.locator(".wire ol button").last().click();
        await town.waitForFunction(() => { const v = (window as any).__stage.planet.view, h = document.querySelector(".hole")!.getBoundingClientRect(); return scrollY === 0 && Math.abs(v.shift[1] - (h.top + h.height / 2 - v.height / 2)) < 2; }, null, { timeout: 8000 });
      }
      // A shared address shows its place without keeping it, and takes no name from the sender.
      await town.goto("about:blank");
      await town.goto(`${base}#place:2.35,48.85`);
      await panel.locator(".place", { hasText: "Paris, France" }).getByRole("button", { name: "Keep" }).waitFor({ timeout: 60000 });
      assert.equal(await town.evaluate(() => JSON.parse(localStorage.getItem("world-watch-places")!).length), 2);
      // Without the published files, the page says less and nothing false. An event newer than the stored copy opens once the feeds answer.
      await publish(town, null);
      const summary = JSON.parse(fixture("usgs-summary")), [late] = summary.features;
      Object.assign(late.properties, { time: Date.now() - 72e5, updated: Date.now() - 36e5 });
      await town.route(/earthquake\.usgs\.gov\/earthquakes/, (r) => r.fulfill({ json: summary, headers: { "access-control-allow-origin": "*" } }));
      await town.goto("about:blank");
      await town.goto(`${base}#usgs:${late.id}`);
      await town.waitForFunction((id) => location.hash === `#usgs:${id}` && (window as any).__stage?.focus?.id === `usgs:${id}`, late.id, { timeout: 60000 });
      await town.goto("about:blank");
      await town.goto(`${base}#usgs:us0000gone`);
      await town.getByText("The linked event isn't in the lists now.").waitFor({ timeout: 60000 });
      assert.equal(await town.getByRole("link", { name: "USGS record" }).getAttribute("href"), "https://earthquake.usgs.gov/earthquakes/eventpage/us0000gone");
      await town.getByRole("link", { name: "USGS record" }).click({ trial: true });
      // A link pasted into the open page is followed too.
      await town.evaluate((id) => { location.hash = `usgs:${id}`; }, late.id);
      await town.waitForFunction((id) => (window as any).__stage.focus?.id === `usgs:${id}`, late.id, { timeout: 5000 });
      assert.equal(await town.getByText("The linked event isn't in the lists now.").count(), 0);
      await town.context().close();
      // The same answer in text where there is no WebGL2.
      const plainly = await (await browser.newContext(options)).newPage();
      await plainly.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext as any; HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...a: unknown[]) { return kind === "webgl2" ? null : get.call(this, kind, ...a); } as any; });
      await feeds(plainly, []);
      await plainly.goto(`${base}#place:2.35,48.85`);
      await plainly.locator(".place", { hasText: "Paris, France" }).getByText("Nothing is reaching it now.").waitFor({ timeout: 60000 });
      await plainly.getByText("This browser has no WebGL2").waitFor();
      await plainly.context().close();

      // The local edition's page is the same build. Its server says so in the brief, and then the questions appear.
      assert.equal(await page.locator(".ask").count(), 0, "the hosted page takes no questions");
      await brief({ ...said, by: "small-model", local: { model: "small-model", dropped: [{ text: "Nine people died.", why: "number: 9 people" }] } });
      await page.route(/\/api\/ask$/, (r) => {
        assert.deepEqual(r.request().postDataJSON().kind, "question");
        return r.fulfill({ json: { by: "small-model", lines: said.lines, dropped: [] } });
      });
      await page.goto(base);
      await page.getByRole("button", { name: "The brief" }).click();
      await page.locator(".ask input").fill("Where was it?");
      await page.locator(".ask form button").click();
      await page.locator(".ask cite a").first().waitFor();
      await page.locator(".brief details summary").first().click();
      assert.match(await page.locator(".brief").first().innerText(), /small-model, running on this computer, wrote this[\s\S]*1 sentence dropped by the check[\s\S]*Reason: number: 9 people\./);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "no sideways scroll with the questions open");
      await page.locator(".brief").first().scrollIntoViewIfNeeded();
      await shot("local");
      assert.deepEqual(errors, []);
      console.log(`${engine.name()} ${size}: passed`);
      await page.context().close();
    }
    await browser.close();
  }
} finally {
  await server.close();
}
