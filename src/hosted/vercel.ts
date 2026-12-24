import { createHash } from "node:crypto";

// Vercel hands each request its cache and its identity through this symbol, which is where its own packages read them.
interface Context { cache?: { get(key: string): Promise<unknown>; set(key: string, value: unknown, options: { ttl: number; name: string }): Promise<unknown> }; headers?: Record<string, string | undefined> }
const context = (): Context => (globalThis as any)[Symbol.for("@vercel/request-context")]?.get?.() ?? {};

/** The region's shared cache. Away from Vercel nothing is kept, so every read misses. */
export const cache = (space: string) => {
  const name = (key: string) => `${space}$${createHash("sha256").update(key).digest("hex")}`;
  return {
    get: async (key: string) => (await context().cache?.get(name(key))) ?? null,
    set: async (key: string, value: unknown, ttl: number) => { await context().cache?.set(name(key), value, { ttl, name: key }); },
  };
};

/** Who is asking and which store it may use: the deployment's own short-lived identity, or a store's key where that is what is set. */
function pass(env: NodeJS.ProcessEnv) {
  const own = context().headers?.["x-vercel-oidc-token"] ?? env.VERCEL_OIDC_TOKEN, id = env.BLOB_STORE_ID?.replace(/^store_/, "");
  if (own && id) return { id, token: own };
  const key = env.BLOB_READ_WRITE_TOKEN;
  if (key) return { id: key.split("_")[3], token: key };
  throw Error("no blob store");
}

export class BlobError extends Error {
  constructor(readonly status: number, readonly code: string) { super(`blob ${status} ${code}`); }
}

/** A private file in Vercel Blob, past every cache, or null when there is none. */
export async function readBlob(name: string, env = process.env): Promise<{ text: string; tag: string } | null> {
  const { id, token } = pass(env), r = await fetch(`https://${id}.private.blob.vercel-storage.com/${name}?cache=0`, { headers: { authorization: `Bearer ${token}`, "accept-encoding": "identity" } });
  if (r.status === 404) return null;
  if (!r.ok) throw new BlobError(r.status, "read");
  // Compressed on its way here, a file's tag comes marked weak, and a write that carries a weak tag is always refused.
  return { text: await r.text(), tag: (r.headers.get("etag") ?? "").replace(/^W\//, "") };
}

/** Writes a private JSON file and returns its new tag. With a tag it replaces only that version, and without one it only creates. */
export async function writeBlob(name: string, text: string, tag: string | null, env = process.env): Promise<string> {
  const { id, token } = pass(env), r = await fetch(`https://vercel.com/api/blob/?${new URLSearchParams({ pathname: name })}`, {
    method: "PUT", body: text,
    headers: { authorization: `Bearer ${token}`, "x-api-version": "13", "x-vercel-blob-store-id": id, "x-vercel-blob-access": "private", "x-content-type": "application/json", "x-allow-overwrite": tag ? "1" : "0", ...(tag && { "x-if-match": tag }) },
  });
  if (!r.ok) throw new BlobError(r.status, (await r.json().catch(() => null))?.error?.code ?? "unknown");
  return (await r.json()).etag;
}
