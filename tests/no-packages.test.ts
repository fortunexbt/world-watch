// What the public site runs, in the browser, on its host and on its schedule, is written in this repository.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

/** Every file reached from these, and every import that isn't one of our own files. */
function reach(entries: string[]) {
  const seen = new Set<string>(), foreign: string[] = [], todo = entries.map((e) => path.resolve(e));
  for (let file = todo.pop(); file; file = todo.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) continue;
    const code = readFileSync(file, "utf8");
    const names = [...code.matchAll(/(?:\bfrom|\bimport|\bimport\(|\brequire\()\s*["']([^"']+)["']/g), ...code.matchAll(/new URL\("(\.[^"]+\.ts)"/g)].map((m) => m[1]);
    for (const pragma of code.matchAll(/@jsxImportSource (\S+)/g)) names.push(`${pragma[1]}/jsx-runtime`);
    // Markup without that line would quietly be compiled for React.
    if (file.endsWith(".tsx") && !code.startsWith("/** @jsxImportSource ./jsx */")) foreign.push(`${path.relative(".", file)}: markup for React`);
    for (const name of names) {
      if (name.startsWith("node:")) continue;
      if (!name.startsWith(".")) { foreign.push(`${path.relative(".", file)}: ${name}`); continue; }
      const at: string = path.resolve(path.dirname(file), name).replace(/\.js$/, ""), found: string | undefined = [at, `${at}.ts`, `${at}.tsx`].find((f) => existsSync(f) && /\.\w+$/.test(f));
      assert.ok(found, `${file} imports ${name}, which this test can't find`);
      todo.push(found);
    }
  }
  return { seen, foreign };
}

test("the public page is made of our own files", () => {
  const { seen, foreign } = reach(["src/planet/main.ts"]);
  assert.deepEqual(foreign, []);
  for (const file of ["src/planet/ui/jsx/jsx-runtime.ts", "src/planet/engine/worker.ts", "src/planet/engine/live-worker.ts", "src/planet/gl/planet.ts"]) assert.ok(seen.has(path.resolve(file)), `${file} was followed`);
});
test("so is the scheduled job, which installs nothing", () => {
  const { seen, foreign } = reach(["scripts/feeds.ts"]);
  assert.deepEqual(foreign, []);
  assert.ok(seen.has(path.resolve("src/live/snapshot.ts")));
  const job = readFileSync(".github/workflows/feeds.yml", "utf8");
  assert.doesNotMatch(job, /npm (ci|i|install)|npx/);
  for (const [, action] of job.matchAll(/uses: (\S+)/g)) assert.match(action, /^actions\/[\w-]+@[0-9a-f]{40}$/, "every action is pinned to a commit");
});
test("so are the functions behind it, with Node's own modules", () => {
  const { seen, foreign } = reach(["api/brief.ts", "api/live/[part].ts"]);
  assert.deepEqual(foreign, []);
  assert.ok(seen.has(path.resolve("src/hosted/vercel.ts")));
});
