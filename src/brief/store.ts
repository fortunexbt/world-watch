import { BlobError, readBlob, writeBlob } from "../hosted/vercel.js";
import type { Kept, Store } from "./make.js";

/** One small private file in Vercel Blob. A write carries the tag of the version it replaces, so two visitors can't both spend. */
export const blobStore = (name: string): Store => ({
  async read() {
    const file = await readBlob(name);
    return file ? { kept: JSON.parse(file.text) as Kept, tag: file.tag } : { kept: null, tag: null };
  },
  async write(kept, tag) {
    try {
      return await writeBlob(name, JSON.stringify(kept), tag);
    } catch (e) {
      // Creating a file that another visitor created first is a lost race too, though Blob reports it as a plain error.
      if ((e instanceof BlobError && e.code === "precondition_failed") || (!tag && (await this.read()).tag)) return null;
      throw e;
    }
  },
});
