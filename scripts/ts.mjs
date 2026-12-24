// Lets Node run this repository's TypeScript as it is, with nothing installed: `node --import ./scripts/ts.mjs scripts/feeds.ts`.
// Node drops the types by itself. What it lacks is that `./x.js` and `./x` both mean `./x.ts` here.
import { registerHooks } from "node:module";

registerHooks({
  resolve(name, context, next) {
    if (/^\.\.?\//.test(name) && !/\.(json|mjs|ts)$/.test(name)) return next(`${name.replace(/\.js$/, "")}.ts`, context);
    return next(name, context);
  },
});
