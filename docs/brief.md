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
- When US and Canadian warnings are joined into one event, the input gives the earliest start and the whole count under both agencies' names. A sentence that names only one of them is dropped, and one that passes links to both.
- No sentence speaks of deaths, damage, causes, advice, rank or weekdays, which no record here can support, and none holds a link or markup.

It does not check that a sentence reads the facts the right way round. A sentence can pass and still join true facts badly, which is why each one links to its records and the label on the page says what was checked.

## When something fails

The first model writes the brief. If it errors, takes over 12 seconds or has every sentence dropped, the second gets one try. If that fails too, the last good brief stands for six hours under its own time. After that the brief is each event's own headline and count, with no model. A model whose key isn't set is skipped.

Logs hold the status code or the kind of error. They never hold a key or anything a provider wrote back.

## Limits on spending

- An answer is kept for an hour for every visitor. The function runs in one region, so its cache is one cache whichever edge a visitor reaches, and it takes nothing from the request.
- No model is asked while the chosen records are unchanged, nor within three hours of the last attempt.
- At most 40 calls in a UTC day. The count is one small private file in Vercel Blob, written before the calls it covers and only if nobody else has written since it was read. If the count can't be read or written, no call is made.
- A request is refused above 16,000 bytes, so it can't pass 16,000 tokens, and a reply stops at 500 tokens.

At both models' list price of $0.10 per million tokens in and $0.50 out, checked on 23 December 2026, 40 calls a day would come to $0.08 a day, or $2.30 a month. Attempts three hours apart make at most 16 calls a day, which is under $1 a month. A real request is about 1,000 tokens.

Blob is free on Vercel's Hobby plan up to 2,000 writes a month, and going over stops Blob for 30 days, for every store that shares the allowance. So the same file counts its own writes. An attempt makes two, attempts are three hours apart, and at 500 writes in a UTC month there are no more writes or calls: the page shows the brief built from fields until the month ends.

## Your own keys

The page needs none. To host the brief as well, on your own Vercel project:

```sh
vercel link
vercel blob create-store world-watch-brief --access private
vercel env add OPENAI_API_KEY production --sensitive
vercel env add ANTHROPIC_API_KEY production --sensitive
```

The CLI asks for each value, so it stays out of your shell history. Either key alone works, and with neither the page shows the field-built brief. Deploy again after setting them. Set a spending limit in each provider's own console too. Keep keys out of every file here: `npm run audit:public` fails on anything shaped like one, and `npm run test:page` fails if one, or code that uses one, reaches the browser files.

## On your own computer

`npm run local` runs the same selection, prompt and check with a model on your computer. A brief there is attempted every five minutes when records change, with no cap, and a dropped sentence is shown with its reason instead of only being logged. Questions, event summaries and "what is new" exist only there: the hosted page takes nothing from a visitor.

## Choosing the model

GPT-6 Luna writes first and Claude Haiku 5.5 is the second try. On 23 December 2026 both got the same 6 real inputs, and every sentence was read against its records:

| | GPT-6 Luna | Claude Haiku 5.5 |
|---|---|---|
| Sentences written | 11 | 22 |
| Dropped by the check | 0 | 12 |
| Passed | 11 | 10 |
| Passed but wrong | 1 | 1 |
| Median time | 1.4 s (0.8 to 3.1) | 1.3 s (1.1 to 2.2) |
| Tokens per call, in and out | 461 and 132 | 879 and 268 |
| Cost per call at list price | $0.00011 | $0.00022 |

Six inputs is a small sample. The rule was fewest wrong sentences past the check, then fewest dropped, then speed, and dropped sentences decided it. Haiku told one event across several sentences, so the count of people shaken was usually lost. None of its dropped sentences contradicted a record.

Haiku also wrote from 14 more inputs. Across all 20 it wrote 75 sentences, 58 passed and 9 of those were wrong. All of those, and Luna's one, copied their record faithfully. The records were at fault: for an event with US and Canadian warnings they gave the American start time and count as the whole event's. That is corrected, and Haiku's 75 sentences checked against corrected records lose those 9 and keep the other 49. Each model then wrote 4 sentences from that evening's corrected records, and all 8 were right.
