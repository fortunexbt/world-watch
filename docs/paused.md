# Paused operation

On 23 December 2026 the owner resumed two things. The first is public hosting of the static page, the globe built by `npm run build:static`, which reads the public feeds in the reader's browser. The second is one model job, the short cited [brief](brief.md) that `api/brief.ts` writes beside it. Everything else stays as the owner paused it on 21 October 2026: collection, the worker, the D1 app, the launchd job, their schedules, the hosted console and every other model call.

On 24 December 2026 the owner asked for a third: one scheduled GitHub Action that publishes the page's copy of the feeds and the Atom [feeds](feeds.md). It has no key, no database and no model, and shares nothing with the paused collector. None of the three authorizes resuming anything else.

At shutdown, the dedicated local launchd worker was stopped and persistently disabled. The remote collector's schedules were emptied and its explicit pause guard was deployed. Queued work, local spools, the budget ledger and private configuration were preserved. The hosted private application and database were retained. These are shutdown observations, not a continuously refreshed service-health report.

## Before restarting anything that is still paused

1. Obtain an explicit decision to resume and identify the intended environment. Do not point a fresh clone at somebody else's deployment.
2. Inventory that environment's supervisor, schedules, durable jobs and unsent spools. Back up state before migrations or queue changes.
3. Address the obsolete bootstrap brief bug in `src/server/brief.ts`; require a regression that counts model calls.
4. Review source usefulness and current access/reuse terms. Disable low-value feeds through an audited policy change; do not delete queued work silently.
5. Supply distinct scoped application credentials. Provision hosting metadata locally, keeping `.openai/` ignored. Never copy subscription auth into deployments or source.
6. Run checks and disposable recovery tests. On the actual inference host, verify supported sign-in and isolation before any model work.
7. Set request/token ceilings, retention and storage limits. Verify old work can be recovered after quota interruption without a catch-up storm.
8. Start one worker under one supervisor. Re-enable collection separately and verify an actual scheduled cycle. An installed schedule is not proof of execution.
9. Observe useful source-to-map events and an operator investigation before expanding coverage.

Preserve state during pauses. Do not clear spools, recreate databases, drop leases or rotate away a credential needed for recovery as a shortcut. Any destructive retention or migration needs a scoped plan and a tested restore path.
