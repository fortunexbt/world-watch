import { useState } from "react";
import { type Line, isBrief } from "../engine/brief";
import { since } from "../engine/wire";
import { Dropped, Lines } from "./Brief";

interface Answer { by: string | null; lines: Line[]; dropped: { text: string; why: string }[]; note?: string }
interface Props { model: string | null; open: string | null; ids: string[]; seen: number | null; now: number }

/** Only the edition a reader runs answers these. The answers come from the events on the page and pass the same check as the brief. */
export function Ask({ model, open, ids, seen, now }: Props) {
  const [busy, setBusy] = useState(false), [question, setQuestion] = useState(""), [answer, setAnswer] = useState<Answer | null>(null);
  const ask = async (body: object) => {
    setBusy(true); setAnswer(null);
    try {
      const r = await fetch(new URL("api/ask", new URL(import.meta.env.BASE_URL, document.baseURI)), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), a = await r.json();
      if (!r.ok || !isBrief({ time: 0, by: a.by, lines: a.lines }) || !Array.isArray(a.dropped)) throw Error();
      setAnswer(a);
    } catch { setAnswer({ by: null, lines: [], dropped: [], note: "The local server did not answer." }); }
    setBusy(false);
  };
  return (
    <section className="brief ask">
      <h2>Ask about these events</h2>
      <p>
        <button disabled={busy || !open} onClick={() => ask({ kind: "event", ids: [open] })}>Sum up the open event</button>
        {seen && <button disabled={busy} onClick={() => ask({ kind: "since", since: seen })}>What is new since {since(now - seen)} ago</button>}
      </p>
      <form onSubmit={(e) => { e.preventDefault(); if (question.trim()) void ask({ kind: "question", question, ids: [...new Set([open, ...ids])].filter(Boolean) }); }}>
        <input aria-label="Your question" placeholder="Which warnings reach the most people?" value={question} maxLength={300} onChange={(e) => setQuestion(e.target.value)} />
        <button disabled={busy || !question.trim()}>Ask</button>
      </form>
      <div aria-live="polite">
        {busy && <p className="how">Asking {model ?? "the local server"}.</p>}
        {answer && <><Lines lines={answer.lines} />{answer.by && <p className="how">{answer.by} wrote this on your computer. Code checked its records, numbers, places and dates, and nothing else.</p>}{answer.note && <p className="how">{answer.note}</p>}<Dropped dropped={answer.dropped} /></>}
      </div>
    </section>
  );
}
