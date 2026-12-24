# Data behind the globe

Everything the front page draws comes from these publishers. The event feeds are read in the browser from the issuer's own address. The files in `public/data/` were built by the scripts named here, from downloads made on 23 December 2026.

## Read live, every five minutes

| Feed | Address | Terms |
| --- | --- | --- |
| USGS earthquakes, M4.5+, past week, and each event's version history | `earthquake.usgs.gov` | US public domain. Credit U.S. Geological Survey. |
| GDACS events of the past week and cyclone bulletins | `www.gdacs.org/gdacsapi` | CC BY 4.0, European Commission Joint Research Centre. |
| US National Weather Service warnings in force | `api.weather.gov` | US public domain. |
| Environment and Climate Change Canada warnings in force | `api.weather.gc.ca` | ECCC Data Services End-use Licence. |

All four send `Access-Control-Allow-Origin: *`, which is why events need no server. A scheduled job publishes a copy of the same four feeds every half hour at `https://fortunexbt.github.io/world-watch/snapshot.json`. The page draws it at once, says how old it is, and replaces it when the live feeds answer. If it doesn't start to arrive within 1.5 seconds, or is over a day old, the page uses the dated copy in `public/data/snapshot.json` when that is newer. Take a new dated copy with `npm run snapshot`. [How the job works](feeds.md).

The same job publishes `quakes.json`: time, magnitude, depth, place and USGS id of the past year's earthquakes of magnitude 4.5 or more, read once a day. Those too deep and too small to reach intensity IV anywhere are left out. The page asks for it when somebody has named a place, and asks for the whole of it, so the request doesn't say which place.

## The present, as layers

These show the world now and keep no history. They fade out when the clock leaves the present, and each says how old it is under **Layers**.

| Layer | Address | Read | Terms |
| --- | --- | --- | --- |
| Clouds: world infrared mosaic, one picture every three hours | `view.eumetsat.int`, layer `mumi:worldcloudmap_ir108` | in the browser, every 30 minutes | CC BY 4.0, EUMETSAT |
| Lightning, 65 west to 65 east: flash area, five-minute frames | `view.eumetsat.int`, layer `mtg_fd:li_afa` | in the browser, every 5 minutes | CC BY 4.0, EUMETSAT |
| Lightning elsewhere: strike density | `nowcoast.noaa.gov`, layer `ldn_lightning_strike_density` | in the browser, every 5 minutes | US government. Credit NOAA nowCOAST. |
| Aurora: OVATION forecast | `services.swpc.noaa.gov` | in the browser, every 5 minutes | US public domain |
| Satellites: elements of the 155 or so brightest | `celestrak.org`, group `visual` | through `api/live`, every 125 minutes | Free to use. CelesTrak asks for one download per update. |
| Aircraft registered to armed forces and governments | `api.adsb.lol/v2/mil` | through `api/live`, every 4 minutes | ODbL 1.0, adsb.lol |
| Ships off Norway | `kystdatahuset.kystverket.no` | through `api/live`, every 10 minutes | NLOD 2.0, Kystverket |
| Ships off Finland | `meri.digitraffic.fi` | through `api/live`, every 10 minutes | CC BY 4.0, Fintraffic / digitraffic.fi |
| Volcanic ash areas | `aviationweather.gov`, international SIGMETs | through `api/live`, every 10 minutes | US public domain |
| Rocket launches of the next two weeks | `ll.thespacedevs.com` | through `api/live`, every 30 minutes | Free without a key, 15 requests an hour. Credit The Space Devs. |

`api/live` exists because those services don't allow a browser on another site, or limit how often they may be asked. It reads each one once for all visitors, takes no input beyond the layer's name, and keeps the last good answer under its own time when a source is down. A static copy of the page without that function shows the browser layers and says the others did not answer. `npm run local` serves them too.

What each layer can't show:

- **Clouds.** Infrared shows cold things. High cloud stands out, low cloud and fog don't. Cold ground is taken out by comparing each point with the usual brightness of its latitude, so thin cloud over snow is lost.
- **Lightning.** Nobody publishes open data from 65 to 110 east, so India and central Asia are blank. A flicker is a place with flashes in that frame. When it flickers is decoration.
- **Satellites.** Positions come from a Kepler orbit with the Earth's bulge and drag, worked out in the page. For the ISS on 24 December 2026 it was within 12 km of the position wheretheiss.at published. The error grows with the age of the elements.
- **Aircraft.** Only those that broadcast and that a volunteer's receiver heard, so Europe and the United States are over-represented and most military flights are missing. Between readings they are carried along their last heading for at most ten minutes.
- **Ships.** Norway and Finland are the two coasts with open live data. Only cargo ships, tankers and passenger ships are kept. Names and numbers are dropped before anything reaches the page, because small boats are people's whereabouts.
- **Launches.** Dates slip. Hovering says when one isn't confirmed.

## Built files

| File | From | Licence | SHA-256 of the download |
| --- | --- | --- | --- |
| `people.bin.gz`, `lights.bin.gz` | Kontur Population 22 km, 1 December 2026, [`kontur_population_20261201_r4.gpkg.gz`](https://geodata-eu-central-1-kontur-public.s3.amazonaws.com/kontur_datasets/kontur_population_20261201_r4.gpkg.gz) | CC BY 4.0, Kontur | `b767356e2d8a59a177641127c736b2ddc4b4db4192a22071a10d2aec4783b60d` |
| `map.bin.gz` | Natural Earth 1:50m [land](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_land.geojson) | Public domain | `e874b27a51d146452be360cafb3cc50c86001074a67d534113e6534682f9826b` |
| `map.bin.gz` | Natural Earth 1:50m [lakes](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_lakes.geojson) | Public domain | `d350b75978b26fe839b797c2c529b2fb8f47fb3983c03f4964e36d5df9378a52` |
| `map.bin.gz` | Natural Earth 1:50m [land borders](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_boundary_lines_land.geojson) | Public domain | `2faac4f6b34386f3d21b6e018cf151f241f00e5c936d44dd17d7d9bfb147fa48` |
| `cities.json` | Natural Earth 1:10m [populated places](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places_simple.geojson) | Public domain | `fd3fa867a320cbd5c5b6bb5bc550afeec2939fb2cef688e508007282a55ac42f` |
| `towns.txt.gz` | GeoNames cities15000 through `src/shared/gazetteer.json`, see [gazetteer](gazetteer.md) | CC BY 4.0, GeoNames | built from the committed extract |
| `nws-zones.bin.gz` | NWS public forecast zones, [`z_16ap26.zip`](https://www.weather.gov/source/gis/Shapefiles/WSOM/z_16ap26.zip) | US public domain | `010dc5eab64b6e326c969e252bd016f56a037b0444df8303658707bca4cc7fd8` |
| `embers.bin.gz` | NASA FIRMS 24-hour VIIRS files | NASA open data | in `public/data/embers.json`, one per satellite |
| `trust.json` | USGS histories and GDACS bulletins, see [revisions](revisions.md) | US public domain and CC BY 4.0 | counted from `eval/revisions/` |

Borders follow Natural Earth's de facto lines. They are drawn faintly and make no claim about disputed ground.

NASA's files don't allow cross-origin reads, so the embers are a dated copy and the page gives the date. On 23 December the Suomi NPP file held no detections, so only NOAA-20 and NOAA-21 are drawn.

The population grid counts 8.1 billion people. Its source hexagons are about 22 km across, so a count for a small area is rough, and Kontur's 3 km edition would sharpen it. One light stands for 50,000 people, placed at random inside the hexagon that holds them.

The typeface is [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk), SIL Open Font License 1.1, served from `public/fonts/` with its licence.

## Methods

### Shaking

Where USGS has a ShakeMap, its contours are drawn. Where USGS PAGER has counted the people, the page leads with that count. Until then it uses my own estimate, from the intensity relation of Allen, Wald and Worden (2012) for active crust, which needs only magnitude, depth and distance. Shaking in old, stable crust carries further than this relation says, and it knows nothing about soft ground.

### Consequence

`log10(1 + weighted people) + alert step`. People are weighted by intensity, wind or warning level, and the alert step runs from 0 to 3 for the issuer's own level. The weights are a judgement. The sheet prints them for every event.

### Places

A place is a point: a town from the list, or a position rounded to a hundredth of a degree, about a kilometre. All of it runs in the browser.

- **Earthquakes** reach it when shaking there is intensity IV or more, the level many people feel indoors. Where USGS has a shaking map, the contours decide. Elsewhere it is the estimate above, rounded down, and the page says "by my estimate". The relation's own scatter is close to one step either way.
- **Warnings** reach it when it is inside the outline the issuer drew. NWS zone outlines are stored to a hundredth of a degree, so a place within a kilometre of an edge can fall on the wrong side.
- **Cyclones** reach it when it is inside the area GDACS draws for winds of 60 km/h or more along the whole track. The page gives the nearest pass, whether that is still a forecast, and how far nine in ten such forecasts missed.
- **Floods, eruptions and wildfires** come from GDACS as a centre point. Within 50, 30 and 10 km the page says they are near, and that nobody gives an outline.
- **Droughts** cover whole countries, so they are left out.

"The last thing that did" looks back a year for earthquakes and a week for everything else, because warnings vanish from their feeds when they end.

### Joining

Earthquake records join when a chi-squared distance over time, place and magnitude passes the 99.9% gate, and one record can join once. Aftershocks fold into the main shock inside the window of Gardner and Knopoff (1974). Warnings of the same kind join when their areas touch.

### Waves

Travel times come from the ak135 model, traced in the browser.

## Rebuild

```sh
node scripts/data/population.mjs kontur_population_20261201_r4.gpkg.gz
node scripts/data/map.mjs <Natural Earth folder> <unpacked zone shapefile folder>
node scripts/data/embers.mjs
npx tsx scripts/data/towns.ts
npm run snapshot
```
