import { type Brief as Words, isBrief } from "../engine/brief";
import { since } from "../engine/wire";
import { stamp } from "./Slip";

const WRITERS: Record<string, string> = { "openai/gpt-6-luna": "GPT-6 Luna", "anthropic/claude-haiku-5.5": "Claude Haiku 5.5" };

/** The hosted brief, or null where there is none, such as a copy of the page served without its function. */
export async function readBrief(): Promise<Words | null> {
  const r = await fetch(new URL("api/brief", new URL(import.meta.env.BASE_URL, document.baseURI)));
  if (!r.ok || !r.headers.get("content-type")?.includes("json")) return null;
  const b: unknown = await r.json();
  return isBrief(b) && b.lines.length ? b : null;
}

export function Brief({ brief, now }: { brief: Words; now: number }) {
  return (
    <section className="brief">
      <h2>The brief</h2>
      {brief.lines.map((l) => (
        <p key={l.text}>{l.text} <cite>{l.records.map((r) => <a key={r.id} href={r.url} target="_blank" rel="noreferrer">{r.issuer}</a>)}</cite></p>
      ))}
      <p className="how">
        {brief.by
          ? `${WRITERS[brief.by] ?? brief.by}, a small model, wrote this ${since(Math.max(0, now - brief.time))} ago, ${stamp(brief.time)}. Code checked that the records it cites exist, and that each number, place and date is in them. Nothing else was checked.`
          : `Put together from the agencies' own fields ${since(Math.max(0, now - brief.time))} ago, ${stamp(brief.time)}. No model wrote it.`}
      </p>
    </section>
  );
}
