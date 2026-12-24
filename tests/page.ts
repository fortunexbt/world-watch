// Drives the built front page with the headers it is hosted with. Needs `npm run build:static` first.
//   npm run test:page [chromium] [webkit]
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { type Page, chromium, webkit } from "@playwright/test";
import { preview } from "vite";

const out = "work/page";
mkdirSync(out, { recursive: true });
for (const file of ["console.html", "countries.geojson"]) assert.ok(!existsSync(`dist-static/${file}`), `${file} must not be published`);
const code = readdirSync("dist-static/assets").map((f) => readFileSync(`dist-static/assets/${f}`, "utf8")).join("");
assert.doesNotMatch(code, /EUROPE_WATCH|\/api\/session|\/Users\//, "nothing from the console may be published");
assert.doesNotMatch(code + readFileSync("dist-static/index.html", "utf8"), /OPENAI_API_KEY|ANTHROPIC_API_KEY|api\.openai|api\.anthropic|\bsk-[A-Za-z0-9_-]{16,}/, "no key, and no code that uses one, may reach the browser");

const server = await preview({ mode: "static", preview: { host: "127.0.0.1", port: 4311, strictPort: true } }), base = "http://127.0.0.1:4311/";
const fixture = (name: string) => readFileSync(`tests/fixtures/${name}.json`, "utf8");
const FEEDS: [string, RegExp, string][] = [["USGS", /earthquake\.usgs\.gov\/earthquakes/, "usgs-summary"], ["GDACS", /gdacs\.org.*geteventlist/, "gdacs-events"], ["NWS", /api\.weather\.gov/, "nws-alerts"], ["ECCC", /api\.weather\.gc\.ca/, "eccc-alerts"]];
/** Answers each feed from its fixture, except the ones that are down. */
async function feeds(page: Page, down: string[]) {
  await page.unrouteAll();
  await page.route(/^https:/, (r) => r.abort());
  for (const [name, url, file] of FEEDS) await page.route(url, (r) => (down.includes(name) ? r.abort() : r.fulfill({ body: fixture(file), contentType: "application/json", headers: { "access-control-allow-origin": "*" } })));
}
const status = (page: Page, says: RegExp) => page.locator(".status").filter({ hasText: says }).waitFor({ timeout: 60000 });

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
      await status(page, /Read .* ago/);
      assert.equal(await page.locator(".broken").count(), 0, "WebGL2 must start");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "no sideways scroll");
      await shot("live");

      if (size === "phone") {
        assert.match(await page.locator(".brief").innerText(), /GPT-6 Luna, a small model, wrote this 2 h ago/, "the writer is named before anything is opened");
        await page.locator(".brief button").click();
      }
      assert.match(await page.locator(".brief").innerText(), /struck <b>Turkey<\/b> on 19 December\. USGS\s?GDACS\s+GPT-6 Luna, a small model, wrote this 2 h ago/, "sentences are plain text");
      assert.equal(await page.locator(".brief a").first().getAttribute("href"), "https://earthquake.usgs.gov/x");

      // A first visit, untouched and with motion on: the page opens by replaying an earthquake, and the brief has to be there anyway.
      const fresh = await (await browser.newContext(options)).newPage();
      // With motion on, software WebGL repaints without pause and starves the page. This visit is about the text, so nothing is drawn.
      await fresh.addInitScript(() => { const gl = WebGL2RenderingContext.prototype; gl.drawArrays = gl.drawElements = gl.drawArraysInstanced = gl.drawElementsInstanced = () => {}; });
      await feeds(fresh, []);
      await fresh.route(/\/api\/brief$/, (r) => r.fulfill({ json: said }));
      await fresh.goto(base);
      await fresh.locator(".time p", { hasText: "as published by then" }).waitFor({ timeout: 10000 });
      await fresh.locator(".brief cite a").first().waitFor({ timeout: 5000 });
      const at = await fresh.evaluate(() => ({ bottom: document.querySelector(".brief")!.getBoundingClientRect().bottom, screen: innerHeight, playing: document.querySelector(".time p")!.textContent!.includes("as published by then") }));
      assert.ok(at.playing, "the opening replay is still running");
      assert.ok(at.bottom <= at.screen, `the brief ends at ${at.bottom} on a screen of ${at.screen}`);
      await fresh.locator(".drum").focus();
      await fresh.keyboard.press("ArrowLeft");
      await fresh.locator(".brief").waitFor({ state: "hidden", timeout: 5000 });
      await fresh.locator(".time button", { hasText: "Back to now" }).click();
      await fresh.locator(".brief").waitFor({ timeout: 5000 });
      await fresh.context().close();

      await feeds(page, ["GDACS"]);
      await brief({ ...said, by: null, lines: [{ text: "Magnitude 5.8, Turkey.", records: [{ id: "x", issuer: "USGS", url: "javascript:alert(1)" }] }] });
      await page.goto(base);
      await status(page, /GDACS did not answer; its last reports stay up\./);
      assert.equal(await page.locator(".brief").count(), 0, "a brief with a bad link is not shown");
      await feeds(page, FEEDS.map(([name]) => name));
      await page.route(/\/api\/brief$/, (r) => r.fulfill({ status: 500, body: "" }));
      await page.goto(`${base}?hours=168`);
      await status(page, /No feed answered\. This is the copy from \d+ \w+ \d{4}/);
      assert.ok((await page.locator(".wire ol li").count()) > 5, "the dated copy still lists events");
      assert.equal(await page.locator(".brief").count(), 0, "a brief that fails leaves the rest of the page");
      await shot("down");

      const funnel = page.locator(".funnel");
      await funnel.focus();
      await page.keyboard.press("Home");
      assert.match(await page.locator(".age").innerText(), /after the shaking, no agency had published/);
      await page.locator(".today").waitFor();
      await page.getByRole("button", { name: "Now", exact: true }).click();
      assert.match(await page.locator(".age").innerText(), /^The number now/);
      const first = await page.locator(".slip h2").innerText();
      await page.locator(".wire ol button").nth(1).click();
      assert.notEqual(await page.locator(".slip h2").innerText(), first, "choosing an event opens it");
      await page.getByRole("button", { name: "Flat map" }).click();
      await shot("map");
      await page.getByRole("button", { name: "Globe", exact: true }).click();
      await page.locator(".wire .more").click();
      await page.locator(".wire ol button", { hasText: /^Cyclone/ }).first().click();
      await page.waitForTimeout(1500);
      await shot("storm");

      // The local edition's page is the same build. Its server says so in the brief, and then the questions appear.
      assert.equal(await page.locator(".ask").count(), 0, "the hosted page takes no questions");
      await brief({ ...said, by: "small-model", local: { model: "small-model", dropped: [{ text: "Nine people died.", why: "number: 9 people" }] } });
      await page.route(/\/api\/ask$/, (r) => {
        assert.deepEqual(r.request().postDataJSON().kind, "question");
        return r.fulfill({ json: { by: "small-model", lines: said.lines, dropped: [] } });
      });
      await page.goto(base);
      await page.locator(".ask input").fill("Where was it?");
      await page.locator(".ask form button").click();
      await page.locator(".ask cite a").first().waitFor();
      if (size === "phone") await page.locator(".desk > .brief .how button").click();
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
