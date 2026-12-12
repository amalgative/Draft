import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readFileSync, readdirSync } from "node:fs";
import { liveDriver, noteBridgeEcho, setLiveDriver } from "./live";
import type { BridgeDriver } from "./driver";

/**
 * ⚠⚠ **THE BRIDGE IS WIRED TO THE APP, WHICH IT WAS NOT.**
 *
 * On 2026-09-06 `MCPBRIDGE` stored an endpoint, echoed *"AI bridge on"*, and
 * `startBridge` had **no caller anywhere in `src/`**. The transport, the frames,
 * the protocol, the consent store and the standalone server were all real,
 * correct and tested — and nothing dialled. **A switch that turns nothing on is
 * worse than an absent feature: it is a feature that reports success.**
 *
 * ⚠ Every test in `src/bridge/` passed throughout. They tested the components;
 * nothing tested that anything USED them. **This file asks the question those
 * could not: what actually calls this?**
 */

/**
 * ⚠⚠ **`decodeURIComponent`, because this repo lives at `~/Dev/Amalgative Draft`
 * and `URL.pathname` percent-encodes the space.** Without it `readdirSync` gets
 * `Amalgative%20Draft`, finds nothing, and every assertion below reports "no
 * callers" — **a guard failing for a reason that has nothing to do with what it
 * guards.** `versionDrift.test.ts` was defeated by the same space, in the
 * sibling's directory name, and skipped four tests reporting "no checkout".
 *
 * ⚠ `node:url` is avoided rather than suppressed here, per that file's note.
 */
const SRC = decodeURIComponent(new URL("../", import.meta.url).pathname);

/** Every `.ts`/`.tsx` under `src/`, with its text. */
function sources(dir: string, out: [string, string][] = []): [string, string][] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = `${dir}${e.name}`;
    if (e.isDirectory()) sources(`${full}/`, out);
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
      out.push([full.slice(SRC.length), readFileSync(full, "utf8")]);
    }
  }
  return out;
}

/**
 * Files that CALL `name`, ignoring the module that exports it.
 *
 * ⚠ A call, not a mention: `startBridge(` rather than `startBridge`. An import
 * line, a comment or a doc reference is not a caller, and the defect this file
 * exists for looked exactly like a well-referenced symbol.
 */
function callersOf(name: string, home: string): string[] {
  return sources(SRC)
    .filter(([path]) => path !== home)
    .filter(([, text]) => text.includes(`${name}(`))
    .map(([path]) => path);
}

describe("the bridge is reachable from the running app", () => {
  it("⚠⚠ the scan can READ the tree — a guard that finds nothing must say why", () => {
    // The first version of this file returned [] for every query because the
    // path was percent-encoded, and reported the defect it was written to catch
    // while the code was correct. A guard whose negative is indistinguishable
    // from a broken instrument is worth nothing.
    const all = sources(SRC);
    expect(all.length).toBeGreaterThan(200);
    expect(all.some(([p]) => p === "bridge/socket.ts")).toBe(true);
  });

  it("⚠⚠ `startBridge` is CALLED by something outside the bridge", () => {
    // The defect, in one assertion. Without a caller the endpoint is stored,
    // the drafter is told it is on, and no socket is ever opened.
    expect(callersOf("startBridge", "bridge/socket.ts")).not.toEqual([]);
  });

  it("⚠⚠ `noteBridgeEcho` is CALLED — the second seam, and the worse one", () => {
    // `BridgeDriver.note` says "the app calls this from its own onEcho". A
    // bridge that connects without this attributes nothing: every command's
    // output reaches the log and the run reports empty, which LOOKS like it
    // works and is harder to diagnose than a bridge that does not connect.
    expect(callersOf("noteBridgeEcho", "bridge/live.ts")).not.toEqual([]);
  });

  it("⚠⚠ and the chain REACHES THE SHELL — a bridge file calling its neighbour is not wiring", () => {
    /**
     * ⚠ My first version of this asserted `startBridge` itself had a caller
     * outside `bridge/`, and it failed on correct code: `startBridge` is called
     * by `useMcpBridge`, which IS a bridge file. **The assertion was wrong, not
     * the wiring** — what makes the app reachable is that the shell calls the
     * hook, not which directory the socket call sits in.
     *
     * So the property is stated where it is true: **`useMcpBridge` is the seam,
     * and something outside `bridge/` must call it.** Without that, every module
     * here is a well-tested island.
     */
    const outside = callersOf("useMcpBridge", "bridge/useMcpBridge.ts").filter(
      (p) => !p.startsWith("bridge/"),
    );
    expect(outside).not.toEqual([]);
    expect(callersOf("noteBridgeEcho", "bridge/live.ts").some((p) => !p.startsWith("bridge/"))).toBe(
      true,
    );
  });
});

describe("the live driver holder", () => {
  const fake = () => {
    const seen: [string, string][] = [];
    return { seen, driver: { note: (t: string, k: string) => seen.push([t, k]) } };
  };

  it("forwards an echo to the installed driver", () => {
    const { seen, driver } = fake();
    setLiveDriver(driver as unknown as BridgeDriver);
    noteBridgeEcho("drawn", "info");
    expect(seen).toEqual([["drawn", "info"]]);
    setLiveDriver(null);
  });

  it("⚠ is a NO-OP when nothing is listening, which is the ordinary case", () => {
    // Most sessions never turn the bridge on. A tap that threw or logged when
    // nothing was installed would make the common case the noisy one.
    setLiveDriver(null);
    expect(() => noteBridgeEcho("drawn", "info")).not.toThrow();
    expect(liveDriver()).toBeNull();
  });

  it("⚠ passes every kind through — the driver decides what to keep", () => {
    // `prompt` and `input` are dropped by `BridgeDriver.note`, not here, so the
    // decision stays in one place rather than two that can disagree.
    const { seen, driver } = fake();
    setLiveDriver(driver as unknown as BridgeDriver);
    for (const k of ["prompt", "input", "info", "error"] as const) noteBridgeEcho("x", k);
    expect(seen.map(([, k]) => k)).toEqual(["prompt", "input", "info", "error"]);
    setLiveDriver(null);
  });
});
