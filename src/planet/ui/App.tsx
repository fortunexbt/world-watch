/** @jsxImportSource ./jsx */
import { packed, plain, unpackEmbers, unpackLights, unpackMap } from "../data";
import { readQuake } from "../engine/extras";
import type { Brief as Words } from "../engine/brief";
import type { History } from "../engine/history";
import { asKnown } from "../engine/history";
import { PUBLISHED } from "../engine/atom";
import { type Answer, type Past, answer, inBrief } from "../engine/place";
import { type Change, type Seen, changes, remember } from "../engine/since";
import { Towns } from "../engine/towns";
import { type Layer } from "../engine/live";
import type { LiveUpdate } from "../engine/live-worker";
import type { Trust } from "../engine/trust";
import { ISSUER } from "../engine/types";
import type { Update } from "../engine/worker";
import { type Incident, type Snapshot, assess } from "../engine/world";
import { headline, issuers, reachLine, short, since, spell } from "../engine/wire";
import { INK, type Readings, Stage } from "../stage";
import { Ask } from "./Ask";
import { Brief, readBrief } from "./Brief";
import { Drum } from "./Drum";
import { paint } from "./jsx/jsx-runtime";
import { LAYERS, LayerList } from "./Layers";
import { type Place, Places, keepPlaces, placeLink, readPlaces, same } from "./Places";
import { Slip, stamp } from "./Slip";

const SEEN = "world-watch-seen";
/** Where style.css stacks the page in one column. */
const NARROW = matchMedia("(max-width: 900px)");
/** The page opens on the planet and a few words. Everything longer waits behind one of these. */
type Panel = "events" | "brief" | "layers" | "places" | "about";
const TITLE: Record<Panel, string> = { events: "By consequence", brief: "The brief", layers: "Layers", places: "Your places", about: "About" };
const readSeen = (): Seen | null => { try { const s = JSON.parse(localStorage.getItem(SEEN) ?? "null"); return s && typeof s.time === "number" && s.items ? s : null; } catch { return null; } };
/** What the address asks for: an event, perhaps at a moment, or a place. */
const link = () => {
  let hash = "";
  try { hash = decodeURIComponent(location.hash); } catch { /* Not an address this page writes. */ }
  const p = /^#place:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(hash), m = /^#([a-z]+:[^@]+)(?:@(.+))?$/.exec(hash);
  if (p) return Math.abs(+p[1]) <= 180 && Math.abs(+p[2]) <= 90 ? { place: [+p[1], +p[2]] as Place["at"], id: null, at: NaN } : null;
  return m ? { place: null, id: m[1], at: m[2] ? Date.parse(m[2]) : NaN } : null;
};

/** Draws the page into `root` and keeps it true: everything below changes these variables and asks for one repaint. */
export function open(root: Element, snapshot: Snapshot, trust: Trust) {
  let incidents: Incident[] = assess(snapshot.reports, snapshot.extras, null, snapshot.exposures), histories: Record<string, History> = snapshot.histories;
  let read = { time: snapshot.taken, live: false, states: snapshot.states, tried: false }, now = Math.max(Date.now(), snapshot.taken);
  const listed = (id: string) => incidents.find((i) => i.id === id || i.reports.some((r) => r.key === id) || i.followers.some((r) => r.key === id));
  let linked = link();
  const kept = (i: Incident) => !!histories[i.reports[0].key]?.origins.length;
  // The page is about how far to trust a number, so it opens on the highest-ranked event with a record of revisions.
  let chosen: string | null = ((linked?.id && listed(linked.id)) || (incidents.find(kept) ?? incidents[0]))?.id ?? null;
  // A link can be newer than the stored copy, so it is looked for again when the live feeds answer, and only then given up.
  let wanted = linked?.id && !listed(linked.id) ? linked.id : null, missed: string | null = null;
  let clock: number | null = linked?.at && Number.isFinite(linked.at) ? linked.at : null;
  let flat = false, heat = true, close = false, full = false, panel: Panel | null = null, left: Panel | null = null, broken = false;
  let embers: { to: number; files: { satellite: string; detections: number }[] } | null = null, brief: Words | null = null, news: Change[] = [];
  let readings: Readings = {}, shownLayers = new Set<Layer>(LAYERS), stage: Stage | null = null;
  let places = readPlaces(), visiting: Place | null = null, pinned: Place | null = null, towns: Towns | null = null, townless = false, past: Past[] | null = null;
  const seen = readSeen(), $ = <T extends Element>(q: string) => root.querySelector<T>(q)!;
  // An event can leave the live feeds while it is open; the page then turns to the one it would have opened on.
  const current = () => (chosen ? listed(chosen) : undefined) ?? incidents.find(kept) ?? incidents[0] ?? null;

  let due = false;
  const repaint = () => {
    if (due) return;
    due = true;
    queueMicrotask(() => { due = false; paint(root, view()); follow(); });
  };

  /** On a phone the planet is at the top of the page. Asked for before the next paint, a page that is about to get shorter would cancel the move. */
  const rise = () => requestAnimationFrame(() => scrollTo({ top: 0, behavior: stage?.still ? "auto" : "smooth" }));
  const choose = (id: string) => {
    if (!incidents.some((x) => x.id === id)) return;
    chosen = id; close = false; clock = null; pinned = wanted = missed = null;
    history.replaceState(null, "", `#${encodeURIComponent(id).replace("%3A", ":")}`);
    $(".paper").scrollTo(0, 0);
    if (NARROW.matches) { panel = null; rise(); }
    repaint();
  };
  const show = (p: Panel | null) => { left = panel; panel = p; if (p === "places") atlas(); repaint(); };
  const setClock = (t: number | null) => { clock = t; repaint(); };

  /** The list of towns is read when somebody first asks for a place, and the year of earthquakes as soon as there is one to answer for. */
  let opening: Promise<void> | null = null, looking = false;
  const atlas = () => (opening ??= packed("towns.txt.gz").then((b) => { towns = new Towns(new TextDecoder().decode(b)); townless = false; }).catch(() => { townless = true; opening = null; }).finally(repaint));
  const year = () => {
    if (looking || !(places.length || visiting)) return;
    looking = true;
    void fetch(`${PUBLISHED}quakes.json`).then((r) => (r.ok ? r.json() : null)).then((y) => { if (Array.isArray(y?.quakes)) { past = y.quakes; repaint(); } }).catch(() => { looking = false; });
  };
  const visit = (at: Place["at"]) => atlas().then(() => {
    // Only coordinates are taken from the address. The name is always from our own list.
    const near = towns?.near(at);
    if (!near) return;
    const town = towns!.around(at), p: Place = near.km < 1.5 ? near.town : { name: town ? `Near ${town.name}` : "This point", code: near.town.code, at }, mine = places.find((x) => same(x, p));
    visiting = mine ? null : p; pinned = mine ?? p; panel = "places";
    year(); repaint();
  });
  const settle = (all: Place[]) => { places = all; keepPlaces(all); year(); repaint(); };
  let worked: { from: unknown[]; by: Map<Place, Answer> } = { from: [], by: new Map() };
  const answers = () => {
    const from = [incidents, past, places, visiting, Math.floor(now / 6e4)];
    if (from.some((x, k) => x !== worked.from[k])) worked = { from, by: new Map([...(visiting ? [visiting] : []), ...places].map((p) => [p, answer(p.at, incidents, past, now, trust)])) };
    return worked.by;
  };

  /** What each thing outside the page's text was last told. It hears again only when that has changed. */
  const told = new Map<string, unknown[]>();
  const changed = (what: string, ...now: unknown[]) => { const was = told.get(what); if (was && now.every((x, k) => x === was[k])) return false; told.set(what, now); return true; };
  let address = 0;
  const asked = new Set<string>();
  function follow() {
    const incident = current(), time = clock ?? now, live = clock === null;
    if (changed("layers", readings, shownLayers, live)) stage?.setLive(readings, shownLayers, live);
    if (changed("world", incidents, histories)) stage?.setWorld(incidents, histories);
    if (changed("time", time)) stage?.setClock(time);
    const other = told.get("incident id")?.[0] !== incident?.id;
    if (changed("incident", incident)) stage?.open(incident, other && !pinned);
    if (changed("places", places, visiting)) stage?.setPlaces(visiting ? [visiting, ...places] : places);
    if (changed("pinned", pinned) && pinned) stage?.look(pinned.at);
    if (changed("incident id", incident?.id, histories)) recall(incident);
    if (changed("panel", panel)) { if (panel && left !== panel && NARROW.matches) $(".wire").scrollIntoView(); $(".wire").scrollTo(0, 0); }
    const here = pinned ? placeLink(pinned) : `${chosen}${clock ? `@${new Date(clock).toISOString().slice(0, 16)}Z` : ""}`;
    if ((pinned || chosen) && !wanted && !(linked?.place && !towns && !townless) && changed("address", here)) {
      clearTimeout(address);
      address = window.setTimeout(() => history.replaceState(null, "", `#${here}`), 300);
    }
  }
  /** An event with no stored history gets it when opened. */
  function recall(incident: Incident | null) {
    if (!incident || incident.reports[0].source !== "usgs" || histories[incident.id] || asked.has(incident.id)) return;
    asked.add(incident.id);
    readQuake(incident.reports[0].id).then(({ history: h, shake }) => {
      histories = { ...histories, [incident.id]: h };
      if (shake) incidents = incidents.map((i) => (i.id === incident.id ? { ...i, extra: { ...i.extra, shake } } : i));
      repaint();
    }).catch(() => {}).finally(() => asked.delete(incident.id));
  }

  function globe() {
    const planet = $<HTMLCanvasElement>(".planet"), hole = $(".hole");
    let s: Stage;
    try { s = stage = new Stage(planet, $<HTMLCanvasElement>(".labels")); } catch { broken = true; panel ??= "events"; return; }
    const text = [...root.querySelectorAll(".mast, .views, .wire, .paper, .time")];
    const fit = () => {
      // On a phone the text scrolls and the planet stays, so the text is measured where it is when the page is at its top.
      const c = planet.getBoundingClientRect(), h = hole.getBoundingClientRect(), up = c.top - scrollY;
      s.resize(c.width, c.height, { x: (h.left + h.width / 2 - c.left) / c.width, y: (h.top + h.height / 2 - up) / c.height, room: Math.min(h.width, h.height) });
      s.covered = text.map((e) => { const b = e.getBoundingClientRect(); return [b.left - c.left, b.top - up, b.right - c.left, b.bottom - up]; });
    };
    fit();
    const watch = new ResizeObserver(fit);
    for (const e of [planet, hole, ...text]) watch.observe(e);
    s.setTrust(trust);
    s.onPick = choose;
    // Development and the performance check read frame costs from here.
    (window as any).__stage = s;
    void packed("map.bin.gz").then((b) => { s.planet.setMap(unpackMap(b)); s.touch(); });
    void packed("lights.bin.gz").then((b) => { s.planet.setLights(unpackLights(b)); s.touch(); });
    void packed("embers.bin.gz").then((b) => { const e = unpackEmbers(b); s.planet.setEmbers(e.at, e.power); s.touch(); });
    void plain<any>("embers.json").then((e) => { embers = e; repaint(); }).catch(() => {});
    void plain<any>("cities.json").then((c) => s.setCities(c));
  }
  function feeds() {
    const base = new URL(import.meta.env.BASE_URL, document.baseURI).href;
    const records = new Worker(new URL("../engine/worker.ts", import.meta.url), { type: "module" });
    records.onmessage = ({ data }: MessageEvent<Update>) => {
      read = { time: data.live ? data.read : snapshot.taken, live: data.live, states: data.states, tried: true };
      incidents = data.incidents;
      if (wanted) {
        const i = listed(wanted);
        if (i) { chosen = i.id; wanted = missed = null; } else if (read.live) { missed = wanted; wanted = null; }
      }
      if (Object.keys(data.histories).length) histories = { ...histories, ...data.histories };
      if (read.live) {
        if (seen) news = changes(seen, incidents, now);
        try { localStorage.setItem(SEEN, JSON.stringify(remember(incidents, read.time))); } catch { /* Private windows may refuse; the page then compares with its own copy. */ }
      }
      repaint();
    };
    records.postMessage({ snapshot, base });
    const present = new Worker(new URL("../engine/live-worker.ts", import.meta.url), { type: "module" });
    present.onmessage = ({ data: { layer, reading } }: MessageEvent<LiveUpdate>) => { readings = { ...readings, [layer]: reading ?? readings[layer] ?? null }; repaint(); };
    present.postMessage({ base });
    document.addEventListener("visibilitychange", () => present.postMessage({ asleep: document.hidden }));
    setInterval(() => { now = Date.now(); repaint(); }, 20000);
    // The local edition writes as the feeds change, and asking it costs nothing.
    const ask = () => void readBrief().then((b) => { if (b) { brief = b; repaint(); } }).catch(() => {}).finally(() => setTimeout(ask, brief?.local ? 2e4 : 9e5));
    ask();
  }
  addEventListener("hashchange", () => {
    linked = link();
    if (linked?.place) return void visit(linked.place);
    const i = linked?.id && listed(linked.id);
    if (i) choose(i.id); else if (linked?.id) { wanted = missed = linked.id; pinned = null; }
    if (linked && Number.isFinite(linked.at)) clock = linked.at;
    repaint();
  });
  addEventListener("keydown", (e) => { if (e.key !== "Escape") return; if (full) { full = false; repaint(); } else show(null); });

  let movers: { from: unknown[]; list: { i: Incident; path: string[] }[] } = { from: [], list: [] };
  const corrected = () => {
    if (movers.from[0] !== incidents || movers.from[1] !== histories) movers = { from: [incidents, histories], list: incidents.flatMap((i) => {
      const h = histories[i.reports[0].key], path = h ? h.origins.map((o) => asKnown(h.origins, o.time)!.magnitude.toFixed(1)).filter((m, k, all) => m !== all[k - 1]) : [];
      return path.length > 1 ? [{ i, path }] : [];
    }).sort((a, b) => Math.abs(+b.path.at(-1)! - +b.path[0]) - Math.abs(+a.path.at(-1)! - +a.path[0])) };
    return movers.list;
  };

  function view() {
    const incident = current(), time = clock ?? now, live = clock === null, moved = corrected();
    /** False for an event nobody had reported yet at the moment on the clock. The list dims it and never reorders, so nothing moves under a finger. */
    const reported = (i: Incident) => {
      if (clock === null) return true;
      const h = histories[i.reports[0].key];
      return i.hazard === "earthquake" ? (h?.origins[0]?.time ?? i.reports[0].start) <= clock : Math.min(...i.reports.map((r) => r.start)) <= clock;
    };
    const down = read.states.filter((s) => !s.ok), reports = read.states.reduce((s, x) => s + x.count, 0);
    const ago = since(now - read.time);
    const missing = down.map((s) => ISSUER[s.source].short).join(" and ");
    const status = read.live ? `Live, read ${ago} ago.${down.length ? ` ${missing} did not answer.` : ""}` : read.tried ? `No feed answered. Copy from ${new Date(read.time).toUTCString().slice(5, 22)} UTC.` : `Copy from ${ago} ago, reading the live feeds.`;
    const said = places.length && live ? answers() : null, busy = said && (places.find((p) => said.get(p)!.now.length) ?? places[0]);
    const hasBrief = !!brief && (brief.lines.length > 0 || !!brief.local);
    const item = (i: Incident, brisk: boolean) => {
      const h = histories[i.reports[0].key], m = i.hazard === "earthquake" ? ((h && asKnown(h.origins, time)?.magnitude) ?? i.reports[0].magnitude!) : null, [r, g, b] = INK[i.hazard];
      const then = m === null ? i : { ...i, reports: [{ ...i.reports[0], magnitude: m }, ...i.reports.slice(1)] }, { where, what } = short(then);
      return (
        <li key={i.id} className={reported(i) ? undefined : "later"} style={{ "--w": Math.min(1, i.score.value / 6), "--ink": `${r * 255} ${g * 255} ${b * 255}` }}>
          <button aria-current={i.id === incident?.id} onClick={() => choose(i.id)}>
            {brisk ? <><strong><mark>{where}</mark></strong><span><mark>{what}</mark></span></> : <><strong>{headline(then)}</strong><span>{reachLine(i)} {issuers(i).map((s) => ISSUER[s].short).join(", ")}</span></>}
          </button>
        </li>
      );
    };

    return (
      <div className="desk" data-panel={panel ?? undefined} data-full={full || undefined}>
        <canvas className="planet" tabIndex={0} aria-label="Globe of current hazards. Arrow keys turn it, plus and minus zoom. Every event on it is also under All events." />
        <canvas className="labels" aria-hidden="true" />
        {broken && <p className="broken">This browser has no WebGL2, so there is no globe. The events and their records are all here in text.</p>}
        <header className="mast">
          <h1>World Watch</h1>
        </header>
        <div className="hole" />
        <div className="views" role="group" aria-label="View">
          <button aria-pressed={!flat} onClick={() => { flat = false; stage?.setFlat(false); repaint(); }}>Globe</button>
          <button aria-pressed={flat} onClick={() => { flat = true; stage?.setFlat(true); repaint(); }}>Flat map</button>
          <button aria-expanded={panel === "layers"} onClick={() => show(panel === "layers" ? null : "layers")}>Layers</button>
          <button className="zoom" aria-label="Zoom in" onClick={() => stage?.zoom(1.6)}>+</button>
          <button className="zoom" aria-label="Zoom out" onClick={() => stage?.zoom(1 / 1.6)}>−</button>
        </div>
        <div className="time">
          <p><span className="status">{live ? status : `${stamp(time)}, as published by then`}</span>{!live && <button onClick={() => setClock(null)}>Back to now</button>}</p>
          <Drum incidents={incidents} histories={histories} clock={time} now={now} live={live} focus={incident?.id ?? null} onClock={setClock} onLive={() => setClock(null)} />
        </div>
        <div className="paper">
          {incident && <Slip incident={incident} history={histories[incident.reports[0].key]} trust={trust} clock={time} now={now} live={live} onClock={setClock} close={close} onNow={() => setClock(null)} onCloser={(on) => { close = on; stage?.closer(on); repaint(); }} full={full} onFull={(on) => { full = on; repaint(); }} />}
        </div>
        <nav className="wire" aria-label="Events and notes">
          {panel === null ? (
            <>
              {missed && <p className="quiet"><mark>The linked event isn't in the lists now. {missed.startsWith("usgs:") && <a href={`https://earthquake.usgs.gov/earthquakes/eventpage/${encodeURIComponent(missed.slice(5))}`} target="_blank" rel="noreferrer">USGS record</a>}</mark></p>}
              <ol>{incidents.slice(0, 5).map((i) => item(i, true))}</ol>
              <p className="doors">
                <button className={busy ? "mine" : undefined} autoFocus={left === "places"} onClick={() => show("places")}><mark>{busy ? `${busy.name}${places.length > 1 ? ` and ${places.length - 1} more` : ""}: ${inBrief(said!.get(busy)!)}` : places.length ? "Your places" : "Your town"}</mark></button>
                <button autoFocus={left === "events"} onClick={() => show("events")}><mark>All {incidents.length} events</mark></button>
                {hasBrief && <button autoFocus={left === "brief"} onClick={() => show("brief")}><mark>The brief</mark></button>}
                <button autoFocus={left === "about"} onClick={() => show("about")}><mark>About</mark></button>
              </p>
            </>
          ) : (
            <>
              <header><h2>{TITLE[panel]}</h2><button className="shut" autoFocus onClick={() => show(null)}>Close</button></header>
              {panel === "brief" && brief && (
                <>
                  {brief.lines.length > 0 && <Brief brief={brief} now={now} />}
                  {brief.local && live && <Ask model={brief.local.model} open={incident?.id ?? null} ids={incidents.slice(0, 12).map((i) => i.id)} seen={seen?.time ?? null} repaint={repaint} />}
                </>
              )}
              {panel === "events" && (
                <>
                  {!live && <p className="quiet">Dimmed events had not been reported by then. The ranking uses today's figures.</p>}
                  <ol>{incidents.map((i) => item(i, false))}</ol>
              {seen && news.length > 0 && live && (
                <section className="news">
                  <h2>Since you last looked, {since(now - seen.time)} ago</h2>
                  <ul>{news.slice(0, 4).map((c) => <li key={c.id + c.text}>{c.gone ? <span>{c.text}</span> : <button onClick={() => choose(c.id)}>{c.text}</button>}</li>)}</ul>
                  {news.length > 4 && <p>And {news.length - 4} smaller changes.</p>}
                </section>
              )}
              {moved.length > 0 && (
                <section className="news">
                  <h2>Numbers that moved</h2>
                  <p>{moved.length} of {Object.keys(histories).length} earthquakes this week had the magnitude corrected.</p>
                  <ul>{moved.slice(0, 3).map(({ i, path }) => <li key={i.id}><button aria-current={i.id === incident?.id} onClick={() => choose(i.id)}>{path.join(", then ")}, {spell(i.reports[0].place)}</button></li>)}</ul>
                </section>
              )}
                </>
              )}
              {panel === "layers" && <LayerList readings={readings} shown={shownLayers} live={live} heat={heat} embers={embers} onHeat={(on) => { heat = on; stage?.setHeat(on); repaint(); }} onShown={(set) => { shownLayers = set; repaint(); }} />}
              {panel === "places" && (
                <Places places={places} visiting={visiting} answers={live ? answers() : new Map()} towns={towns} lost={townless} live={live} repaint={repaint} has={(id) => incidents.some((i) => i.id === id)}
                  stale={!read.live ? `From the copy of ${ago} ago.` : missing && `${missing} did not answer, so what is said from there may be missing or old.`}
                  onAdd={(p) => { visiting = null; pinned = p; settle([p, ...places.filter((x) => !same(x, p))]); if (NARROW.matches) requestAnimationFrame(() => $(".wire").scrollIntoView()); }}
                  onRemove={(p) => { if (pinned === p) pinned = null; settle(places.filter((x) => x !== p)); }}
                  onLook={(p) => { pinned = null; follow(); pinned = p; if (NARROW.matches) rise(); repaint(); }} />
              )}
              {panel === "about" && (
                <footer>
                  <p>What is happening to the planet, and how far to trust each number at its age.</p>
                  <p>{reports} reports from four agencies, joined into {incidents.length} events.{down.length > 0 && read.tried && ` ${missing} did not answer; the last reports stay up.`}</p>
                <p>Each light on the globe is 50,000 people.</p>
                <p>Trust figures count {trust.events.toLocaleString("en")} earthquakes from {trust.span[0].slice(0, 7)} to {trust.span[1].slice(0, 7)}. Not a warning service. Follow your local authorities.</p>
                <p>Data: USGS, NOAA National Weather Service, NASA FIRMS and Natural Earth (public domain). GDACS, European Commission (CC BY 4.0). Data Source: Environment and Climate Change Canada (<a href="https://eccc-msc.github.io/open-data/licence/readme_en/">licence</a>). Kontur Population (CC BY 4.0). Towns: GeoNames (CC BY 4.0). Clouds and lightning: EUMETSAT (CC BY 4.0) and NOAA nowCOAST. Aurora: NOAA SWPC. Ash: NOAA Aviation Weather Center. Satellites: CelesTrak. Aircraft: <a href="https://www.adsb.lol/">adsb.lol</a> (<a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a>). Ships: Kystverket (NLOD) and Fintraffic, digitraffic.fi (CC BY 4.0). Launches: The Space Devs. <a href="https://github.com/fortunexbt/world-watch">MIT source and methods</a></p>
                <p><a href="https://fortunexbt.com/support">Support this project</a></p>
                </footer>
              )}
            </>
          )}
        </nav>
      </div>
    );
  }

  paint(root, view());
  globe();
  if (broken) paint(root, view());
  follow();
  feeds();
  year();
  if (linked?.place) void visit(linked.place);
}
