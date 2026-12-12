import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";
import { codeWithoutComments } from "../i18n/sourceScan";

/**
 * ⚠⚠ **THERE IS EXACTLY ONE CONSENT STORE, AND THIS IS WHAT KEEPS IT THAT WAY.**
 *
 * There were briefly two. `driver.ts` held a client-keyed set, written before
 * the ruling that approval is remembered per client AND drawing, and
 * `geometry.ts` then grew the pair-keyed one the ruling needs.
 *
 * **Two places holding one fact is a shape this project keeps finding; where the
 * fact is a PERMISSION it is the worst version of it.** The failure mode is not
 * "inconsistent state" — it is **one store answering no while the other answers
 * yes**, and whichever the caller happens to ask is the security answer. A
 * second store would not announce itself: it would be added by someone wiring a
 * new surface who did not know the first existed, and every test of the first
 * would still pass.
 *
 * ⚠ **A guard that can only be written BEFORE the third one arrives.** Afterwards
 * the question stops being "is there one" and becomes "which of these three is
 * right", which no test can answer.
 */
const walk = (dir: URL, base = ""): { path: string; text: string }[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? walk(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
        : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
          ? [{ path: `${base}${e.name}`, text: readFileSync(new URL(e.name, dir), "utf8") as string }]
          : [],
  );

/**
 * A module-level collection whose NAME says it holds permissions.
 *
 * ⚠ By name rather than by shape, and that is the honest trade: a store called
 * something else escapes this. It catches the one that actually happened — a
 * second `approved` set — and the alternative, flagging every module-level `Set`
 * in the bridge, would fire on the run map and get switched off.
 */
const CONSENT_DECL = /\b(?:const|let)\s+(\w*(?:approv|consent|grant|allow)\w*)\s*(?::[^=]+)?=\s*new\s+(?:Set|Map)\b/gi;

function stores(): string[] {
  const found: string[] = [];
  for (const f of walk(new URL("./", import.meta.url))) {
    const code = codeWithoutComments(f.text);
    CONSENT_DECL.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = CONSENT_DECL.exec(code)) !== null) found.push(`${f.path}:${m[1]}`);
  }
  return found.sort();
}

describe("⚠⚠ one consent store, and only one", () => {
  it("reads the bridge's own source, so the check below cannot be vacuous", () => {
    const files = walk(new URL("./", import.meta.url));
    expect(files.map((f) => f.path)).toContain("geometry.ts");
    expect(files.length, "the bridge tree was not read at all").toBeGreaterThan(3);
  });

  it("⚠ the detector really discriminates", () => {
    // A guard whose regex is wrong reads exactly like a clean codebase.
    CONSENT_DECL.lastIndex = 0;
    expect(CONSENT_DECL.test("const approved = new Map<string, Set<string>>();")).toBe(true);
    CONSENT_DECL.lastIndex = 0;
    expect(CONSENT_DECL.test("const approvedConnections = new Set<string>();")).toBe(true);
    CONSENT_DECL.lastIndex = 0;
    // The run map is not a consent store and must not be flagged, or this gets
    // switched off.
    expect(CONSENT_DECL.test("const runs = new Map<string, RunState>();")).toBe(false);
  });

  it("⚠⚠ exactly one, and it is in geometry.ts", () => {
    expect(
      stores(),
      "a second consent store has appeared — two can disagree, and the disagreement is a security answer",
    ).toEqual(["geometry.ts:approved"]);
  });
});
