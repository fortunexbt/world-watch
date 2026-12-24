import { useMemo } from "react";
import type { History } from "../engine/history";
import type { Trust } from "../engine/trust";
import { ISSUER } from "../engine/types";
import type { Incident } from "../engine/world";
import { disagreements, formula, headline, likely, reachLine, reading, short, since, spell, takes, trustLines } from "../engine/wire";
import { Funnel } from "./Funnel";

export const stamp = (t: number) => new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";

const round = (n: number) => (n >= 1000 ? Math.round(n / 100) * 100 : n).toLocaleString("en");

interface Props { incident: Incident; history?: History; trust: Trust | null; clock: number; now: number; live: boolean; playing: boolean; onClock: (t: number) => void; onReplay: () => void; onNow: () => void; onCloser: (on: boolean) => void; close: boolean; full: boolean; onFull: (on: boolean) => void }

function Records({ i }: { i: Incident }) {
  const shown = i.reports.slice(0, 8);
  return (
    <section>
      <h3>The records</h3>
      <ul className="records">
        {shown.map((r) => (
          <li key={r.key}>
            <a href={r.url} target="_blank" rel="noreferrer">
              <b>{ISSUER[r.source].short}: {r.source === "usgs" ? r.title : r.source === "gdacs" ? `${r.title}${r.level ? `, ${r.level}` : ""}` : `${r.title}, ${r.place.split(";")[0]}`}</b>
              <span>Updated {stamp(r.updated)}{r.upstream && r.source === "gdacs" ? `, hazard data from ${r.upstream}` : ""}</span>
            </a>
          </li>
        ))}
      </ul>
      {i.reports.length > shown.length && <p className="quiet">And {i.reports.length - shown.length} more warnings joined because their areas touch.</p>}
    </section>
  );
}

function Quake({ incident, history, trust, clock, now, live, playing, onClock, onReplay, onNow, onCloser, close, full, onFull }: Props & { history: History; trust: Trust }) {
  const r = incident.reports[0], age = Math.max(0, (now - r.start) / 60000), minutes = live ? age : Math.max(0, (clock - r.start) / 60000);
  const read = reading(history, minutes), says = trustLines(trust, read), band = likely(trust, read), all = useMemo(() => takes(history), [history]), known = clock;
  return (
    <>
      <div className="number">
        <output className={read.magnitude === null ? "big none" : "big"} aria-live="off">{read.magnitude === null ? "?" : read.magnitude.toFixed(1)}</output>
        <div>
          <p className="age">{live ? `The number now, ${since(age * 60000)} after the shaking` : read.magnitude === null ? `${since(minutes * 60000)} after the shaking, no agency had published` : `What ${read.who} said ${since(minutes * 60000)} after the shaking`}</p>
          {band && <p className="band">{band[0].toFixed(1) === band[1].toFixed(1) ? `Nine in ten like it stayed at ${band[0].toFixed(1)}.` : `Nine in ten like it ended between ${band[0].toFixed(1)} and ${band[1].toFixed(1)}.`}</p>}
        </div>
      </div>
      {!full && <div className="actions"><button onClick={() => onFull(true)}>Details</button><button onClick={onReplay}>{playing ? "Stop" : "Replay"}</button></div>}
      {full && <>
      <Funnel history={history} trust={trust} minutes={minutes} nowMinutes={age} onMinutes={(m) => onClock(r.start + m * 60000)} />
      <p className="key">Thin lines are past magnitudes on the way to their final value, the heavy one is this earthquake. Drag to move the clock.</p>
      <div className="actions">
        <button onClick={onReplay}>{playing ? "Stop" : "Replay"}</button>
        <button onClick={() => onCloser(!close)}>{close ? "Whole planet" : "Go closer"}</button>
        {!live && !playing && <button onClick={onNow}>Now</button>}
      </div>
      <p>{says.magnitude} {says.place}</p>
      {says.loss && <p>{says.loss}</p>}
      <section>
        <h3>As it was filed</h3>
        <ol className="takes">
          {all.map((t, k) => (
            <li key={k} className={`${t.kind}${t.time > known && !live ? " later" : ""}`}>
              {t.kind === "same" ? <p>{t.text}, the latest after {since(t.time - r.start)}.</p> : (
                <button onClick={() => onClock(t.time)}>
                  <time>{since(t.time - r.start)}</time>
                  <span>{t.kind === "change" && <b>Correction. </b>}{t.text}. <i>{t.who}</i></span>
                </button>
              )}
            </li>
          ))}
        </ol>
        {history.undated > 0 && <p className="quiet">{history.undated} more version{history.undated > 1 ? "s" : ""} carr{history.undated > 1 ? "y" : "ies"} no usable time and {history.undated > 1 ? "are" : "is"} left out.</p>}
      </section>
      </>}
    </>
  );
}

function Cyclone({ incident, trust }: { incident: Incident; trust: Trust | null }) {
  const c = incident.extra.cyclone;
  if (!c) return null;
  const eye = [...c.track].reverse().find((t) => !t.forecast), rows = (trust?.storms ?? []).filter((s) => s.n >= 50 && s.hours % 24 === 0), most = Math.max(1, ...rows.map((s) => s.p90));
  const ahead = eye ? c.track.filter((t) => t.forecast) : [];
  return (
    <section>
      <h3>How far to trust the forecast track</h3>
      <p>I took {rows[0]?.n ? "GDACS bulletins for 2026 cyclones and compared each forecast position with where the storm was later put." : "No past bulletins to compare with."} The dashed rings on the globe are where nine in ten ended up.</p>
      <table className="misses">
        <thead><tr><th scope="col">Hours ahead</th><th scope="col">Half within</th><th scope="col">Nine in ten within</th></tr></thead>
        <tbody>{rows.map((s) => <tr key={s.hours}><th scope="row">{s.hours}</th><td>{s.median} km</td><td><span style={{ width: `${(s.p90 / most) * 88}%` }} />{s.p90} km</td></tr>)}</tbody>
      </table>
      {eye && <p className="quiet">Last fix {stamp(eye.time)}. {ahead.length ? `Forecast runs to ${stamp(ahead.at(-1)!.time)}.` : "No forecast positions in this bulletin."}</p>}
    </section>
  );
}

function Issued({ incident }: { incident: Incident }) {
  const worst = [...incident.reports].filter((r) => r.text).sort((a, b) => (b.step ?? 0) - (a.step ?? 0))[0];
  return (
    <>
      {worst && <section><h3>In the issuer's words</h3><blockquote>{worst.text!.split(/\n{2,}/).map((t) => t.replace(/^[.\s]+/, "")).filter((t) => /[a-z]/.test(t)).slice(0, 4).map((p, k) => <p key={k}>{p.replace(/\n/g, " ")}</p>)}</blockquote><p className="quiet">{ISSUER[worst.source].long}, {worst.place.split(";").slice(0, 3).join(",")}</p></section>}
      <p className="quiet">{incident.reports.some((r) => r.source === "nws" || r.source === "eccc") ? "These services publish only the warnings now in force, so there is no record here of how they changed." : "GDACS keeps the latest version only, so there is no record here of how this one changed."}</p>
    </>
  );
}

export function Slip(p: Props) {
  const { incident: i, history, trust, clock, now, live } = p, r = i.reports[0], quake = i.hazard === "earthquake", differ = disagreements(i, history);
  const e = i.exposure, counted = !!i.extra.shake?.pager, sources = [...new Set(i.reports.map((x) => ISSUER[x.source].short))];
  if (!p.full) {
    const { where } = short(i);
    return (
      <article className="slip" key={i.id} aria-label={headline(i)}>
        <h2>{quake ? where : headline(i)}</h2>
        {quake && history && trust && history.origins.length > 0 ? <Quake {...p} history={history} trust={trust} /> : (
          <>
            {quake && <div className="number"><output className="big">{r.magnitude!.toFixed(1)}</output></div>}
            <p className="reach">{!live && "Today's record. "}{reachLine(i)}</p>
            <div className="actions"><button onClick={() => p.onFull(true)}>Details</button></div>
          </>
        )}
      </article>
    );
  }
  const title = quake ? spell(r.place || "Place not given") : headline(i);
  return (
    <article className="slip" key={i.id} aria-label={headline(i)}>
      <header>
        <button className="shut" autoFocus onClick={() => p.onFull(false)}>Close</button>
        <h2>{quake ? title[0].toUpperCase() + title.slice(1) : title}</h2>
        <p className="filed">{stamp(r.start)}. Reported by {sources.length > 1 ? `${sources.slice(0, -1).join(", ")} and ${sources.at(-1)}` : sources[0]}.</p>
      </header>
      {quake && history && trust && history.origins.length > 0 ? <Quake {...p} history={history} trust={trust} /> : quake ? <div className="number"><output className="big">{r.magnitude!.toFixed(1)}</output><div><p className="age">{r.source === "gdacs" ? "From GDACS. No USGS record matches it, so there is no history to judge it by." : "Reading its history from USGS."}</p></div></div> : null}
      <section>
        {!live && <p className="today">You are looking at {stamp(clock)}. From here down is today's record.</p>}
        <h3>Who is there</h3>
        <p>{reachLine(i)}</p>
        {e && e.bands.some((b) => b.people >= 50) && (
          <table className="who">
            <thead><tr><th scope="col">{e.method === "shaking" ? "Intensity" : e.method === "wind" ? "Wind" : "Area"}</th><th scope="col">{counted ? "USGS count" : "People, estimated"}</th>{counted && <th scope="col">My estimate</th>}</tr></thead>
            <tbody>{e.bands.map((b, k) => <tr key={b.label}><th scope="row">{b.label}</th><td>{round(b.people)}</td>{counted && <td>{round(i.rough?.bands[k].people ?? 0)}</td>}</tr>)}</tbody>
          </table>
        )}
        {e && <p className="quiet">{e.basis}</p>}
      </section>
      {i.hazard === "cyclone" && <Cyclone incident={i} trust={trust} />}
      {differ.length > 0 && <section><h3>Where the accounts differ</h3>{differ.map((d) => <p key={d}>{d}</p>)}</section>}
      {!quake && <Issued incident={i} />}
      {i.followers.length > 0 && <p className="quiet">{i.followers.length} aftershock{i.followers.length > 1 ? "s" : ""} of magnitude 4.5 or more {i.followers.length > 1 ? "are" : "is"} folded in here.</p>}
      <Records i={i} />
      <section>
        <h3>Why it ranks here</h3>
        <p className="formula">{formula(i)}</p>
        <p className="quiet">People weighted by how hard they are hit, {e ? e.bands.map((b) => `${b.weight.toLocaleString("en", { maximumFractionDigits: 4 })} for ${b.label}`).join(", ") : "none counted here"}. The {i.score.step} is the highest alert step{i.score.step && i.score.by ? `, from ${ISSUER[i.score.by.source].short} ${i.score.by.level!.replace("PAGER ", "PAGER ")}` : ""}. The weights are my judgement.</p>
      </section>
      <p className="end">{live ? `As of ${stamp(now)}` : `Showing ${stamp(clock)}`}</p>
    </article>
  );
}
