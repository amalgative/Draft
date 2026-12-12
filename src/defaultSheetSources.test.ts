import { describe, expect, it } from "vitest";

/**
 * ⛔ **ONE answer to "what paper is a sheet nobody chose"** (ruled 2026-10-21):
 * `layout.ts`'s `DEFAULT_SHEET_PAPER` — ISO A1 on a metric drawing, ARCH-D
 * otherwise — which the first sheet, NEW's re-size, the tab strip's `+`,
 * `LAYOUT New` and the DWG writer's starter check all ask.
 *
 * ⚠ There were two. `plotPresets.ts` exported `defaultSheetPaper` — the
 * DEFAULT preset's paper, when that preset's paper is the sheet — and nothing
 * called it. The ruling chose units over the preset, so it was DELETED rather than
 * wired. This census reads every source file for an exported name that
 * answers the question, and holds the set to the one source and its one thin
 * wrapper; a second answer fails here until somebody says why it is not the
 * first one in another name.
 */
const SOURCES: Record<string, string> = import.meta.glob(["./**/*.ts", "./**/*.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
});

const EXPECTED = [
  "commands/layout/spaces.ts: defaultSheetNameFor",
  "engine/scene/layout.ts: DEFAULT_SHEET_PAPER",
  "engine/scene/layout.ts: defaultSheetIn",
  "engine/scene/layout.ts: defaultSheetName",
  "engine/scene/layout.ts: isDefaultSheetPaper",
];

describe("⛔ one source for the default sheet paper", () => {
  const found = Object.entries(SOURCES)
    .filter(([p]) => !/\.test\.tsx?$/.test(p))
    .flatMap(([p, text]) =>
      [...text.matchAll(/^export\s+(?:async\s+)?(?:function|const|let)\s+(\w+)/gm)]
        .map((m) => m[1]!)
        .filter((name) => /default\w*(sheet|paper)|(sheet|paper)\w*default/i.test(name))
        .map((name) => `${p.replace(/^\.\//, "")}: ${name}`),
    )
    .sort();

  it("⚠ the census reads the tree", () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(500);
  });

  it("⛔ the only exports answering it are layout.ts's and the + 's wrapper", () => {
    expect(found).toEqual(EXPECTED);
  });
});
