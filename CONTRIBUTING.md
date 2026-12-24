# Contributing

The front page is a static globe. The operator console behind it is a paused, unfinished prototype. Read [AGENTS.md](AGENTS.md), [the handoff](docs/HANDOFF.md), [the vision](docs/VISION.md) and [TODO.md](TODO.md) first. Code is MIT and contributions are accepted under the same licence. Data, map and type keep the terms listed in the README.

Choose a bounded task and state which files or responsibility you own. If several people or agents are working, coordinate changes to shared server/client modules and migrations. Do not revert another contributor's edits or silently expand the task into deployment.

Use Node.js 24, `npm ci`, `npx playwright install chromium`, then `npm run check`, `npm test`, `npm run build` and `npm run audit:public`. Tests use fixtures and disposable stores. Optional live/browser/Codex host checks must be described separately and require the relevant operator authorization.

For a change, explain the problem, expected behaviour, affected paths, validation and remaining limits. Test the failure or user outcome, not a copy of the implementation. A source adapter needs synthetic fixtures, rights/attribution notes, native identity/update semantics and a real usefulness evaluation before being called live.

Do not commit provider manifests, credentials, raw source captures, runtime state, screenshots of private data or operational database exports. Use `.env.example` and safe generic configuration examples. Publish only reviewed evidence that can be redistributed.

On 23 December 2026 the owner resumed public hosting of the static page and one model job, the [brief](docs/brief.md). On 24 December he asked for one schedule, the [feeds](docs/feeds.md). Collection, the worker and all other model calls remain paused unless the owner explicitly resumes them. No model calls, schedule activation, supervisor installation, paid fallback or deployment is implied by a source change. See [pause and resume](docs/paused.md).
