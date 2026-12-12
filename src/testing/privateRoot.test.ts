import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see `privateRoot.ts`.
import { readFileSync } from "node:fs";
import { describePrivate, itPrivate, privateJson } from "./privateFixtures";
import { JOB, PRIVATE_FIXTURES_ENV, corpusPath, extractPath, privateAbsence, privateRoot, realName } from "./privateRoot";

declare const process: { env: Record<string, string | undefined> };

/**
 * The private root's own contract — `privateRoot.ts` and `privateFixtures.ts`.
 *
 * ⚠ Everything here runs WITHOUT the root, by pointing the variable at a path that does
 * not exist, so it holds on every machine.
 */

const NOWHERE = "/nonexistent/amdr-private-root-test";

describe("the private root", () => {
  const saved = process.env[PRIVATE_FIXTURES_ENV];
  afterEach(() => {
    if (saved === undefined) delete process.env[PRIVATE_FIXTURES_ENV];
    else process.env[PRIVATE_FIXTURES_ENV] = saved;
  });

  it("is the variable when set, without a trailing slash, and $HOME/Dev/Test files when not", () => {
    process.env[PRIVATE_FIXTURES_ENV] = `${NOWHERE}/`;
    expect(privateRoot()).toBe(NOWHERE);
    expect(corpusPath("a.dwg")).toBe(`${NOWHERE}/CAD/a.dwg`);
    expect(extractPath("dwg-lines-real.json")).toBe(`${NOWHERE}/draft-fixtures/dwg-lines-real.json`);
    delete process.env[PRIVATE_FIXTURES_ENV];
    expect(privateRoot()).toBe(`${(process.env.HOME ?? "").replace(/\/+$/, "")}/Dev/Test files`);
    process.env[PRIVATE_FIXTURES_ENV] = "  ";
    expect(privateRoot(), "a blank variable is unset, not the filesystem root").toMatch(/\/Dev\/Test files$/);
  });

  it("⚠ realName leaves a stand-in alone where the root holds no names — so the path it builds does not exist", () => {
    process.env[PRIVATE_FIXTURES_ENV] = NOWHERE;
    expect(realName(`${JOB}.dwg`)).toBe(`${JOB}.dwg`);
    expect(privateJson("dwg-lines-real.json")).toBeUndefined();
  });

  it("⚠ an absence names the root, the files and the variable that moves it", () => {
    process.env[PRIVATE_FIXTURES_ENV] = NOWHERE;
    const why = privateAbsence([extractPath("a.json"), extractPath("b.json"), extractPath("c.json"), extractPath("d.json")]);
    expect(why).toContain(`private fixtures absent under ${NOWHERE}`);
    expect(why).toContain("draft-fixtures/a.json");
    expect(why).toContain("+1 more");
    expect(why).toContain(PRIVATE_FIXTURES_ENV);
    expect(privateAbsence([])).toBeNull();
  });

  /**
   * ⚠⚠ **Two files share one string, and nothing else ties them.** The census excuses a
   * file's lower count only when its run shows the placeholder this helper names, by
   * matching text. If either side's wording drifts, a public clone's census reports
   * every private suite as a LOSS — or, worse, stops excusing nothing at all.
   */
  it("⚠⚠ the census looks for the exact words the placeholder carries", () => {
    const census = readFileSync(new URL("../../tools/testCensus.mjs", import.meta.url), "utf8") as string;
    const marker = /const PRIVATE_SKIP = "([^"]+)";/.exec(census)?.[1];
    expect(marker, "tools/testCensus.mjs no longer declares PRIVATE_SKIP").toBeDefined();
    process.env[PRIVATE_FIXTURES_ENV] = NOWHERE;
    expect(`SKIPPED: ${privateAbsence([extractPath("x.json")])}`).toContain(marker!);
  });
});

/**
 * ⛔⛔ **The reason `describePrivate` exists: vitest runs a skipped suite's BODY** to list
 * its tests. A body that read a missing extract would throw while being skipped.
 */
let bodyRan = false;
describePrivate("⚠ a private suite whose file is missing", [`${NOWHERE}/missing.json`], () => {
  bodyRan = true;
  it("is never declared", () => {
    throw new Error("a private suite ran without its files");
  });
});
itPrivate("⚠ a private test whose file is missing", [`${NOWHERE}/missing.json`], () => {
  throw new Error("a private test ran without its files");
});

describe("describePrivate, without its files", () => {
  it("⛔⛔ never runs the suite's body — not even to collect it", () => {
    expect(bodyRan).toBe(false);
  });
});
