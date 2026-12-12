/**
 * ⛔⛔ **THE `ws` PACKAGE, STUBBED, BECAUSE THE 3DM LIBRARY ASKS FOR IT AND
 * DRAFT IS A BROWSER.**
 *
 * The 3DM library's shipped Emscripten glue carries `require("ws")` for its Node
 * websocket transport. **`ws` is not a declared dependency of the `rhino3dm`
 * package (`dependencies` is absent) and is not installed**, so the specifier cannot
 * resolve anywhere — and Vite's `resolve.alias` points it here.
 *
 * ## ⚠⚠ `optimizeDeps.exclude` FIXED THE DEV SERVER AND LEFT THE SHIPPED APP BROKEN
 *
 * `vite.config.ts` met this on 2026-09-03, fixed `npm run dev` with
 * `optimizeDeps: { exclude: ["rhino3dm"] }`, and called it *"the fix rather than
 * a workaround"*. **`optimizeDeps` governs esbuild's DEV pre-bundling and does
 * nothing to the production rollup build** — which went on emitting a bare
 * `from"ws"` and `require("ws")` into `threeDmLoader-*.js`.
 *
 * **So every `.3dm` a drafter picked in the built app failed with
 * `TypeError: Module name, 'ws' does not resolve to a valid URL` — a raw
 * JavaScript error naming a websocket library, on an advertised format,
 * 100% of the time.** Driven on three McNeel samples of wildly different size;
 * the error precedes any parsing and names no file.
 *
 * ⚠⚠ **The comment that shipped the half-fix contains the lesson that would have
 * caught it**: *"Nothing in this project starts the thing it ships, and the one
 * process that would have caught this was too old to."* That was written about
 * the dev server. **The same sentence was true of the production bundle for
 * seven days and nobody read it twice.**
 *
 * ## ⚠ It THROWS rather than no-opping, deliberately
 *
 * Neither `ws` path can execute in a webview — the transport is behind
 * `ENVIRONMENT_IS_NODE` and the server path is a socket-server call a file parse
 * never makes. **So this is expected to be bundled and never entered.** A silent
 * empty object would make a future websocket path fail somewhere else with no
 * trace; *unbuilt is not the same as refused*, and this refuses out loud.
 */
function unavailable(): never {
  throw new Error(
    "rhino3dm asked for the Node `ws` package. Draft runs in a webview and has no " +
      "websocket transport — reading a .3dm never needs one, so this is a bug rather " +
      "than a missing feature.",
  );
}

class WsUnavailable {
  constructor() {
    unavailable();
  }
  static Server = WsUnavailable;
}

export default WsUnavailable;
export { WsUnavailable as WebSocket, WsUnavailable as Server };
