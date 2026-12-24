import { send } from "../brief/ask.js";
import type { Reply } from "../brief/make.js";
import { SCHEMA } from "../planet/engine/brief.js";

/** A model on an OpenAI-compatible server. */
export interface Model { url: string; name: string }
/** llama.cpp names a model by its file, which would put the reader's folders on the page. */
export const shown = (name: string) => (/\.gguf$/i.test(name) ? name.split(/[\\/]/).at(-1)!.slice(0, -5) : name);
type Json = (url: string) => Promise<any>;
const json: Json = async (url) => { const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(1500) }); if (!r.ok) throw Error(String(r.status)); return r.json(); };

/** Where the usual servers listen, and what each says is ready. LM Studio lists every model on disk, so only loaded ones count. */
const USUAL: [port: number, list: string, pick: (d: any) => string | undefined][] = [
  [1234, "/api/v0/models", (d) => d.data?.find((m: any) => m.state === "loaded" && m.type !== "embeddings")?.id],
  [11434, "/api/ps", (d) => d.models?.[0]?.name],
  [11434, "/api/tags", (d) => d.models?.[0]?.name],
  [8080, "/v1/models", (d) => d.data?.[0]?.id],
];
export const onThisComputer = (url: string) => { const h = new URL(url).hostname; return h === "localhost" || h === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(h); };

/** Reads WORLD_WATCH_MODEL, such as http://127.0.0.1:1234/v1 or http://127.0.0.1:1234/v1#model-name. */
export function chosen(address: string | undefined, remote: boolean): { url: string; name: string } | null {
  if (!address) return null;
  const u = new URL(address), name = decodeURIComponent(u.hash.slice(1));
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw Error("WORLD_WATCH_MODEL must be a plain http address.");
  if (!onThisComputer(address) && !remote) throw Error(`${u.host} is not this computer. Your questions and the records would be sent there. Add --allow-remote-model if you mean that.`);
  u.hash = "";
  return { url: u.href.replace(/\/$/, ""), name };
}
export async function findModel(set: { url: string; name: string } | null, get: Json = json): Promise<Model | null> {
  if (set) {
    if (set.name) return set;
    const name = await get(`${set.url}/models`).then((d) => d.data?.[0]?.id).catch(() => null);
    return name ? { url: set.url, name } : null;
  }
  for (const [port, list, pick] of USUAL) {
    const name = await get(`http://127.0.0.1:${port}${list}`).then(pick).catch(() => undefined);
    if (typeof name === "string") return { url: `http://127.0.0.1:${port}/v1`, name };
  }
  return null;
}

/** The hosted brief's request without a key. Local models are slower, and some servers ignore the request not to think first, so both limits are wider. */
export const askLocal = (m: Model, task: string, input: string, schema: object = SCHEMA, call: typeof fetch = fetch): Promise<Reply> =>
  send("the local model", {
    url: `${m.url}/chat/completions`, headers: {},
    body: { model: m.name, temperature: 0, max_tokens: 1500, chat_template_kwargs: { enable_thinking: false }, messages: [{ role: "system", content: task }, { role: "user", content: input }], response_format: { type: "json_schema", json_schema: { name: "brief", strict: true, schema } } },
    // Some servers put reasoning or a code fence around the object.
    said: (r) => { const s = String(r.choices[0].message.content).split("</think>").at(-1)!; return s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1); },
    used: (r) => ({ input: r.usage?.prompt_tokens ?? 0, output: r.usage?.completion_tokens ?? 0 }),
  }, call, 120000);
