import { describe, expect, it, vi } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readFileSync } from "node:fs";
import { canonicalOf, counterOf, displayOf, feedsFor, localDate } from "./versionStrings.mjs";

/**
 * ⛔⛔ **THREE COPIES OF THE VERSION STRINGS, AND ONE HAD DRIFTED.**
 *
 * `version-sync.mjs` and `publish.mjs` both read the counter as
 * `Number(v.counter ?? 1)`. `release.mjs`'s own `canonicalOf` read `x.counter`
 * **raw**. `version-sync` validates `counter` only when it is PRESENT — an
 * absent one is legal — so the same `version.json` produced `0.5.0-beta.1` from
 * two tools and `0.5.0-beta.undefined` from the third.
 *
 * ⚠⚠ **And the reachable path already exists.** `release.mjs current` cuts the
 * current version unchanged, and its case is literally `break;` — it assigns
 * nothing, so `next` carries whatever `version.json` had. `to = canonicalOf(next)`
 * becomes the **git tag** and the CHANGELOG heading. It was safe only because
 * `version.json` happens to carry a counter today. That is the same shape as
 * Redline cutting `0.7.0-beta.undefined`.
 *
 * ⚠ The repair is one definition, not three corrected ones: *a defect repaired
 * in every copy is still three copies.*
 */
describe("⛔ one definition of the version strings", () => {
  const V = (o: Record<string, unknown>) => o as never;

  /**
   * ⚠⚠ **THE MEANING OF AN ABSENT COUNTER CHANGED, 2026-09-14.** It used to mean
   * "the first build" and rendered `.1`. Since the counter was dropped
   * family-wide it means "no counter" — `0.5.0-beta` — and that is how every NEW
   * cut is written. What must NOT come back is `undefined`, which is what this
   * test was originally written against.
   */
  it("⛔ an ABSENT counter means no counter, and never `undefined`", () => {
    expect(canonicalOf(V({ version: "0.5.0", channel: "beta" }))).toBe("0.5.0-beta");
    expect(displayOf(V({ version: "0.5.0", channel: "beta" }))).toBe("0.5.0 B");
    expect(counterOf(V({ version: "0.5.0", channel: "beta" }))).toBe(1);
  });

  it("⚠ a present counter is used", () => {
    // Vacuity for the case above: a function hard-coding 1 would pass it.
    expect(canonicalOf(V({ version: "0.5.0", channel: "beta", counter: 4 }))).toBe("0.5.0-beta.4");
    expect(displayOf(V({ version: "0.5.0", channel: "beta", counter: 4 }))).toBe("0.5.0 B4");
  });

  it("⚠ every channel, both forms", () => {
    const cases: [Record<string, unknown>, string, string][] = [
      [{ version: "1.2.3", channel: "release", counter: 1 }, "1.2.3", "1.2.3 R"],
      [{ version: "1.2.3", channel: "dev" }, "1.2.3-dev", "1.2.3 D"],
      [{ version: "1.2.3", channel: "rc", counter: 2 }, "1.2.3-rc.2", "1.2.3 RC2"],
      [{ version: "1.2.3", channel: "beta", counter: 7 }, "1.2.3-beta.7", "1.2.3 B7"],
    ];
    for (const [v, canon, disp] of cases) {
      expect(canonicalOf(V(v)), `canonical of ${JSON.stringify(v)}`).toBe(canon);
      expect(displayOf(V(v)), `display of ${JSON.stringify(v)}`).toBe(disp);
    }
  });

  /**
   * ⛔ The guard against the copies coming back. A tool that builds the string
   * itself is how this drifted the first time, and nothing would notice the
   * second — the two spellings agree until a counter goes missing.
   */
  it("⛔ no release tool builds the version string itself", () => {
    const TOOLS = ["release.mjs", "publish.mjs", "version-sync.mjs"];
    const offenders: string[] = [];
    for (const t of TOOLS) {
      const src = readFileSync(new URL(`./${t}`, import.meta.url) as never, "utf8") as string;
      // The shape of a hand-rolled canonical: a channel test producing `-dev`
      // or a `-${...}.${...}` suffix, outside versionStrings.mjs itself.
      const code = src
        .split("\n")
        .filter((l) => !l.trimStart().startsWith("*") && !l.trimStart().startsWith("//"))
        .join("\n");
      if (/channel === "dev"\s*\?/.test(code) || /-\$\{v?\.?channel\}\.\$\{/.test(code)) offenders.push(t);
    }
    expect(offenders, "these build a version string instead of importing one").toEqual([]);
  });

  it("⚠ and all three import it", () => {
    // Vacuity for the scan above: a tool that stopped using version strings at
    // all would also have no hand-rolled copy.
    for (const t of ["release.mjs", "publish.mjs", "version-sync.mjs"]) {
      const src = readFileSync(new URL(`./${t}`, import.meta.url) as never, "utf8") as string;
      expect(src, `${t} no longer imports the shared definition`).toMatch(/from "\.\/versionStrings\.mjs"/);
    }
  });
});

/**
 * ⛔⛔ **THE DATE IS THE PROJECT'S, NOT THE BUILDER'S.**
 *
 * `toISOString()` is UTC and stamped 0.6.0 B1 as 2026-09-15 for a cut made at
 * 17:36 PDT on the 14th. The first repair used the BUILDER's timezone — right on
 * a laptop in Portland, wrong in CI, which runs in UTC and builds everything that
 * ships. ⚠ So the fix did not reach the artefacts; the ones on dl.amalgative.com
 * were stamped by a runner.
 *
 * Pinned to Pacific. These assertions are the reason it cannot regress to either
 * mistake: a UTC builder and a Tokyo builder must agree with a Portland one.
 */
describe("⛔ localDate is pinned to the project's timezone", () => {
  /** 2026-09-15 00:36 UTC — the evening of the 14th in Portland. */
  const EVENING_CUT = new Date("2026-09-15T00:36:00Z");

  it("⛔⛔ an evening Pacific cut is dated that day, not the next", () => {
    expect(localDate(EVENING_CUT)).toBe("2026-09-14");
  });

  it("⚠ the ISO shape is exact — it feeds tags and filenames", () => {
    expect(localDate(EVENING_CUT)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  /**
   * ⚠⚠ The control that makes the rest mean something: if this were the BUILDER's
   * timezone rather than a pinned one, `process.env.TZ` would change the answer.
   */
  it("⛔ the builder's timezone does not change the answer", () => {
    const was = process.env.TZ;
    try {
      const seen = new Set<string>();
      for (const tz of ["UTC", "Asia/Tokyo", "Europe/Berlin", "America/Los_Angeles"]) {
        process.env.TZ = tz;
        seen.add(localDate(EVENING_CUT));
      }
      expect([...seen], "a builder's timezone changed the release date").toEqual(["2026-09-14"]);
    } finally {
      if (was === undefined) delete process.env.TZ;
      else process.env.TZ = was;
    }
  });

  it("⚠ a morning Pacific cut is the same day in both zones — the easy case still holds", () => {
    expect(localDate(new Date("2026-09-14T17:00:00Z"))).toBe("2026-09-14");
  });
});

/**
 * ⛔⛔ **A DEGRADED DATE SHIPS A BETA THAT NEVER EXPIRES.**
 *
 * `localDate` assembled its result with `?? ""` for a missing part, so anything
 * unexpected from `Intl` produced `"--"` **silently**. That does not stay a
 * display bug for one line:
 *
 * ```
 * Date.parse("--" + "T00:00:00Z")  ->  NaN
 * NaN + expiryDays * 86_400_000    ->  NaN
 * Date.now() > NaN                 ->  false, forever
 * ```
 *
 * ⚠ So the failure direction was the dangerous one — not a build that refuses,
 * but a beta that runs unbounded, on whichever machine had the wrong node. The
 * tests above all pass under the degrading version, because this machine's Intl
 * is fine; every one of them asks what a WORKING Intl returns. These ask what
 * happens when it does not, which is the only question the old code got wrong.
 */
describe("⛔ localDate refuses rather than degrades", () => {
  /**
   * ⚠ The module must be imported FRESH and called WHILE the stub is in place:
   * the zone probe memoises after its first pass, and it runs when `localDate`
   * is called rather than when the module loads. Restoring `Intl` before the
   * call — or reusing the instance the tests above already warmed — makes both
   * of these pass against the degrading version.
   */
  const failureUnder = async (fake: unknown): Promise<string | null> => {
    const real = globalThis.Intl.DateTimeFormat;
    globalThis.Intl.DateTimeFormat = fake as typeof real;
    try {
      vi.resetModules();
      const { localDate: fresh } = await import("./versionStrings.mjs");
      try {
        fresh();
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    } finally {
      globalThis.Intl.DateTimeFormat = real;
      vi.resetModules();
    }
  };

  it("⛔⛔ throws when the zone is ignored — it does not quietly stamp UTC", async () => {
    const real = globalThis.Intl.DateTimeFormat;
    // Exactly what a node without full ICU does: the zone asked for is not the zone used.
    const message = await failureUnder(function (loc: string, opts: Record<string, unknown>) {
      return new real(loc, { ...opts, timeZone: "UTC" });
    });
    expect(message, "a UTC fall back was accepted, restoring the shipped-date bug").toMatch(
      /not honoured/,
    );
  });

  it("⛔ throws when the parts are unusable — it does not return a malformed date", async () => {
    const message = await failureUnder(function () {
      return { formatToParts: () => [] };
    });
    expect(message, "an unusable Intl produced a date string instead of failing").toMatch(
      /cannot form a date/,
    );
  });

  /**
   * ⚠ The consequence, pinned rather than described — this is what the throw buys.
   * If anyone ever restores a fallback, this states the cost in the failure message.
   */
  it("⚠⚠ a malformed date would make EXPIRES_AT_MS never elapse", () => {
    const basis = Date.parse("--" + "T00:00:00Z");
    const expiresAt = basis + 45 * 86_400_000;
    expect(Number.isNaN(expiresAt)).toBe(true);
    expect(Date.now() > expiresAt, "a NaN expiry compares false, so the beta never expires").toBe(
      false,
    );
  });
});

/**
 * ⛔⛔ **WHICH FEEDS A BUILD CAN READ — the half that made RC and release
 * unreachable.** A build polls ONE feed, so a manifest written only to its own
 * channel meant a beta install never saw an RC and an RC install never saw a
 * release. The check SUCCEEDED and found nothing, which is indistinguishable from
 * being up to date.
 *
 * ⚠⚠ Added because collapsing `feedsFor` to `[channel]` broke NOTHING — 39 tests
 * passed against the mutant. The multi-feed write had no coverage at all, so the
 * fix could have been reverted by anyone tidying and no one would have known.
 */
describe("⛔ feedsFor — cumulative, and forward-only", () => {
  it("a beta build reads only beta", () => {
    expect(feedsFor("beta")).toEqual(["beta"]);
  });

  it("⛔ an rc build reads beta AND rc — otherwise a beta tester is never offered the rc", () => {
    expect(feedsFor("rc")).toEqual(["beta", "rc"]);
  });

  it("⛔ a release build reads all three", () => {
    expect(feedsFor("release")).toEqual(["beta", "rc", "release"]);
  });

  /**
   * ⚠⚠ FORWARD-ONLY is the property that makes one bucket safe for both. If a
   * beta feed contained releases, or a release install read a later beta, a
   * production install could be walked backwards onto a pre-release.
   */
  it("⛔ no feed list offers a channel EARLIER than its own to a later one", () => {
    const order = ["beta", "rc", "release"];
    for (const ch of order) {
      const feeds = feedsFor(ch);
      expect(feeds[feeds.length - 1], `${ch} must read its own feed last`).toBe(ch);
      expect(feeds, `${ch} must not read a LATER channel`).toEqual(order.slice(0, order.indexOf(ch) + 1));
    }
  });

  it("⚠ dev is alone — a dev build is not on the ladder", () => {
    expect(feedsFor("dev")).toEqual(["dev"]);
  });
});
