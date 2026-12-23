import { createRoot } from "react-dom/client";
import { plain } from "./data";
import type { Trust } from "./engine/trust";
import type { Snapshot } from "./engine/world";
import { App } from "./ui/App";
import "./style.css";

// Links made by the old map carried its state in the query string. That view is now the console, which the static build leaves out.
const old = ["incident", "hours", "filter", "source", "language", "evidence", "layer", "camera", "bbox", "q"];
if (import.meta.env.MODE !== "static" && old.some((k) => new URLSearchParams(location.search).has(k))) location.replace(`console.html${location.search}`);
else
  Promise.all([plain<Snapshot>("snapshot.json"), plain<Trust>("trust.json")])
    .then(([snapshot, trust]) => createRoot(document.getElementById("root")!).render(<App snapshot={snapshot} trust={trust} />))
    .catch(() => {
      const p = document.createElement("p");
      p.className = "broken";
      p.textContent = "The stored copy of the feeds did not load. Reload the page to try again.";
      document.body.append(p);
    });
