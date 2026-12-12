import { describe, expect, test } from "vitest";
import { SEALED_GLOBALS, sealScope, survivorsIn } from "./pluginSandbox";

/**
 * The plugin seal.
 *
 * ⚠⚠ **What this proves and what it does not.** It proves the named bindings are
 * gone from a scope. It does NOT prove a plugin cannot reach the network — a
 * nested worker gets fresh globals, and `tauri.conf.json` carries `csp: null`,
 * so the honest claim is a barrier rather than a boundary. `pluginSandbox.ts`
 * says so at length and this file will not restate it as more than it is.
 */
const scopeOf = (names: string[]): Record<string, unknown> =>
  Object.fromEntries(names.map((n) => [n, () => "reachable"]));

describe("the seal removes what it names", () => {
  test("every sealed global is gone, and reports as removed", () => {
    const scope = scopeOf([...SEALED_GLOBALS]);
    const removed = sealScope(scope);
    expect(survivorsIn(scope)).toEqual([]);
    expect(removed.sort()).toEqual([...SEALED_GLOBALS].sort());
  });

  test("⚠⚠ `Worker` is sealed — without it every other line is decorative", () => {
    // A plugin could spawn a NESTED worker whose scope is fresh and has `fetch`
    // back. A seal with a hole that restores the whole surface is worse than no
    // seal, because it reads as one.
    expect(SEALED_GLOBALS).toContain("Worker");
    expect(SEALED_GLOBALS).toContain("importScripts");
  });

  test("⚠ the direct network bindings are all named", () => {
    // Missing one of these is missing the whole point; they are cheap to list
    // and expensive to omit.
    for (const n of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource"]) {
      expect(SEALED_GLOBALS).toContain(n);
    }
  });

  test("leaves everything else alone", () => {
    const scope = { ...scopeOf([...SEALED_GLOBALS]), Math, JSON, postMessage: () => {} };
    sealScope(scope);
    expect("Math" in scope).toBe(true);
    expect("JSON" in scope).toBe(true);
    // ⚠ `postMessage` is how a plugin talks to Draft at all. Sealing it would
    // produce a plugin that cannot be reached rather than one that is contained.
    expect("postMessage" in scope).toBe(true);
  });

  test("⚠ a scope that never had a binding is not a failure", () => {
    // A runtime without `SharedWorker` is ordinary. A seal that threw on an
    // absent name would refuse to start on a browser it had not met.
    const scope = scopeOf(["fetch"]);
    expect(sealScope(scope)).toEqual(["fetch"]);
    expect(survivorsIn(scope)).toEqual([]);
  });

  test("is idempotent", () => {
    const scope = scopeOf([...SEALED_GLOBALS]);
    sealScope(scope);
    expect(sealScope(scope)).toEqual([]);
    expect(survivorsIn(scope)).toEqual([]);
  });

  test("⚠⚠ a NON-CONFIGURABLE binding is reported as surviving, never as removed", () => {
    // The worst possible outcome on this page is a seal that reports success
    // over a binding still present. `delete` fails SILENTLY on a
    // non-configurable property in sloppy mode, so the seal re-checks.
    const scope: Record<string, unknown> = {};
    Object.defineProperty(scope, "fetch", { value: () => "still here", configurable: false });
    expect(sealScope(scope)).toEqual([]);
    expect(survivorsIn(scope)).toEqual(["fetch"]);
  });

  test("⚠ survivorsIn is what a caller acts on, and it is the whole check", () => {
    const scope = scopeOf(["fetch", "Worker"]);
    delete scope.fetch;
    expect(survivorsIn(scope)).toEqual(["Worker"]);
  });
});
