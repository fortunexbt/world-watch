import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { packed, plain, unpackEmbers, unpackLights, unpackMap } from "../data";
import { readQuake } from "../engine/extras";
import type { Brief as Words } from "../engine/brief";
import type { History } from "../engine/history";
import { asKnown } from "../engine/history";
import { type Change, type Seen, changes, remember } from "../engine/since";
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
import { LAYERS, LayerList } from "./Layers";
import { FIRST, Slip, stamp, toMinutes, toX } from "./parts";

const SEEN = "world-watch-seen";
/** Where style.css stacks the page in one column. */
const NARROW = matchMedia("(max-width: 900px)");
/** The page opens on the planet and a few words. Everything longer waits behind one of these. */
type Panel = "events" | "brief" | "layers" | "about";
const TITLE: Record<Panel, string> = { events: "By consequence", brief: "The brief", layers: "Layers", about: "About" };
const readSeen = (): Seen | null => { try { const s = JSON.parse(localStorage.getItem(SEEN) ?? "null"); return s && typeof s.time === "number" && s.items ? s : null; } catch { return null; } };
const link = () => { const m = /^#([a-z]+:[^@]+)(?:@(.+))?$/.exec(decodeURIComponent(location.hash)); return m ? { id: m[1], at: m[2] ? Date.parse(m[2]) : NaN } : null; };

export function App({ snapshot, trust }: { snapshot: Snapshot; trust: Trust }) {
  const [incidents, setIncidents] = useState<Incident[]>(() => assess(snapshot.reports, snapshot.extras, null, snapshot.exposures));
  const [histories, setHistories] = useState<Record<string, History>>(snapshot.histories);
  const [read, setRead] = useState({ time: snapshot.taken, live: false, states: snapshot.states, tried: false });
  const [now, setNow] = useState(() => Math.max(Date.now(), snapshot.taken));
  const [clock, setClockState] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(() => {
    const wanted = link()?.id;
    // The page is about how far to trust a number, so it opens on the highest-ranked event with a record of revisions.
    return (wanted && incidents.some((i) => i.id === wanted) ? wanted : (incidents.find((i) => snapshot.histories[i.reports[0].key]?.origins.length) ?? incidents[0])?.id) ?? null;
  });
  const [flat, setFlat] = useState(false), [heat, setHeat] = useState(true), [close, setClose] = useState(false), [playing, setPlaying] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null), [full, setFull] = useState(false), left = useRef<Panel | null>(null), wire = useRef<HTMLElement>(null);
  const [broken, setBroken] = useState(false), [embers, setEmbers] = useState<{ to: number; files: { satellite: string; detections: number }[] } | null>(null);
  const [readings, setReadings] = useState<Readings>({}), [shownLayers, setShownLayers] = useState(() => new Set<Layer>(LAYERS));
  const [brief, setBrief] = useState<Words | null>(null);
  const [seen] = useState(readSeen), [news, setNews] = useState<Change[]>([]);
  const stage = useRef<Stage | null>(null), planet = useRef<HTMLCanvasElement>(null), labels = useRef<HTMLCanvasElement>(null), frame = useRef(0), hole = useRef<HTMLDivElement>(null), slip = useRef<HTMLDivElement>(null);
  // An event can leave the live feeds while it is open; the page then turns to the one it would have opened on.
  const incident = incidents.find((i) => i.id === open) ?? incidents.find((i) => histories[i.reports[0].key]?.origins.length) ?? incidents[0] ?? null, time = clock ?? now, live = clock === null;

  const stop = useCallback(() => { cancelAnimationFrame(frame.current); setPlaying(false); }, []);
  const setClock = useCallback((t: number | null) => { stop(); setClockState(t); }, [stop]);

  /** Runs the clock from the first minute to now, slowing by factors so the first hour gets its due. */
  const replay = useCallback((i: Incident, seconds = 11) => {
    cancelAnimationFrame(frame.current);
    const origin = i.reports[0].start, end = toX((Date.now() - origin) / 60000), begin = performance.now();
    setPlaying(true);
    const step = (t: number) => {
      const f = Math.min(1, (t - begin) / (seconds * 1000));
      if (f >= 1) { setPlaying(false); setClockState(null); return; }
      // Below the axis the waves are still young, so the run starts at the origin itself.
      const lead = 0.12;
      setClockState(origin + (f < lead ? (f / lead) * FIRST : toMinutes(((f - lead) / (1 - lead)) * end)) * 60000);
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, []);

  const choose = useCallback((id: string, play = true) => {
    const i = incidents.find((x) => x.id === id);
    if (!i) return;
    stop(); setOpen(id); setClose(false); setClockState(null);
    history.replaceState(null, "", `#${encodeURIComponent(id).replace("%3A", ":")}`);
    slip.current?.scrollTo(0, 0);
    if (NARROW.matches) { setPanel(null); scrollTo({ top: 0, behavior: "smooth" }); }
    if (play && i.hazard === "earthquake" && !stage.current?.still) replay(i, 9);
  }, [incidents, stop, replay]);

  useEffect(() => {
    let s: Stage;
    try { s = stage.current = new Stage(planet.current!, labels.current!); } catch { setBroken(true); setPanel("events"); return; }
    const text = [...planet.current!.parentElement!.querySelectorAll(".mast, .views, .wire, .paper, .time")];
    const fit = () => {
      const c = planet.current!.getBoundingClientRect(), h = hole.current!.getBoundingClientRect();
      s.resize(c.width, c.height, { x: (h.left + h.width / 2 - c.left) / c.width, y: (h.top + h.height / 2 - c.top) / c.height, room: Math.min(h.width, h.height) });
      s.covered = text.map((e) => { const b = e.getBoundingClientRect(); return [b.left - c.left, b.top - c.top, b.right - c.left, b.bottom - c.top]; });
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(planet.current!); watch.observe(hole.current!); text.forEach((e) => watch.observe(e));
    s.setTrust(trust);
    // Development and the performance check read frame costs from here.
    (window as any).__stage = s;
    void packed("map.bin.gz").then((b) => { s.planet.setMap(unpackMap(b)); s.touch(); });
    void packed("lights.bin.gz").then((b) => { s.planet.setLights(unpackLights(b)); s.touch(); });
    void packed("embers.bin.gz").then((b) => { const e = unpackEmbers(b); s.planet.setEmbers(e.at, e.power); s.touch(); });
    void plain<any>("embers.json").then(setEmbers).catch(() => {});
    void plain<any>("cities.json").then((c) => s.setCities(c));
    return () => { watch.disconnect(); s.stop(); };
  }, [trust]);

  useEffect(() => {
    const w = new Worker(new URL("../engine/worker.ts", import.meta.url), { type: "module" });
    w.onmessage = ({ data }: MessageEvent<Update>) => {
      setRead({ time: data.live ? data.read : snapshot.taken, live: data.live, states: data.states, tried: true });
      setIncidents(data.incidents);
      if (Object.keys(data.histories).length) setHistories((h) => ({ ...h, ...data.histories }));
    };
    w.postMessage({ snapshot, base: new URL(import.meta.env.BASE_URL, document.baseURI).href });
    const tick = setInterval(() => setNow(Date.now()), 20000);
    return () => { w.terminate(); clearInterval(tick); };
  }, [snapshot]);

  useEffect(() => {
    const w = new Worker(new URL("../engine/live-worker.ts", import.meta.url), { type: "module" }), rest = () => w.postMessage({ asleep: document.hidden });
    w.onmessage = ({ data: { layer, reading } }: MessageEvent<LiveUpdate>) => setReadings((all) => ({ ...all, [layer]: reading ?? all[layer] ?? null }));
    w.postMessage({ base: new URL(import.meta.env.BASE_URL, document.baseURI).href });
    document.addEventListener("visibilitychange", rest);
    return () => { w.terminate(); document.removeEventListener("visibilitychange", rest); };
  }, []);
  useEffect(() => { stage.current?.setLive(readings, shownLayers, live); }, [readings, shownLayers, live]);

  useEffect(() => {
    if (!read.live) return;
    if (seen) setNews(changes(seen, incidents, now));
    try { localStorage.setItem(SEEN, JSON.stringify(remember(incidents, read.time))); } catch { /* Private windows may refuse; the page then compares with its own copy. */ }
  }, [incidents, read, seen]);

  const show = useCallback((p: Panel | null) => setPanel((was) => { left.current = was; return p; }), []);
  useEffect(() => { if (panel && left.current !== panel && NARROW.matches) wire.current?.scrollIntoView(); wire.current?.scrollTo(0, 0); }, [panel]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key !== "Escape") return; if (full) setFull(false); else show(null); };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [full, show]);

  const local = !!brief?.local;
  useEffect(() => {
    const ask = () => void readBrief().then((b) => b && setBrief(b)).catch(() => {});
    ask();
    // The local edition writes as the feeds change, and asking it costs nothing.
    const again = setInterval(ask, local ? 2e4 : 9e5);
    return () => clearInterval(again);
  }, [local]);
  useEffect(() => { stage.current?.setWorld(incidents, histories); }, [incidents, histories]);
  useEffect(() => { stage.current?.setClock(time); }, [time]);
  useEffect(() => { const s = stage.current; if (s) s.onPick = choose; }, [choose]);
  const shown = useRef<string | null>(null);
  useEffect(() => { stage.current?.open(incident, shown.current !== incident?.id); shown.current = incident?.id ?? null; }, [incident]);
  useEffect(() => {
    // An event with no stored history gets it when opened.
    if (!incident || incident.reports[0].source !== "usgs" || histories[incident.id]) return;
    let gone = false;
    readQuake(incident.reports[0].id).then(({ history: h, shake }) => {
      if (gone) return;
      setHistories((all) => ({ ...all, [incident.id]: h }));
      if (shake) setIncidents((all) => all.map((i) => (i.id === incident.id ? { ...i, extra: { ...i.extra, shake } } : i)));
    }).catch(() => {});
    return () => { gone = true; };
  }, [incident?.id, histories]);
  useEffect(() => {
    const at = link()?.at;
    if (at && Number.isFinite(at)) setClockState(at);
    else if (incident?.hazard === "earthquake" && stage.current && !stage.current.still) { const t = setTimeout(() => replay(incident, 13), 900); return () => clearTimeout(t); }
  }, []);
  useEffect(() => {
    if (!open || playing) return;
    const t = setTimeout(() => history.replaceState(null, "", `#${open}${clock ? `@${new Date(clock).toISOString().slice(0, 16)}Z` : ""}`), 300);
    return () => clearTimeout(t);
  }, [clock, open, playing]);

  /** False for an event nobody had reported yet at the moment on the clock. The list dims it and never reorders, so nothing moves under a finger. */
  const reported = (i: Incident) => {
    if (clock === null) return true;
    const h = histories[i.reports[0].key];
    return i.hazard === "earthquake" ? (h?.origins[0]?.time ?? i.reports[0].start) <= clock : Math.min(...i.reports.map((r) => r.start)) <= clock;
  };
  const moved = useMemo(() => incidents.flatMap((i) => {
    const h = histories[i.reports[0].key], path = h ? h.origins.map((o) => asKnown(h.origins, o.time)!.magnitude.toFixed(1)).filter((m, k, all) => m !== all[k - 1]) : [];
    return path.length > 1 ? [{ i, path }] : [];
  }).sort((a, b) => Math.abs(+b.path.at(-1)! - +b.path[0]) - Math.abs(+a.path.at(-1)! - +a.path[0])), [incidents, histories]);
  const down = read.states.filter((s) => !s.ok), reports = read.states.reduce((s, x) => s + x.count, 0);
  const ago = since(now - read.time);
  const missing = down.map((s) => ISSUER[s.source].short).join(" and ");
  const status = read.live ? `Live, read ${ago} ago.${down.length ? ` ${missing} did not answer.` : ""}` : read.tried ? `No feed answered. Copy from ${new Date(read.time).toUTCString().slice(5, 22)} UTC.` : `Copy from ${ago} ago, reading the live feeds.`;
  const hasBrief = !!brief && (brief.lines.length > 0 || !!brief.local);
  const item = (i: Incident, brisk: boolean) => {
    const h = histories[i.reports[0].key], m = i.hazard === "earthquake" ? ((h && asKnown(h.origins, time)?.magnitude) ?? i.reports[0].magnitude!) : null, [r, g, b] = INK[i.hazard];
    const then = m === null ? i : { ...i, reports: [{ ...i.reports[0], magnitude: m }, ...i.reports.slice(1)] }, { where, what } = short(then);
    return (
      <li key={i.id} className={reported(i) ? undefined : "later"} style={{ "--w": Math.min(1, i.score.value / 6), "--ink": `${r * 255} ${g * 255} ${b * 255}` } as React.CSSProperties}>
        <button aria-current={i.id === incident?.id} onClick={() => choose(i.id)}>
          {brisk ? <><strong><mark>{where}</mark></strong><span><mark>{what}</mark></span></> : <><strong>{headline(then)}</strong><span>{reachLine(i)} {issuers(i).map((s) => ISSUER[s].short).join(", ")}</span></>}
        </button>
      </li>
    );
  };

  return (
    <div className="desk" data-panel={panel ?? undefined} data-full={full || undefined}>
      <canvas ref={planet} className="planet" tabIndex={0} aria-label="Globe of current hazards. Arrow keys turn it, plus and minus zoom. Every event on it is also under All events." />
      <canvas ref={labels} className="labels" aria-hidden="true" />
      {broken && <p className="broken">This browser has no WebGL2, so there is no globe. The events and their records are all here in text.</p>}
      <header className="mast">
        <h1>World Watch</h1>
      </header>
      <div className="hole" ref={hole} />
      <div className="views" role="group" aria-label="View">
        <button aria-pressed={!flat} onClick={() => { setFlat(false); stage.current?.setFlat(false); }}>Globe</button>
        <button aria-pressed={flat} onClick={() => { setFlat(true); stage.current?.setFlat(true); }}>Flat map</button>
        <button aria-expanded={panel === "layers"} onClick={() => show(panel === "layers" ? null : "layers")}>Layers</button>
        <button className="zoom" aria-label="Zoom in" onClick={() => stage.current?.zoom(1.6)}>+</button>
        <button className="zoom" aria-label="Zoom out" onClick={() => stage.current?.zoom(1 / 1.6)}>−</button>
      </div>
      <div className="time">
        <p><span className="status">{live ? status : `${stamp(time)}, as published by then`}</span>{!live && <button onClick={() => setClock(null)}>Back to now</button>}</p>
        <Drum incidents={incidents} histories={histories} clock={time} now={now} live={live} focus={incident?.id ?? null} onClock={setClock} onLive={() => setClock(null)} />
      </div>
      <div className="paper" ref={slip}>
        {incident && <Slip incident={incident} history={histories[incident.reports[0].key]} trust={trust} clock={time} now={now} live={live} playing={playing} onClock={setClock} onReplay={() => (playing ? setClock(null) : replay(incident))} close={close} onNow={() => setClock(null)} onCloser={(on) => { setClose(on); stage.current?.closer(on); }} full={full} onFull={setFull} />}
      </div>
      <nav className="wire" ref={wire} aria-label="Events and notes">
        {panel === null ? (
          <>
            <ol>{incidents.slice(0, 5).map((i) => item(i, true))}</ol>
            <p className="doors">
              <button autoFocus={left.current === "events"} onClick={() => show("events")}><mark>All {incidents.length} events</mark></button>
              {hasBrief && <button autoFocus={left.current === "brief"} onClick={() => show("brief")}><mark>The brief</mark></button>}
              <button autoFocus={left.current === "about"} onClick={() => show("about")}><mark>About</mark></button>
            </p>
          </>
        ) : (
          <>
            <header><h2>{TITLE[panel]}</h2><button className="shut" autoFocus onClick={() => show(null)}>Close</button></header>
            {panel === "brief" && brief && (
              <>
                {brief.lines.length > 0 && <Brief brief={brief} now={now} />}
                {brief.local && live && <Ask model={brief.local.model} open={incident?.id ?? null} ids={incidents.slice(0, 12).map((i) => i.id)} seen={seen?.time ?? null} />}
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
            {panel === "layers" && <LayerList readings={readings} shown={shownLayers} live={live} heat={heat} embers={embers} onHeat={(on) => { setHeat(on); stage.current?.setHeat(on); }} onShown={setShownLayers} />}
            {panel === "about" && (
              <footer>
                <p>What is happening to the planet, and how far to trust each number at its age.</p>
                <p>{reports} reports from four agencies, joined into {incidents.length} events.{down.length > 0 && read.tried && ` ${missing} did not answer; the last reports stay up.`}</p>
              <p>Each light on the globe is 50,000 people.</p>
              <p>Trust figures count {trust.events.toLocaleString("en")} earthquakes from {trust.span[0].slice(0, 7)} to {trust.span[1].slice(0, 7)}. Not a warning service. Follow your local authorities.</p>
              <p>Data: USGS, NOAA National Weather Service, NASA FIRMS and Natural Earth (public domain). GDACS, European Commission (CC BY 4.0). Data Source: Environment and Climate Change Canada (<a href="https://eccc-msc.github.io/open-data/licence/readme_en/">licence</a>). Kontur Population (CC BY 4.0). Clouds and lightning: EUMETSAT (CC BY 4.0) and NOAA nowCOAST. Aurora: NOAA SWPC. Ash: NOAA Aviation Weather Center. Satellites: CelesTrak. Aircraft: <a href="https://www.adsb.lol/">adsb.lol</a> (<a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a>). Ships: Kystverket (NLOD) and Fintraffic, digitraffic.fi (CC BY 4.0). Launches: The Space Devs. <a href="https://github.com/fortunexbt/world-watch">MIT source and methods</a></p>
              <p><a href="https://fortunexbt.com/support">Support this project</a></p>
              </footer>
            )}
          </>
        )}
      </nav>
    </div>
  );
}
