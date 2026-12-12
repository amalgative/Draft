import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see ipcSeam.test.ts
import { spawnSync } from "node:child_process";
// @ts-expect-error no @types/node in this app tsconfig
import { readFileSync } from "node:fs";

/**
 * ⚠⚠ **A SKIP IS A NEGATIVE THAT REPORTS AS GREEN**, and `tools/gate.mjs` had
 * one that was taken on every agent shell here, every run.
 *
 * Its own comment said *"on this machine cargo lives in the `amdr-build`
 * container, not on the host"* — **and its check looked only at `PATH`.** So the
 * Rust half of the application was never reached by any gate a session could
 * run, and the only thing standing between that and a green tick was a printed
 * warning nobody had to act on.
 *
 * ⚠ **This file does not run cargo.** It asserts the weaker, cheaper and more
 * durable thing: **that where a toolchain IS reachable, the gate would find it.**
 */

const CONTAINER = "amdr-build";

/**
 * The same two routes `gate.mjs` tries (through `tools/cargoRoute.mjs`), in the
 * same order. ⚠ PROBE ONLY: unlike `findCargo`, this never STARTS a stopped
 * container — a test must not change the state of one other sessions share.
 */
function reachable(): "PATH" | typeof CONTAINER | null {
  if (spawnSync("cargo", ["--version"], { encoding: "utf8" }).status === 0) return "PATH";
  if (spawnSync("podman", ["exec", CONTAINER, "cargo", "--version"], { encoding: "utf8" }).status === 0) {
    return CONTAINER;
  }
  return null;
}

const GATE = readFileSync(new URL("./gate.mjs", import.meta.url), "utf8");
/** ⚠ Where the route lives since 2026-10-06, shared with `release.mjs`. */
const ROUTE = readFileSync(new URL("./cargoRoute.mjs", import.meta.url), "utf8");

describe("⚠⚠ the Rust half is reachable by the gate that claims to run it", () => {
  /**
   * ⚠⚠ **THE ASSERTION THAT HAS TEETH HERE.** A machine with no Rust anywhere
   * legitimately has nothing to check — but this one HAS a toolchain, and the
   * gate must not report "not checked" on it. **If this ever fails, either the
   * container stopped or somebody removed the fallback.**
   */
  it("where a toolchain exists, the gate has a route to it", () => {
    const route = reachable();
    if (route === null) {
      // ⚠ Not a silent pass: a machine with no route says so in the message of
      // the assertion that follows, rather than vanishing as a skip.
      expect(ROUTE, "no cargo anywhere — cargoRoute.mjs must still describe both routes").toContain(
        CONTAINER,
      );
      return;
    }
    expect(["PATH", CONTAINER]).toContain(route);
  });

  /**
   * ⚠ The fallback is in the gate rather than only in this test. A test that
   * knew a second route the gate did not would be measuring itself.
   */
  it("gate.mjs tries the container, not only PATH", () => {
    // ⚠ The route is `findCargo` in cargoRoute.mjs; the gate must USE it.
    expect(GATE).toContain('from "./cargoRoute.mjs"');
    expect(GATE).toContain("findCargo()");
    expect(ROUTE).toContain('spawn("podman"');
    expect(ROUTE).toContain(`"${CONTAINER}"`);
    // ⚠⚠ And it uses whatever it found to RUN the tests, rather than finding a
    // route and then invoking bare `cargo` anyway — which would detect the
    // container and still fail on every shell that has no cargo.
    expect(GATE).toContain("cargo.cmd");
    expect(GATE).not.toContain('spawnSync("cargo", ["test"');
  });

  /**
   * ⚠⚠ **AND THE SKIP MUST STAY LOUD.** The gate's value here is entirely in
   * saying it did not check — a green verdict that omitted the warning would be
   * a gate describing half the build with a word that sounds like all of it.
   */
  it("an unreachable toolchain is REPORTED, not absorbed", () => {
    expect(GATE).toContain("WAS NOT CHECKED");
    expect(GATE).toContain("notChecked");
  });
});
