import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readFileSync } from "node:fs";
import { VERSION } from "./version";
import { draftHost } from "./licensing/draftHost";

/**
 * ⛔⛔ **A HOST THAT DOES NOT FORWARD A FIELD IT ALREADY HAS.**
 *
 * `src/version.ts` produced `builtOn` and `isReleased` on 2026-09-14 and
 * `draftHost.ts` did not pass either into `BuildInfo`, so the About dialog kept
 * showing a placeholder `releasedOn` under "Released" with the right answer
 * sitting one file away. **A producer with no consumer, in plain sight.**
 *
 * ⚠⚠ Nothing could see it. The vendored module was correct, `sync.mjs --check`
 * was satisfied, `licensingVendorDrift` was satisfied, and `tsc` says nothing
 * because the fields are OPTIONAL on `BuildInfo` — deliberately, so a sync
 * cannot break the other three products that vendor it. **Optionality is right
 * for the contract and it is exactly what removes the compiler from this.**
 *
 * ⚠ So the guard is here, on Draft's side, where the obligation actually lives:
 * if this app can supply a field the contract declares, it must.
 *
 * ⚠ `BuildInfo`'s members are read from the vendored source because TypeScript
 * types are erased — there is no runtime object to ask. The alternative is a
 * hand list, which is the thing that was missing in the first place.
 */
const TYPES = "src/licensing/core/types.ts";

const buildInfoFields = (): string[] => {
  const src = readFileSync(TYPES, "utf8") as string;
  const body = src.split(/export interface BuildInfo\s*\{/)[1]?.split(/^\}/m)[0] ?? "";
  return [...body.matchAll(/^\s*readonly\s+(\w+)\??\s*:/gm)].map((m) => m[1]);
};

describe("⛔ draftHost forwards every field it has", () => {
  const fields = buildInfoFields();

  it("⚠ the source scan found the interface", () => {
    // Vacuity: an empty list makes every assertion below pass on nothing, which
    // is precisely the failure this file exists to prevent, one level up.
    expect(fields.length, `no readonly members parsed out of ${TYPES}`).toBeGreaterThan(5);
    expect(fields, "the scan missed a field this test is named for").toContain("releasedOn");
  });

  it("⛔ every BuildInfo field that VERSION can supply is forwarded, unchanged", () => {
    const version = VERSION as unknown as Record<string, unknown>;
    const build = draftHost.build as unknown as Record<string, unknown>;
    const shared = fields.filter((f) => f in version);

    // Vacuity again: if the two objects shared no names, the loop would be empty.
    expect(shared.length, "VERSION and BuildInfo share no field names at all").toBeGreaterThan(4);

    const missing = shared.filter((f) => !(f in build));
    expect(missing, "VERSION supplies these and draftHost drops them on the floor").toEqual([]);

    for (const f of shared) {
      expect(build[f], `draftHost forwards ${f} as something other than VERSION.${f}`).toEqual(version[f]);
    }
  });

  it("⛔ the two fields that caused this are actually there", () => {
    // Named rather than left to the sweep: a regression that removed them AND
    // removed them from VERSION would satisfy the intersection test above.
    expect(draftHost.build.builtOn, "builtOn is not reaching the About dialog").toBe(VERSION.builtOn);
    expect(draftHost.build.isReleased, "isReleased is not reaching the About dialog").toBe(VERSION.isReleased);
  });
});
