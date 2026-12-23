# How far to trust a number at its age

The first magnitude for an earthquake arrives within minutes and is often wrong by a little. The catalogue keeps every version, but the event page shows you the latest one. This page measures what happened to the earlier ones, so the globe can say how much a number of a given age has moved in the past.

## The records

The USGS event service returns every version of a product when asked with `includesuperseded=true`. I read the complete origin, ShakeMap and PAGER histories of 2,410 earthquakes between 1 September 2024 and 14 September 2026:

- all 1,610 of magnitude 5.3 or more
- a seeded random sample of 800 from the 32,775 between magnitude 4 and 5.3

They stop three months before the harvest on 23 December 2026, so the last value has had time to settle. The compact histories are in [`eval/revisions/histories.jsonl.gz`](../eval/revisions/histories.jsonl.gz).

At any age, the number "on show" is the version with the highest `preferredWeight` among those published by then, which is the rule the catalogue itself uses. For all 2,410 earthquakes, running that rule to the end gives the magnitude the catalogue shows today.

## Does the range hold?

Each range is cut from past moves of the same kind of magnitude at the same age. To test it I built the tables from the 1,559 earthquakes before 2026 and asked them about the 851 that came after. The page promises nine in ten.

| Age of the number | Numbers tested | Ended inside the range | Range width | Never moved |
| --- | ---: | ---: | ---: | ---: |
| In the first 15 minutes | 69 | 95.7% | 1.06 | 43.5% |
| 15 to 30 minutes old | 571 | 94.7% | 0.33 | 62% |
| 30 minutes to an hour old | 615 | 95.1% | 0.34 | 65.5% |
| One to three hours old | 647 | 92% | 0.28 | 67.1% |
| Three hours to a day old | 665 | 91.9% | 0.24 | 68.6% |
| One day to a week old | 686 | 93.1% | 0.24 | 71% |
| All ages | 3,253 | 93.4% | 0.3 | 66.5% |

Against one range for every age and kind, which ends 90.7% inside, the split tables score 0.46 on the interval score (Gneiting and Raftery 2007, 90%, lower is better) where the single range scores 0.61.

What it doesn't do well:

- The ranges are a little too wide, because magnitudes move in tenths and a range can't stop halfway between two of them.
- Only 69 numbers in the test years were under fifteen minutes old. That row is thin, and the page shows how many past numbers it counted.
- Local magnitudes have 20 test cases. Their range is 2.6 units wide and tells you little, so the page says when it has too few cases to say anything.
- Most numbers never move. Two thirds of the test numbers stayed where they were to the tenth, and 32.3% of all earthquakes had their USGS magnitude changed at least once.

## Who was early, and who was close

For the 99 earthquakes with both, the Pacific Tsunami Warning Center published a median of 7.8 minutes before the first USGS number. Its magnitude ended 0.18 away from the settled value on average, against 0.06 for the first USGS one, and it leaned high by 0.12. The page shows the early number and says so.

## Loss alerts

A PAGER colour published in the first hours was still the colour at the end for 98.5% to 100% of the test alerts. That is mostly green alerts staying green. The table of yellow, orange and red alerts in [`public/data/trust.json`](../public/data/trust.json) holds a few dozen events at best, and the page gives the count beside each statement.

## Joining agencies

GDACS names the USGS record behind each of its earthquakes. I hid that pointer and joined 890 GDACS earthquakes from 1 October to 15 November 2026 to the USGS list on time, distance and magnitude alone. 883 of the 884 joins were right, and 3 were missed. In the live page the pointer is used when it is there.

## Cyclone tracks

For 94 cyclones of 2026 I compared each position forecast in a GDACS bulletin with where later bulletins put the storm.

| Hours ahead | Forecasts | Half within | Nine in ten within |
| ---: | ---: | ---: | ---: |
| 24 | 228 | 60 km | 147 km |
| 48 | 156 | 80 km | 175 km |
| 72 | 103 | 119 km | 228 km |
| 96 | 73 | 123 km | 370 km |
| 120 | 56 | 177 km | 422 km |

Those distances are the dashed rings on the globe. Twelve bulletin requests failed during the harvest and are missing from the count.

## Travel times

The P and S fronts on the globe use the ak135 Earth model (Kennett, Engdahl and Buland 1995). 168 arrivals from sources between 10 and 600 km deep match ObsPy's TauP to within 0.023 seconds. The core arrivals are only compared beyond 145 degrees; the weak ones nearer in are not drawn.

## Run it again

```sh
npm run eval:revisions            # tables, tests and public/data/trust.json from the committed histories
npx tsx scripts/data/revisions.ts # harvests the histories again, about 2,400 requests to USGS
npx tsx scripts/data/tracks.ts    # GDACS cyclone bulletins
npx tsx scripts/data/matches.ts   # GDACS and USGS earthquakes for the joining test
```
