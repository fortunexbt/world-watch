import { PROMPT, SCHEMA } from "../planet/engine/brief.js";
import type { Reply } from "./make.js";

/** An error whose words are ours alone. */
export class Refusal extends Error {}
/** What may be logged about a failure. Other errors can quote a header or a reply, so only their kind is given. */
export const reason = (e: unknown) => (e instanceof Refusal ? e.message : e instanceof Error ? e.name : "unknown");

/** Both limits hold for every call. A token is never shorter than a byte, so the input can't pass this many tokens. */
export const MOST_BYTES = 16000, MOST_OUTPUT = 500;
export type Post = { url: string; headers: Record<string, string>; body: Record<string, unknown>; said: (reply: any) => unknown; used: (reply: any) => { input: number; output: number } };
const openai = (reply: any) => ({ input: reply.usage?.prompt_tokens ?? 0, output: reply.usage?.completion_tokens ?? 0 });

/** The two hosted models, in order: the first writes, the second gets one try. Each is used only when its key is set. */
export const MODELS: Record<string, { env: string; post: (key: string, input: string) => Post }> = {
  "openai/gpt-6-luna": {
    env: "OPENAI_API_KEY",
    post: (key, input) => ({
      url: "https://api.openai.com/v1/chat/completions", headers: { authorization: `Bearer ${key}` },
      body: { model: "gpt-6-luna", reasoning_effort: "none", max_completion_tokens: MOST_OUTPUT, store: false, messages: [{ role: "system", content: PROMPT }, { role: "user", content: input }], response_format: { type: "json_schema", json_schema: { name: "brief", strict: true, schema: SCHEMA } } },
      said: (r) => r.choices[0].message.content, used: openai,
    }),
  },
  "anthropic/claude-haiku-5.5": {
    env: "ANTHROPIC_API_KEY",
    post: (key, input) => ({
      url: "https://api.anthropic.com/v1/messages", headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: { model: "claude-haiku-5-5", thinking: { type: "disabled" }, max_tokens: MOST_OUTPUT, system: PROMPT, messages: [{ role: "user", content: input }], output_config: { format: { type: "json_schema", schema: SCHEMA } } },
      said: (r) => r.content.find((b: any) => b.type === "text").text, used: (r) => ({ input: r.usage?.input_tokens ?? 0, output: r.usage?.output_tokens ?? 0 }),
    }),
  },
};
/** The models whose keys this deployment holds. */
export const ready = (env: Record<string, string | undefined>) => Object.keys(MODELS).filter((m) => env[MODELS[m].env]?.trim());

/** One request to a model's own provider. Nothing the provider says leaves here except the sentences. */
export async function ask(env: Record<string, string | undefined>, model: string, input: string, { call = fetch, timeout = 12000 }: { call?: typeof fetch; timeout?: number } = {}): Promise<Reply> {
  const key = env[MODELS[model].env]?.trim(), who = model.split("/")[0];
  if (!key) throw new Refusal(`${who} has no key`);
  return send(who, MODELS[model].post(key, input), call, timeout);
}
export async function send(who: string, { url, headers, body, said, used }: Post, call: typeof fetch, timeout: number): Promise<Reply> {
  const sent = JSON.stringify(body), begin = performance.now();
  if (new TextEncoder().encode(sent).length > MOST_BYTES) throw new Refusal("input over the limit");
  const r = await call(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(timeout), headers: { ...headers, "content-type": "application/json" }, body: sent });
  if (!r.ok) throw new Refusal(`${who} answered ${r.status}`);
  try {
    const reply = await r.json();
    return { sentences: JSON.parse(said(reply) as string), usage: used(reply), ms: Math.round(performance.now() - begin) };
  } catch { throw new Refusal(`${who} sent a reply that can't be read`); }
}
