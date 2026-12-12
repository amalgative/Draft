import { SEALED_GLOBALS } from "./pluginSandbox";

/**
 * The seam between Draft and a running plugin.
 *
 * ⚠⚠ **AN INTERFACE, BECAUSE `Worker` DOES NOT EXIST IN THE TEST ENVIRONMENT.**
 * Measured before writing any of this: `typeof Worker` is `undefined` under
 * vitest and under bare node. **A host that constructed a `Worker` directly
 * would be invisible to the suite AND to the browser preview** — the gap this
 * repo has already shipped an unclosable app through.
 *
 * So everything that DECIDES anything takes a `PluginChannel`, and the only code
 * that touches `Worker` is `workerChannel` below, which decides nothing.
 */
export interface PluginChannel {
  /** Send one frame. Frames are strings for `frames.ts`'s reason: JSON in, JSON out. */
  post(frame: string): void;
  /** Called for every frame the plugin sends back. */
  onMessage(fn: (frame: string) => void): void;
  /** Stop it. ⚠ Must be safe to call twice — teardown races a plugin that is exiting. */
  terminate(): void;
}

/**
 * The source a plugin runs inside.
 *
 * ⚠⚠ **THE SEAL RUNS FIRST, BEFORE ANY PLUGIN CODE IS EVEN PARSED.** A seal
 * applied after `importScripts` or after an `eval` would be a seal the plugin
 * had already seen past. `pluginSandbox.ts` states exactly what this does and
 * does not close — **the filesystem is absent by construction; the network is a
 * barrier and not a proof.**
 *
 * ⚠ A CLASSIC worker script, so `delete` is NOT strict-mode: it fails silently
 * on a non-configurable binding rather than throwing. That is precisely the case
 * `sealScope`'s re-check exists for, and the reason that line is kept despite
 * being unreachable in the module that defines it.
 */
export function pluginBootstrap(body: string): string {
  return [
    "(function () {",
    "  'use strict';",
    // ⚠ Names are injected rather than hardcoded so the list has ONE home.
    `  var sealed = ${JSON.stringify(SEALED_GLOBALS)};`,
    "  for (var i = 0; i < sealed.length; i++) {",
    "    try { delete self[sealed[i]]; } catch (e) {}",
    "  }",
    // ⚠ Reported back, never asserted here: a plugin host that refused to start
    // because one binding survived would be unusable on a runtime we have not
    // met. The HOST decides what to do about a survivor.
    "  var survived = [];",
    "  for (var j = 0; j < sealed.length; j++) {",
    "    if (sealed[j] in self) survived.push(sealed[j]);",
    "  }",
    "  self.postMessage(JSON.stringify({ t: 'ready', survived: survived }));",
    "  self.onmessage = function (e) {",
    "    try {",
    "      __pluginFrame(e.data, function (out) { self.postMessage(out); });",
    "    } catch (err) {",
    // ⚠ NEVER throws out of the handler. An unhandled rejection in a worker is
    // the thing nobody sees — the same argument `handleFrame` carries.
    "      self.postMessage(JSON.stringify({ t: 'error', detail: String(err) }));",
    "    }",
    "  };",
    body,
    "})();",
  ].join("\n");
}

/**
 * A real Web Worker. ⚠ The ONLY thing here that touches `Worker`, and it decides
 * nothing — every rule lives in the testable half.
 */
export function workerChannel(source: string): PluginChannel {
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  const worker = new Worker(url);
  // ⚠ Revoked immediately: the worker holds its own reference once constructed,
  // and a blob URL left alive is a leak per plugin per reload.
  URL.revokeObjectURL(url);
  let stopped = false;
  return {
    post: (frame) => {
      if (!stopped) worker.postMessage(frame);
    },
    onMessage: (fn) => {
      worker.onmessage = (e: MessageEvent) => fn(String(e.data));
    },
    terminate: () => {
      if (stopped) return;
      stopped = true;
      worker.terminate();
    },
  };
}
