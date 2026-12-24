import assert from "node:assert/strict";
import test from "node:test";
import { blobStore } from "../src/brief/store.js";
import type { Kept } from "../src/brief/make.js";
import { cache, readBlob, writeBlob } from "../src/hosted/vercel.js";

const HERE = Symbol.for("@vercel/request-context");
/** Runs with a stand-in for what Vercel gives a request, and for its storage. */
async function hosted<T>({ context = {}, env = {}, answer = () => new Response("{}") }: { context?: object; env?: Record<string, string>; answer?: (r: Request) => Response }, run: (sent: Request[]) => Promise<T>) {
  const sent: Request[] = [], was = { fetch: globalThis.fetch, env: process.env };
  (globalThis as any)[HERE] = { get: () => context };
  globalThis.fetch = async (...a: Parameters<typeof fetch>) => { const r = new Request(...a); sent.push(r.clone()); return answer(r); };
  process.env = { ...env };
  try { return await run(sent); } finally { globalThis.fetch = was.fetch; process.env = was.env; delete (globalThis as any)[HERE]; }
}
const OWN = { context: { headers: { "x-vercel-oidc-token": "own" } }, env: { BLOB_STORE_ID: "store_abc" } };
const KEPT = { day: "2026-12-24", calls: 2, month: "2026-12", writes: 4, print: "x", asked: 1, ok: true, good: null } satisfies Kept;

test("storage is asked as the deployment itself, or with the store's key where only that is set", async () => {
  await hosted({ ...OWN, answer: () => new Response("hi", { headers: { etag: '"1"' } }) }, async (sent) => {
    assert.deepEqual(await readBlob("a/b.json"), { text: "hi", tag: '"1"' });
    assert.equal(sent[0].url, "https://abc.private.blob.vercel-storage.com/a/b.json?cache=0");
    assert.equal(sent[0].headers.get("authorization"), "Bearer own");
  });
  await hosted({ env: { BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_xyz_secret" } }, async (sent) => {
    await readBlob("a.json");
    assert.equal(new URL(sent[0].url).hostname, "xyz.private.blob.vercel-storage.com");
  });
  await hosted({}, async (sent) => {
    await assert.rejects(readBlob("a.json"));
    assert.equal(sent.length, 0);
  });
});
test("a tag marked weak on its way here can still be written back", async () => {
  await hosted({ ...OWN, answer: () => Response.json(KEPT, { headers: { etag: 'W/"1"' } }) }, async (sent) => {
    const store = blobStore("x"), { tag } = await store.read();
    await store.write(KEPT, tag);
    assert.equal(sent[0].headers.get("accept-encoding"), "identity");
    assert.equal(sent[1].headers.get("x-if-match"), '"1"');
  });
});
test("a write replaces only the version it read, and a first write only creates", async () => {
  await hosted({ ...OWN, answer: () => Response.json({ etag: '"2"' }) }, async (sent) => {
    assert.equal(await writeBlob("brief/x.json", "{}", '"1"'), '"2"');
    await writeBlob("brief/x.json", "{}", null);
    assert.equal(sent[0].url, "https://vercel.com/api/blob/?pathname=brief%2Fx.json");
    assert.deepEqual(sent.map((r) => [r.method, r.headers.get("x-vercel-blob-access"), r.headers.get("x-allow-overwrite"), r.headers.get("x-if-match")]), [["PUT", "private", "1", '"1"'], ["PUT", "private", "0", null]]);
  });
});
test("losing the race to another visitor is told apart from storage being down", async () => {
  const says = (status: number, code: string) => () => Response.json({ error: { code } }, { status });
  await hosted({ ...OWN, answer: says(412, "precondition_failed") }, async () => assert.equal(await blobStore("x").write(KEPT, '"1"'), null));
  await hosted({ ...OWN, answer: says(500, "internal_server_error") }, async () => assert.rejects(blobStore("x").write(KEPT, '"1"')));
  // Someone else created the file first: the write is refused, and the file is now there to read.
  await hosted({ ...OWN, answer: (r) => (r.method === "PUT" ? says(400, "bad_request")() : Response.json(KEPT, { headers: { etag: '"9"' } })) }, async () => assert.equal(await blobStore("x").write(KEPT, null), null));
  await hosted({ ...OWN, answer: (r) => (r.method === "PUT" ? says(400, "bad_request")() : new Response("", { status: 404 })) }, async () => assert.rejects(blobStore("x").write(KEPT, null)));
  await hosted({ ...OWN, answer: () => new Response("", { status: 404 }) }, async () => assert.deepEqual(await blobStore("x").read(), { kept: null, tag: null }));
});
test("the shared cache is used where there is one, and misses where there is none", async () => {
  const held = new Map<string, unknown>(), lives: unknown[] = [];
  await hosted({ context: { cache: { get: async (k: string) => held.get(k), set: async (k: string, v: unknown, o: object) => { held.set(k, v); lives.push(o); } } } }, async () => {
    assert.equal(await cache("brief").get("answer"), null);
    await cache("brief").set("answer", { a: 1 }, 300);
    assert.deepEqual(await cache("brief").get("answer"), { a: 1 });
    assert.equal(await cache("live").get("answer"), null, "each space is its own");
    assert.deepEqual(lives, [{ ttl: 300, name: "answer" }]);
  });
  assert.equal(await cache("brief").get("answer"), null);
});
