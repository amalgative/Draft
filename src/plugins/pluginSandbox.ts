/**
 * What a plugin can reach — and, precisely, what it cannot.
 *
 * ⚠⚠ **READ THIS BEFORE REPEATING ITS PROMISE. Two of the three sentences a
 * previous version of this design carried were wrong**, and the error travelled
 * through a scope document, a ruling and a later decision, because nobody
 * checked that a Web Worker lacks `fetch`. **It does not.**
 *
 * ```
 * filesystem  ABSENT BY CONSTRUCTION      a worker has no Tauri `invoke` unless
 *                                         handed one, and `invoke` is Draft's
 *                                         only route to disk
 *
 * network     ABSENT UNLESS SOMEONE       the globals below are deleted before
 *             GETS CLEVER                 plugin code loads; a NESTED worker
 *                                         gets fresh ones, and
 *                                         `tauri.conf.json` has `csp: null`
 * ```
 *
 * ⚠⚠ **The second row is a BARRIER, not a proof, and the difference is the
 * whole point.** It is stronger than a policy check — nothing has to remember to
 * call it, and a plugin cannot re-enter a scope that no longer holds the binding
 * — **but "I could not think of a path around it" is the argument this project
 * distrusts most, and it is the only argument available here.**
 *
 * ⚠ **The one true by-construction answer is a CSP `connect-src` allowlist**,
 * which is a `tauri.conf.json` change and binds Draft's own updater and
 * licensing as well. That is a decision about the application, not about
 * plugins, and it is open.
 *
 * **So: a plugin the drafter installed cannot reach their disk. It can be made
 * to reach the network by an author who is trying to.** State it that way.
 */

/**
 * The bindings removed from a plugin's scope before its code runs.
 *
 * ⚠⚠ **`Worker` is on this list and it is the load-bearing entry.** Without it
 * every other line is decorative: a plugin could spawn a NESTED worker, whose
 * global scope is fresh and has `fetch` back. **A seal with a hole that restores
 * the whole surface is worse than no seal, because it reads as one.**
 *
 * ⚠ `importScripts` for the same reason at one remove — it pulls arbitrary code
 * into this scope from a URL, which is both a fetch and an execution.
 */
export const SEALED_GLOBALS: readonly string[] = [
  // Network, directly.
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "sendBeacon",
  "BroadcastChannel",
  "WebTransport",
  "RTCPeerConnection",
  "RTCDataChannel",
  // Network, at one remove.
  "importScripts",
  "Worker",
  "SharedWorker",
  // Storage a plugin could use to smuggle state past a reload, and which the
  // drafter has no way to inspect or clear.
  "indexedDB",
  "caches",
  "localStorage",
  "sessionStorage",
];

/**
 * Remove every sealed binding from a scope. Returns what was actually removed.
 *
 * ⚠ **Returns rather than asserts.** A runtime that never had `SharedWorker` is
 * not a failure, and a seal that threw on an absent binding would be a plugin
 * host that refused to start on a browser it had not met. **What matters is that
 * nothing on the list SURVIVES, which is what the caller checks.**
 *
 * ⚠ `delete` on the worker's global object is the mechanism: a plugin's
 * unqualified `fetch(...)` resolves through the scope chain to that object, and
 * a name that is not there is a `ReferenceError` rather than a call.
 */
export function sealScope(scope: Record<string, unknown>): string[] {
  const removed: string[] = [];
  for (const name of SEALED_GLOBALS) {
    if (!(name in scope)) continue;
    try {
      delete scope[name];
      /**
       * ⚠ Confirm rather than assume: a seal reporting success over a binding
       * still present is the worst outcome on this page.
       *
       * ⚠⚠ **A mutant that removed this re-check SURVIVED, and the reason is
       * worth knowing rather than patching.** This module is an ES module and so
       * is strict, where `delete` on a non-configurable property THROWS — the
       * `catch` below already handles it, and the re-check is unreachable here.
       *
       * **It is kept for where this logic is going.** The seal has to run inside
       * the worker, and a CLASSIC worker script is NOT strict: there `delete`
       * fails silently and this line is the only thing between a false report
       * and a binding that is still callable. **`survivorsIn` is the check a
       * caller must actually act on, and it is tested against exactly that case.**
       */
      if (!(name in scope)) removed.push(name);
    } catch {
      // A frozen or non-configurable global. Recorded by its ABSENCE from the
      // returned list, which `survivorsIn` is what the caller acts on.
    }
  }
  return removed;
}

/** Sealed names still present. ⚠ Empty is the only acceptable answer. */
export const survivorsIn = (scope: Record<string, unknown>): string[] =>
  SEALED_GLOBALS.filter((name) => name in scope);
