# World Watch

![The globe at night with clouds, the aurora, satellites and their trails, ships along Norway, and a yellow sheet for an earthquake in Turkey](docs/media/globe.jpg)

World Watch shows what is happening to the planet right now, and how far to trust each number at its age.

The first magnitude for an earthquake comes out within minutes. Then it moves. Drag along the chart and the whole page goes back to what the agencies had published at that minute: the magnitude, the epicentre, the shaking, the loss alert, and the P and S waves as far as they had travelled. Beside the number is the range that nine in ten numbers of that kind and age ended in, counted from the revision records of 2,410 earthquakes. [How I measured that, and where it is weak](docs/revisions.md).

## Try it

You need Node.js 24 and npm. It needs no key or account.

```sh
npm ci
npm run build:static
npm run preview:static
```

Open `http://127.0.0.1:4173`. The page opens on a copy of the feeds that is at most about half an hour old, says its age, and replaces it when the live ones answer. If that copy can't be reached it opens on the older one in this repository, and says that too. `dist-static/` is plain files and works from any folder on any host. The page and the functions behind it ship no third-party code, and a test keeps it that way. Packages are used to build and test it, and by the older console. On 23 December 2026 the owner resumed public hosting of this page and one model job, the brief below. Collection, the worker and all other model calls remain paused.

## What it does

- Reads USGS, GDACS, the US National Weather Service and Environment and Climate Change Canada in the browser, every five minutes, straight from the issuer.
- Answers for your town. Name it and the page says what is reaching it now, what last did, how strongly it was felt there, who says so and how old that is, with the record. The answer is worked out in your browser and the town never leaves it. The address carries the place, so you can share it.
- Tells you without a visit. Every country, US state and Canadian province has a [feed](https://fortunexbt.github.io/world-watch/) for any feed reader, and so do major events. No account.
- Joins reports of the same event. A USGS earthquake and its GDACS twin become one entry, touching US and Canadian warnings become one storm, aftershocks fold into the main shock. The sheet names each source, links its record and says where the accounts differ.
- Ranks by consequence. It counts the people in reach on a world population grid, weights them by how hard they are hit, and adds the issuer's alert step. The sum is printed on every sheet.
- Draws the week as one seismograph line. Drag it and the clock follows.
- Shows a cyclone's forecast track with a ring at each day: where nine in ten past storms ended up at that lead time.
- Shows the present around them: clouds, lightning, the aurora, 155 satellites, military aircraft, ships off Norway and Finland, volcanic ash and coming rocket launches. Each can be turned off, and says how old it is and what it misses. They fade out when the clock goes back.
- Tells you what changed since you last looked, including corrections and events that were withdrawn. That note stays in your browser.

![The same earthquake close up, with towns, shaking contours and the ring that shows how far epicentres move](docs/media/close.jpg)

![Two places: Buffalo under a snow warning, and Erciş with the last earthquake felt there](docs/media/place.jpg)

![A cyclone over French Polynesia with its forecast track, on top of the cloud a satellite saw there](docs/media/storm.jpg)

![The list of layers, each with its source, its age and a switch](docs/media/layers.jpg)

<img src="docs/media/phone.jpg" alt="The page on a phone: the globe on top, the sheet below it" width="300">

Every warm light is 50,000 people. Nothing else on the globe is warm except satellite heat detections. Teal is ships, green is the aurora.

## How well it works

| Question | Result |
| --- | --- |
| Do the stored revisions end at the value in the catalogue? | Yes for all 2,410 earthquakes |
| Do nine in ten numbers end inside the range? | 93.4% of 3,253 readings from 851 earthquakes the tables never saw |
| Are GDACS and USGS earthquakes joined correctly without GDACS's own pointer? | 883 of 884 joins right, 3 of 886 missed |
| Are the waves in the right place? | Within 0.023 s of ObsPy TauP over 168 arrivals |

The limits matter as much. Numbers under fifteen minutes old are rare in the records, so that row rests on few cases and the page gives the count. NWS, ECCC and GDACS publish only their latest version, so only earthquakes can be shown as they were. PAGER is mostly green, so the figures for red alerts rest on a handful of events. Local weather warnings are read for the US and Canada only. Earthquakes under magnitude 4.5 aren't read, though a shallow one can be felt nearby. This isn't a warning service.

[Data, licences and methods](docs/data.md) has every source with its licence and hash.

## The feeds

A scheduled job in this repository reads the agencies every half hour and publishes the feeds and the page's copy on GitHub Pages. It installs nothing, commits nothing and costs nothing. [How it runs, what counts as news and what happens when it fails](docs/feeds.md).

## The operator console

The older half of this repository is a private news desk: collectors, a queue, a local model worker, watch rules and corrections, on a Cloudflare Worker and D1. It has been paused since 21 October 2026 and stays paused. Its map now lives at `/console.html`, and old links with a query string still open it.

```sh
npm run demo
```

That starts a throwaway local server and database, reads the four public feeds and opens a signed-in view. It runs no model and Ctrl-C deletes its data. The [architecture](docs/architecture.md), the [severity evaluation](docs/severity-evaluation.md), the [handoff](docs/HANDOFF.md) and the [pause conditions](docs/paused.md) describe it. Its research list of candidate sources is in the [source atlas](research/world-atlas).

## The brief

The hosted page carries at most four sentences on what is new, written by a small model from the same feeds. Code drops any sentence whose records, numbers, places or dates it can't match. When no model answers, the page shows the last good brief for six hours, then the agencies' own fields. [How it is made and what the check misses](docs/brief.md).

## Run it with your own model

```sh
npm ci
npm run local
```

Open `http://127.0.0.1:4320`. This is the same page with a brief that is written on your computer and refreshed every five minutes when the records change. It also sums up the open event, says what is new since your last visit and finds the events that answer a question. For a question the model only picks the records, and the words are the agencies' own. Whatever it writes goes through the same check, and the page shows the sentences it dropped.

It looks for a loaded model in LM Studio, then Ollama, then llama.cpp, on their usual ports. To name a server or a model yourself:

```sh
WORLD_WATCH_MODEL=http://127.0.0.1:1234/v1#model-name npm run local
```

There is no key and no telemetry. Only the public feeds and this project's own published copy of them are contacted, and an address that isn't on your computer is refused unless you add `-- --allow-remote-model`. Without a model the page still works, with a brief built from the agencies' own fields. A small model can still join true facts badly, and the check doesn't catch that.

Run on 24 December 2026 with Qwen3 4B (Q4_K_M, 2.5 GB) in llama.cpp on an Apple laptop. The brief took 27 seconds and all four sentences passed the check. On twelve questions it put the right records first, or rightly found none, ten times, in under nine seconds each. It got both questions about a continent wrong: asked about floods in Europe, it picked American ones. Name a country or a state instead.

## Check a checkout

```sh
npx playwright install chromium
npm run check
npm test
npm run build
npm run audit:public
```

`npm run eval:revisions` rebuilds the trust tables and every figure above from the committed records.

## Licence

The application code is [MIT](LICENSE), copyright fortunexbt. The data, map and type below keep their own terms, and so do pictures of them. I found nothing bundled here whose terms forbid passing it on.

| Files | From | Terms |
| --- | --- | --- |
| `eval/revisions/histories.jsonl.gz`, live earthquakes, severity labels | U.S. Geological Survey | US public domain, credit asked |
| `eval/revisions/tracks.json`, `matches.json`, live events | GDACS, European Commission Joint Research Centre | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `public/data/nws-zones.bin.gz`, live US warnings | NOAA National Weather Service | US public domain |
| Live Canadian warnings | Data Source: Environment and Climate Change Canada | [Data Services End-use Licence](https://eccc-msc.github.io/open-data/licence/readme_en/). Keep the credit and don't alter a warning's meaning |
| `public/data/people.bin.gz`, `lights.bin.gz` | Kontur Population | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `public/data/embers.*` | NASA FIRMS | NASA open data, credit asked |
| `public/data/map.bin.gz`, `cities.json`, `public/countries.geojson`, `src/shared/borders.json` | Natural Earth | Public domain |
| `src/shared/gazetteer.json`, `public/data/towns.txt.gz`, parts of `countries.json` | GeoNames | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Text in `eval/severity/dataset.json` | Wikipedia, each excerpt linked to its revision | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Changes must be shared under the same licence |
| `public/fonts/` | Schibsted Grotesk | [SIL Open Font License 1.1](public/fonts/OFL.txt) |

`public/data/snapshot.json`, the published copy and feeds, the files in `tests/fixtures/` and `public/data/trust.json` mix the four live feeds, so each part keeps its issuer's terms. `research/world-atlas/` lists addresses of publishers, mostly Wikidata records (CC0) read through [Media Directory](https://media.datainfo.ai/en/about/), whose own field `catalog_website_status` has no stated licence. The list grants no right to what the publishers put out. Downloads, dates and hashes are in [docs/data.md](docs/data.md).

If World Watch is useful to you, you can [support this project](https://fortunexbt.com/support).
