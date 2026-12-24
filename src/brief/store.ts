import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import type { Kept, Store } from "./make.js";

/** One small private file in Vercel Blob. A write carries the tag of the version it replaces, so two visitors can't both spend. */
export const blobStore = (name: string): Store => ({
  async read() {
    const r = await get(name, { access: "private", useCache: false });
    return r?.stream ? { kept: await new Response(r.stream).json() as Kept, tag: r.blob.etag } : { kept: null, tag: null };
  },
  async write(kept, tag) {
    try {
      return (await put(name, JSON.stringify(kept), { access: "private", contentType: "application/json", ...(tag ? { allowOverwrite: true, ifMatch: tag } : { allowOverwrite: false }) })).etag;
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError) return null;
      throw e;
    }
  },
});
