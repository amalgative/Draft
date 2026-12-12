import { describe, expect, it } from "vitest";
import { surfaceDiff, surfaceRemovalRefusal, surfaceReport, unreleasedRemovedNotes } from "./surfaceReport.mjs";

/**
 * `tools/surfaceReport.mjs` driven directly — what `release.checks.test.ts` reaches
 * only through a subprocess, and where two mutants SURVIVED that suite on
 * 2026-09-21: the report cut back to six ids, and a `### Removed` note under an
 * OLDER release satisfying the refusal. Both needed a case the fixture-repo tests
 * had no reason to build.
 */
const BASE = { commands: ["draw.circle", "draw.line"], aliases: { c: "draw.circle" }, settings: ["decimalPlaces"] };
const LOG =
  "# Changelog\n\n## Unreleased\n\n### Added\n\n- A thing.\n\n### Removed\n\n---\n\n" +
  "## 0.6.2 B — 2026-09-15\n\n### Removed\n\n- An old thing.\n";

describe("⛔ the surface report — owner, 2026-09-21: every release is a patch", () => {
  it("⛔⛔ every id is listed — the changelog is written from it, and `(+6)` cannot be written from", () => {
    const many = Array.from({ length: 12 }, (_, i) => `file.x${String(i).padStart(2, "0")}`);
    const r = surfaceReport(surfaceDiff(BASE, { ...BASE, commands: [...BASE.commands, ...many] }), "v0.6.2-beta");
    for (const id of many) expect(r, `${id} missing from the report`).toContain(id);
  });

  it("⛔⛔⛔ a note under an OLDER release's ### Removed does not satisfy this one", () => {
    const d = surfaceDiff(BASE, { ...BASE, commands: ["draw.line"] });
    expect(d.removals).toBe(1);
    expect(LOG).toMatch(/## 0\.6\.2 B[^]*### Removed\n\n- An old thing/);
    expect(surfaceRemovalRefusal(d, LOG)).toMatch(/LOST 1 entry/);
    const written = LOG.replace("### Removed\n\n---", "### Removed\n\n- CIRCLE is gone; use ARC.\n\n---");
    expect(unreleasedRemovedNotes(written)).toBe("- CIRCLE is gone; use ARC.");
    expect(surfaceRemovalRefusal(d, written)).toBe("");
  });

  it("⚠ an addition never refuses, and a rebind reads as a change, not a removal", () => {
    const d = surfaceDiff(BASE, { ...BASE, commands: [...BASE.commands, "file.dwgout"], aliases: { c: "modify.copy" } });
    expect(d.removals).toBe(0);
    expect(surfaceRemovalRefusal(d, LOG)).toBe("");
    const r = surfaceReport(d, "v0.6.2-beta");
    expect(r).toContain("+ commands (1): file.dwgout");
    expect(r).toContain('~ aliases.c: "draw.circle" → "modify.copy"');
  });
});
