// The globe on this computer with a brief by a model on this computer.
//   npm run local [-- --allow-remote-model]     WORLD_WATCH_MODEL and PORT are optional.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { askLocal, chosen, findModel, shown } from "../src/local/model.js";
import { localServer } from "../src/local/server.js";
import { unpackZones } from "../src/planet/data.js";
import { People } from "../src/planet/engine/people.js";

const root = path.resolve(import.meta.dirname, ".."), file = (n: string) => new Uint8Array(gunzipSync(readFileSync(path.join(root, "public/data", n)))), port = Number(process.env.PORT ?? 4320);
let set: ReturnType<typeof chosen>;
try { set = chosen(process.env.WORLD_WATCH_MODEL, process.argv.includes("--allow-remote-model")); } catch (e) { console.error((e as Error).message); process.exit(1); }
execFileSync(process.execPath, [path.join(root, "node_modules/vite/bin/vite.js"), "build", "--mode", "static", "--logLevel", "warn"], { cwd: root, stdio: "inherit" });
const hosted = JSON.parse(readFileSync(path.join(root, "vercel.json"), "utf8")).headers[0].headers as { key: string; value: string }[];
const server = localServer({
  dist: path.join(root, "dist-static"), people: new People(file("people.bin.gz")), zones: unpackZones(file("nws-zones.bin.gz")),
  headers: Object.fromEntries(hosted.filter((h) => h.key !== "Strict-Transport-Security").map((h) => [h.key, h.value.replace("; upgrade-insecure-requests", "")])),
  find: () => findModel(set), ask: askLocal,
});
server.on("error", (e: NodeJS.ErrnoException) => { console.error(e.code === "EADDRINUSE" ? `Port ${port} is taken. Try PORT=${port + 1} npm run local.` : e.message); process.exit(1); });
server.listen(port, "127.0.0.1", async () => {
  const m = await findModel(set);
  console.log(`World Watch is at http://127.0.0.1:${port}\n${m ? `Model: ${shown(m.name)} at ${m.url}` : "No model found, so the brief comes from the agencies' fields. Start one and it will be picked up."}\nCtrl-C stops it.`);
});
