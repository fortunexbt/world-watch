/** @jsxImportSource ./jsx */
import { feedUrl } from "../engine/atom";
import type { Answer, Hit } from "../engine/place";
import { type Town, type Towns, label, regionName } from "../engine/towns";
import { ISSUER } from "../engine/types";

/** A town somebody named, or their own position. Then `share` is the nearest town, which is all the address ever carries. */
export interface Place extends Town { share?: Town["at"] }
export const same = (a: Place, b: Place) => a.at.join() === b.at.join();
const KEY = "world-watch-places";
export const readPlaces = (): Place[] => { try { const s = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(s) ? s.filter((p) => typeof p?.name === "string" && typeof p.code === "string" && Array.isArray(p.at) && p.at.every(Number.isFinite)) : []; } catch { return []; } };
export const keepPlaces = (all: Place[]) => { try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* A private window forgets them when it closes. */ } };
export const placeLink = (p: Place) => `place:${(p.share ?? p.at).map((x) => x.toFixed(2)).join(",")}`;

let asked = "", locating = false, note = "";
interface Props {
  places: Place[]; visiting: Place | null; answers: Map<Place, Answer>; towns: Towns | null; lost: boolean; live: boolean; stale: string;
  has: (event: string) => boolean; onAdd: (p: Place) => void; onRemove: (p: Place) => void; onLook: (p: Place) => void; repaint: () => void;
}
/** NWS and ECCC are the only weather services read, so everywhere else has no weather warnings here. */
const covered = (code: string) => /^(US|CA)-|^(PR|GU|VI|AS|MP)$/.test(code);
const small = (s: string) => (s.startsWith("Cyclone") ? s : s[0].toLowerCase() + s.slice(1));

export function Places({ places, visiting, answers, towns, lost, live, stale, has, onAdd, onRemove, onLook, repaint }: Props) {
  const found = towns?.find(asked) ?? [], shown = visiting ? [visiting, ...places] : places;
  const add = (p: Place) => { asked = note = ""; onAdd(p); };
  const locate = () => {
    locating = true; note = ""; repaint();
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      locating = false;
      // A kilometre or so is as close as any of these records can tell.
      const at: Town["at"] = [+coords.longitude.toFixed(2), +coords.latitude.toFixed(2)], near = towns?.near(at), town = towns?.around(at);
      if (near) add({ name: town ? `Near ${town.name}` : "Your position", code: near.town.code, at, share: (town ?? near.town).at });
      repaint();
    }, () => { locating = false; note = "Your browser gave no position. Name a town instead."; repaint(); }, { maximumAge: 6e5, timeout: 2e4 });
  };
  const told = (h: Hit, before = "") => (
    <p key={h.url + h.brief}>{before}{before ? small(h.what) : <strong>{h.what}</strong>}{h.says} <cite><a href={h.url} target="_blank" rel="noreferrer">{ISSUER[h.by].short}</a>{has(h.event) && <a href={`#${h.event}`}>Show it</a>}</cite></p>
  );
  const place = (p: Place) => {
    const a = answers.get(p);
    return (
      <section key={p.at.join()} className="place">
        <h2><button onClick={() => onLook(p)}>{label(p)}</button></h2>
        {a && live && (
          <>
            {a.now.length ? a.now.slice(0, 4).map((h) => told(h)) : <p><strong>Nothing is reaching it now.</strong></p>}
            {a.now.length > 4 && <p>And {a.now.length - 4} more.</p>}
            {a.last && told(a.last, a.now.length ? "Before that: " : "The last thing that did: ")}
            {a.year !== null && a.year > 1 && <p>{a.year} earthquakes of magnitude 4.5 or more reached it in the past year.</p>}
            {!a.now.length && !a.last && <p>{a.year === null ? "Nothing in this week's records did." : "By my estimate no earthquake of magnitude 4.5 or more has in the past year, and nothing else did this week."}{a.nearest && ` The closest earthquake this week was ${small(a.nearest.what)}${a.nearest.says}.`}</p>}
          </>
        )}
        <p className="acts"><a href={feedUrl(p.code)} target="_blank" rel="noreferrer">Follow this place</a>{p === visiting ? <button onClick={() => add(p)}>Keep</button> : <button onClick={() => onRemove(p)}>Remove</button>}</p>
      </section>
    );
  };
  return (
    <div className="places">
      <form onSubmit={(e) => { e.preventDefault(); if (found[0]) add(found[0]); }}>
        <input type="search" aria-label="Your town" placeholder={shown.length ? "Another town" : "Your town"} autocomplete="off" autocapitalize="words" spellcheck={false} enterkeyhint="go" maxLength={80} value={asked} onInput={(e) => { asked = e.currentTarget.value; repaint(); }} />
        {"geolocation" in navigator && <button type="button" disabled={locating || !towns} onClick={locate}>{locating ? "Asking" : "Use my position"}</button>}
      </form>
      <ul className="found">{found.map((t) => <li key={t.at.join()}><button onClick={() => add(t)}>{label(t)}{t.near && ` (near ${t.near})`}</button></li>)}</ul>
      <p className="quiet" role="status">{lost ? "The list of towns did not load." : note || (asked.trim().length > 1 && towns && !found.length ? "No town of 15,000 people or more by that name. Try the nearest larger one." : !shown.length && !found.length ? "Is anything reaching you, and what was the last thing that did? The place stays in this browser." : "")}</p>
      {!live && shown.length > 0 && <p className="quiet">The answers are about now, so they wait until the clock is back at now.</p>}
      {stale && live && shown.length > 0 && <p className="quiet">{stale}</p>}
      {shown.map(place)}
      {shown.length > 0 && (
        <footer>
          <p>{shown.some((p) => covered(p.code)) && "Watches and advisories aren't read, only warnings. "}{shown.some((p) => !covered(p.code)) && "Local weather warnings are read for the US and Canada only. "}Not a warning service. Follow your local authorities.</p>
          <p>Follow this place opens a feed for {shown.length > 1 ? "its country, state or province" : `all of ${regionName(shown[0].code)}`}. Paste its address into any feed reader.</p>
          <p>If this is useful, <a href="https://fortunexbt.com/support">buy me a coffee</a>.</p>
        </footer>
      )}
    </div>
  );
}
