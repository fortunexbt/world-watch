import { plain } from "./data";
import { PUBLISHED } from "./engine/atom";
import type { Trust } from "./engine/trust";
import type { Snapshot } from "./engine/world";
import { open } from "./ui/App";
import "./style.css";

/** The copy published every half hour. Where it can't be reached, starts late or has gone stale, the one that came with the page stands in. */
async function copy(): Promise<Snapshot> {
  const late = new AbortController(), timer = setTimeout(() => late.abort(), 1500);
  const fresh: Snapshot | null = await fetch(`${PUBLISHED}snapshot.json`, { signal: late.signal }).then((r) => { clearTimeout(timer); return r.ok ? r.json() : null; }).catch(() => null);
  const whole = Array.isArray(fresh?.reports) && Array.isArray(fresh.states) && !!fresh.extras && !!fresh.histories && !!fresh.exposures;
  if (whole && Date.now() - fresh.taken < 864e5) return fresh;
  const own = await plain<Snapshot>("snapshot.json").catch((e) => { if (whole) return fresh; throw e; });
  return whole && fresh.taken > own.taken ? fresh : own;
}

// Links made by the old map carried its state in the query string. That view is now the console, which the static build leaves out.
const old = ["incident", "hours", "filter", "source", "language", "evidence", "layer", "camera", "bbox", "q"];
if (import.meta.env.MODE !== "static" && old.some((k) => new URLSearchParams(location.search).has(k))) location.replace(`console.html${location.search}`);
else
  Promise.all([copy(), plain<Trust>("trust.json")])
    .then(([snapshot, trust]) => open(document.getElementById("root")!, snapshot, trust))
    .catch(() => {
      const p = document.createElement("p");
      p.className = "broken";
      p.textContent = "The stored copy of the feeds did not load. Reload the page to try again.";
      document.body.append(p);
    });
