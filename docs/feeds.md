# The feeds and the fresh copy

`.github/workflows/feeds.yml` runs `scripts/feeds.ts` at 11 and 41 minutes past every hour and publishes the result on GitHub Pages, at `https://fortunexbt.github.io/world-watch/`:

| File | What it is |
| --- | --- |
| `major.xml` | Events with an orange or red alert from GDACS or USGS PAGER, and earthquakes of magnitude 7 or more |
| `tr.xml`, `us-ca.xml`, `ca-on.xml` and 304 more | One Atom feed for each country, US state and Canadian province in the list of towns |
| `index.html` | A list of them |
| `snapshot.json` | The copy of the records that the page opens on |
| `quakes.json` | The past year's earthquakes, for the page's places. Read again once a day |
| `state.json` | What each feed has said, so nothing is announced twice |

## What is in a feed

An event is in a country's feed when its issuer names the country, or when a town of 15,000 people or more there is inside its shaking of intensity IV or its winds of 60 km/h. A storm over several states is told to each state through that state's own warnings. The text is made by the same code as the page's, from the issuers' fields, and every entry links to the records and says when it was put together.

Each event is one entry. A feed reader hears about it again only when the magnitude is corrected, when an alert level changes, when a kind of warning joins that the storm didn't have, or when an earthquake is withdrawn. A storm keeps its entry while its warnings come and go, because it is recognised by any record it shares with last time. An entry stays for a week after its issuers stop listing the event, and says that they have. A feed holds the newest 60.

## What it costs

Nothing. The repository is public, so Actions minutes and Pages are free. GitHub sets a soft limit of 100 GB of traffic a month on Pages, which is about half a million visits.

The agencies are asked once for everybody. A run makes about seven requests, plus one to three for each earthquake or cyclone whose record changed since the last one, and one a day for the year's earthquakes. It names itself in each request.

## When something fails

- **One feed is down.** Its last records stand, except warnings that have run out, and the copy is dated by its oldest part.
- **The last state can't be read.** The run stops and publishes nothing, because starting over would announce everything again. Only a plain "not found" counts as a first run.
- **The job stops.** The page uses the newer of the last published copy and the one in the repository, and says its age. The live feeds don't depend on it. GitHub emails the owner about a failed run.
- **Nobody touches the repository for 60 days.** GitHub turns schedules off in public repositories that have been quiet that long. A weekly job re-enables this one, which should reset that clock, but GitHub doesn't document that it does. If the feeds stop, press Enable on the workflow's page.

GitHub starts scheduled jobs late or not at all when it is busy, so each run books the next through the 28-minute timer of the `next-reading` environment (set it under Settings, Environments, in a copy of this repository). With that, Pages' ten-minute cache and the reader's own timetable, an event can take an hour or more to arrive. These are not warnings.

## Turning it on

Pages has to be on once, with Actions as its source, and then the job started or left to its schedule:

```sh
gh api --method POST repos/OWNER/world-watch/pages -f build_type=workflow
gh workflow run feeds.yml
```

On a pull request the job does everything but publish, and the feeds are attached to the run. Only `main` can publish. A fork should change the two addresses at the top of `src/planet/engine/atom.ts`, and the content policy in `vercel.json`.

On your own computer, `npm run feeds` writes the same files to `work/feeds`. Set `WORLD_WATCH_PUBLISHED=work/feeds` and give another folder to see what a second run changes.
