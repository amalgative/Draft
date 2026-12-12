// @ts-expect-error no @types/node in this app tsconfig; see `privateRoot.ts`.
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "vitest";
import { extractPath, privateAbsence } from "./privateRoot";

export {
  JOB,
  PRIVATE_FIXTURES_ENV,
  corpusPath,
  extractPath,
  homePath,
  privateAbsence,
  privatePath,
  privateRoot,
  realName,
} from "./privateRoot";

/**
 * **The vitest half of the private root** — see `privateRoot.ts` for where the files are
 * and why they are not in the repository.
 *
 * ## ⚠⚠ Why `describePrivate` does not simply call `describe.skipIf`
 *
 * **vitest runs a skipped suite's body.** It has to, to list the tests inside it as
 * skipped — measured 2026-10-10 on vitest 4.1.11: a `describe.skip` factory ran, and
 * its `it` bodies did not. So a suite whose BODY reads an absent fixture — a `for` over
 * the extract's rows that declares one test per drawing, the common shape here — throws
 * while it is being skipped, and fails the file.
 *
 * `describePrivate` therefore never calls the body when a file is missing. It declares
 * ONE skipped test in its place, whose NAME is the reason — the root it looked in and
 * the variable that moves it — so a skip is never silent.
 *
 * ⚠ The cost, stated: without the root a suite declares one test, not its usual
 * number, so a public clone DECLARES fewer tests than a machine that has the root.
 * `tools/testCensus.mjs` knows that and says so rather than calling it a loss.
 */
export function describePrivate(name: string, paths: readonly string[], fn: () => void): void;
export function describePrivate(name: string, paths: readonly string[], options: SuiteOptions, fn: () => void): void;
export function describePrivate(name: string, paths: readonly string[], a: SuiteOptions | (() => void), b?: () => void): void {
  const [options, fn] = typeof a === "function" ? [undefined, a] : [a, b!];
  const absent = privateAbsence(paths);
  if (absent === null) {
    if (options === undefined) describe(name, fn);
    else describe(name, options, fn);
  } else describe(name, () => it.skip(`SKIPPED: ${absent}`, () => {}));
}

/** One test that needs private files: skipped, with the reason as its name, when they are absent. */
export function itPrivate(name: string, paths: readonly string[], fn: () => unknown, timeout?: TestTimeout): void {
  const absent = privateAbsence(paths);
  if (absent === null) it(name, fn, timeout);
  else it.skip(`${name} — SKIPPED: ${absent}`, () => {});
}

/** A suite's options as vitest takes them (`describe(name, { timeout }, fn)`). */
type SuiteOptions = { timeout?: number };
/** A test's timeout, as vitest's `it(name, fn, timeout)` takes it. */
type TestTimeout = number;

/**
 * **`describePrivate` / `itPrivate` in the shape of vitest's own `describe.skipIf(cond)(…)`**,
 * so a gate converted from that form keeps its name, options and body where they were:
 *
 *     withPrivate([CORPUS]).describe("⛔ the real drawings", { timeout: 60_000 }, () => { … });
 *     withPrivate([TWIN]).it("⛔ DWG and DXF agree", () => { … });
 *
 * Exactly `describePrivate` and `itPrivate`: every path present → vitest's own `describe` /
 * `it`, unchanged; any absent → ONE skipped test titled `SKIPPED: private fixtures absent
 * under <root> (…)`, and the body is never run (see above for why it must not be).
 *
 * ⛔ The gate for a PRIVATE FIXTURE goes through here or `describePrivate` / `itPrivate`, never
 * through a bare `describe.skipIf(!existsSync(…))`: that skips with no reason a reader of a
 * public clone can see. `tools/skipCensus.test.ts` refuses the bare form.
 */
export function withPrivate(paths: readonly string[]) {
  return {
    describe(name: string, a: SuiteOptions | (() => void), b?: () => void): void {
      if (typeof a === "function") describePrivate(name, paths, a);
      else describePrivate(name, paths, a, b!);
    },
    it(name: string, fn: () => unknown, timeout?: TestTimeout): void {
      itPrivate(name, paths, fn, timeout);
    },
  };
}

/**
 * **A skip for a reason that is NOT a private fixture**, with the reason in the skipped tests'
 * names: a generator that runs on request, a file the public snapshot leaves out, a released
 * build, data a real build wrote on this machine. `why` is the reason it cannot run, or
 * `null` (or `false`) when it can.
 *
 *     runUnless(process.env.GEN_DRAWINGS === "1" ? null : "a generator: set GEN_DRAWINGS=1").it(…)
 *
 * ⚠ Unlike `withPrivate`, a skipped SUITE still declares every test, as vitest's own
 * `describe.skip` does (its body is collected; nothing it reads is missing), with the reason
 * on the suite's name — so `tools/testCensus.mjs`'s per-file declared counts do not move.
 */
export function runUnless(why: string | null | false) {
  const reason = why || null;
  return {
    describe(name: string, a: SuiteOptions | (() => void), b?: () => void): void {
      const [options, fn] = typeof a === "function" ? [undefined, a] : [a, b!];
      const d = reason === null ? describe : describe.skip;
      const title = reason === null ? name : `${name} — SKIPPED: ${reason}`;
      if (options === undefined) d(title, fn);
      else d(title, options, fn);
    },
    it(name: string, fn: () => unknown, timeout?: TestTimeout): void {
      if (reason === null) it(name, fn, timeout);
      else it.skip(`${name} — SKIPPED: ${reason}`, () => {});
    },
  };
}

/**
 * An extract that used to be `fixtures/<name>`, parsed — or `undefined` when the private
 * root does not hold it.
 *
 * ⚠ Typed `unknown`, which includes that `undefined`: every caller already cast the JSON
 * to its own row type, and that cast is now the claim that the file was there. Touch
 * the result only inside `describePrivate` / `itPrivate` naming the same file, or behind
 * an explicit `!== undefined`.
 */
export function privateJson(name: string): unknown {
  const path = extractPath(name);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
}

/** `privateJson`'s text twin, for the DXF extracts. */
export function privateText(name: string, encoding: "utf8" | "latin1" = "utf8"): string | undefined {
  const path = extractPath(name);
  return existsSync(path) ? (readFileSync(path, encoding) as string) : undefined;
}
