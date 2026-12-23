# Data behind the globe

Everything the front page draws comes from these publishers. The live feeds are read in the browser from the issuer's own address. The files in `public/data/` were built by the scripts named here, from downloads made on 23 December 2026.

## Read live, every five minutes

| Feed | Address | Terms |
| --- | --- | --- |
| USGS earthquakes, M4.5+, past week, and each event's version history | `earthquake.usgs.gov` | US public domain. Credit U.S. Geological Survey. |
| GDACS events of the past week and cyclone bulletins | `www.gdacs.org/gdacsapi` | CC BY 4.0, European Commission Joint Research Centre. |
| US National Weather Service warnings in force | `api.weather.gov` | US public domain. |
| Environment and Climate Change Canada warnings in force | `api.weather.gc.ca` | ECCC Data Services End-use Licence. |

All four send `Access-Control-Allow-Origin: *`, which is why the page needs no server. `public/data/snapshot.json` is a dated copy of the same four feeds. The page draws it at once, says how old it is, and replaces it when the live feeds answer. Take a new one with `npm run snapshot`.

## Built files

| File | From | Licence | SHA-256 of the download |
| --- | --- | --- | --- |
| `people.bin.gz`, `lights.bin.gz` | Kontur Population 22 km, 1 December 2026, [`kontur_population_20261201_r4.gpkg.gz`](https://geodata-eu-central-1-kontur-public.s3.amazonaws.com/kontur_datasets/kontur_population_20261201_r4.gpkg.gz) | CC BY 4.0, Kontur | `b767356e2d8a59a177641127c736b2ddc4b4db4192a22071a10d2aec4783b60d` |
| `map.bin.gz` | Natural Earth 1:50m [land](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_land.geojson) | Public domain | `e874b27a51d146452be360cafb3cc50c86001074a67d534113e6534682f9826b` |
| `map.bin.gz` | Natural Earth 1:50m [lakes](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_lakes.geojson) | Public domain | `d350b75978b26fe839b797c2c529b2fb8f47fb3983c03f4964e36d5df9378a52` |
| `map.bin.gz` | Natural Earth 1:50m [land borders](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_boundary_lines_land.geojson) | Public domain | `2faac4f6b34386f3d21b6e018cf151f241f00e5c936d44dd17d7d9bfb147fa48` |
| `cities.json` | Natural Earth 1:10m [populated places](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places_simple.geojson) | Public domain | `fd3fa867a320cbd5c5b6bb5bc550afeec2939fb2cef688e508007282a55ac42f` |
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

### Joining

Earthquake records join when a chi-squared distance over time, place and magnitude passes the 99.9% gate, and one record can join once. Aftershocks fold into the main shock inside the window of Gardner and Knopoff (1974). Warnings of the same kind join when their areas touch.

### Waves

Travel times come from the ak135 model, traced in the browser.

## Rebuild

```sh
node scripts/data/population.mjs kontur_population_20261201_r4.gpkg.gz
node scripts/data/map.mjs <Natural Earth folder> <unpacked zone shapefile folder>
node scripts/data/embers.mjs
npm run snapshot
```
