import { useState } from "react";
import { type Brief as Words, type Line, isBrief } from "../engine/brief";
import { since } from "../engine/wire";
import { stamp } from "./Slip";

const WRITERS: Record<string, string> = { "openai/gpt-6-luna": "GPT-6 Luna", "anthropic/claude-haiku-5.5": "Claude Haiku 5.5" };

/** The hosted brief, or null where there is none, such as a copy of the page served without its function. */
export async function readBrief(): Promise<Words | null> {
  const r = await fetch(new URL("api/brief", new URL(import.meta.env.BASE_URL, document.baseURI)));
  if (!r.ok || !r.headers.get("content-type")?.includes("json")) return null;
  const b: unknown = await r.json();
  return isBrief(b) && (b.lines.length || b.local) ? b : null;
}

export const Lines = ({ lines }: { lines: Line[] }) => lines.map((l) => (
  <p key={l.text}>{l.text} <cite>{l.records.filter((r, k, all) => all.findIndex((x) => x.url === r.url) === k).map((r) => <a key={r.id} href={r.url} target="_blank" rel="noreferrer">{r.issuer}</a>)}</cite></p>
));
export const Dropped = ({ dropped }: { dropped: { text: string; why: string }[] }) => dropped.length > 0 && (
  <details><summary>{dropped.length === 1 ? "1 sentence" : `${dropped.length} sentences`} dropped by the check</summary>{dropped.map((d) => <p key={d.text + d.why}>{d.text || "An empty sentence."} <em>Reason: {d.why}.</em></p>)}</details>
);

/** `short` starts with the first line, where the brief shares a phone's first screen. `aside` hides it and keeps its room, so nothing moves under a finger. */
export function Brief({ brief, now, short = false, aside = false }: { brief: Words; now: number; short?: boolean; aside?: boolean }) {
  const [all, setAll] = useState(false), few = short && !all, age = since(Math.max(0, now - brief.time)), who = brief.by && (WRITERS[brief.by] ?? brief.by);
  return (
    <section className={aside ? "brief aside" : "brief"}>
      <h2>The brief</h2>
      <Lines lines={few ? brief.lines.slice(0, 1) : brief.lines} />
      <p className="how">
        {few
          ? <>{who ? `${who}, ${brief.local ? "running on this computer" : "a small model"}, wrote this ${age} ago.` : `From the agencies' own fields, ${age} ago.`} <button onClick={() => setAll(true)}>{brief.lines.length > 1 ? `Show all ${brief.lines.length} lines` : "How it was checked"}</button></>
          : who
            ? `${who}, ${brief.local ? "running on this computer" : "a small model"}, wrote this ${age} ago, ${stamp(brief.time)}. Code checked that the records it cites exist, and that each number, place and date is in them. Nothing else was checked.`
            : `Put together from the agencies' own fields ${age} ago, ${stamp(brief.time)}. No model wrote it.`}
      </p>
      {!few && brief.local && <Dropped dropped={brief.local.dropped} />}
    </section>
  );
}
