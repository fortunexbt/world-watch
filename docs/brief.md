# The brief

At most four sentences on what is new, each linked to the records it rests on. `api/brief.ts` is the only server code behind the page, and the only thing here that calls a hosted model.

## How it is made

1. The function reads the same four feeds as the page and joins them with the same code.
2. Code picks up to eight events with a new report or a corrected magnitude in the last 24 hours, by consequence, and writes each record out as a short line of facts. Titles and descriptions from the feeds are left out. Place names are the only issuer text that goes in, and a name that isn't shaped like one takes its event out.
3. A small model turns the facts into sentences and gives the ids each one rests on. It has no tools.
4. Code checks each sentence and drops the ones that fail.

## What the check covers

- Every cited id is in that input, and all of a sentence's ids belong to one event.
- Every number is in the cited records with the same unit, so a depth of 10 km can't vouch for 10 people.
- Every capitalised name, date, compass direction and alert level is in the cited records.
- No sentence speaks of deaths, damage, causes, advice, rank or weekdays, which no record here can support, and none holds a link or markup.

It does not check that a sentence reads the facts the right way round. A sentence can pass and still join true facts badly, which is why each one links to its records and the label on the page says what was checked.

## When something fails

The first model writes the brief. If it errors, takes over 12 seconds or has every sentence dropped, the second gets one try. If that fails too, the last good brief stands for six hours under its own time. After that the brief is each event's own headline and count, with no model.

## Limits

- The answer is cached for an hour at the edge and takes nothing from the request.
- No model is asked while the chosen records are unchanged, nor within an hour of the last attempt, for as long as Vercel's runtime cache keeps its note of it.
- Input is capped at 12,000 characters of facts, about 4,000 tokens, and output at 500 tokens.
- Both models share a budget of $2 a month, set on the project in Vercel AI Gateway. Past it the gateway refuses and the steps above apply.

## Choosing the model

`scripts/brief-eval.ts` freezes twenty inputs from one reading of the live feeds and puts them to one model at a time. The first model should be the one that gets the fewest wrong sentences past the check, then the one with the fewest dropped, then the faster. That comparison hasn't been run: on 23 December 2026 the gateway refused both models because the team has no credit. The order in `src/brief/make.ts` is a placeholder until it has.
