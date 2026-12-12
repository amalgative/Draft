import { describe, expect, it } from "vitest";
// @ts-expect-error a plain .mjs tool module with no types; see commandRegister.test.ts
import { applySupplies, requireTexts } from "./noticesSupply.mjs";

/**
 * ⚠⚠ **A SUPPLIED LICENCE TEXT IS THE MOST DANGEROUS THING IN `notices.mjs`.**
 *
 * It looks authoritative, nobody can check it against anything, and it outlives
 * whatever made it true. **So every rule below is a refusal rather than a
 * warning, and every one of them is driven here** — a guard nobody has watched
 * fail is a guard nobody knows the state of.
 *
 * ## Why the mechanism exists at all
 *
 * Two obligations fall through the dependency trees and **neither is satisfied
 * by regenerating**:
 *
 * - **`rhino3dm` ships thirteen files and none of them is a `LICENSE`.** MIT
 *   requires its notice travel with copies, and `packageTexts()` has nothing to
 *   read.
 * - **`source` was `"npm" | "cargo"`**, so a VENDORED artefact — Arimo's four
 *   `.ttf` files under the SIL Open Font Licence — had no entry to attach a text
 *   to. It is not a dependency; it is a file in the repository that carries
 *   terms.
 *
 * ⚠ **This file tests the mechanism, not a real run.** `npm run notices`
 * refuses to run outside the build container — `cargo metadata` fails and the
 * tool says an npm-only result *"must not be shipped"* — so the end-to-end
 * behaviour is **unverified against a real regeneration** and says so here
 * rather than in a report nobody reads twice.
 */

interface Entry {
  name: string;
  version: string;
  license: string | null;
  text: string | null;
  source: string;
  supplied?: string;
}

const tree = (rows: Entry[]) => new Map(rows.map((r) => [`${r.name}@${r.version}`, { ...r }]));

const THREE_DM_ENTRY: Entry = { name: "rhino3dm", version: "8.32.2", license: "MIT", text: null, source: "npm" };
const PROVENANCE = { source: "mcneel/rhino3dm repository LICENSE", read: "2026-09-06" };
const always = () => true;
const never = () => false;

describe("⚠⚠ supplying a licence text a package does not ship", () => {
  it("fills the text in and records where it came from", () => {
    const entries = tree([THREE_DM_ENTRY]);
    const out = applySupplies(
      entries,
      { supply: { "rhino3dm@8.32.2": { text: "MIT License\n\nCopyright…", ...PROVENANCE } } },
      always,
    );
    expect(out.problems).toEqual([]);
    expect(out.supplied).toBe(1);
    const got = entries.get("rhino3dm@8.32.2")!;
    expect(got.text).toBe("MIT License\n\nCopyright…");
    expect(got.supplied, "the provenance did not survive").toBe(
      "mcneel/rhino3dm repository LICENSE, read 2026-09-06",
    );
  });

  it("⚠⚠ REFUSES to override a text the package does ship", () => {
    /**
     * The rule that stops this mechanism becoming the way a stale licence
     * outlives its package. ⚠ It fires on the day the package starts shipping
     * one, which is the day nobody is looking.
     */
    const entries = tree([{ ...THREE_DM_ENTRY, text: "the licence the package actually ships" }]);
    const out = applySupplies(entries, { supply: { "rhino3dm@8.32.2": { text: "mine", ...PROVENANCE } } }, always);
    expect(out.problems).toHaveLength(1);
    expect(out.problems[0]).toContain("now ships its own licence file");
    expect(
      entries.get("rhino3dm@8.32.2")!.text,
      "the package's own text was replaced anyway",
    ).toBe("the licence the package actually ships");
  });

  it("⚠ refuses a supply for a package that is not in the tree", () => {
    // `exclude`'s precedent: an allowlist that cannot be wrong is not a control.
    const out = applySupplies(tree([]), { supply: { "gone@1.0.0": { text: "x", ...PROVENANCE } } }, always);
    expect(out.problems[0]).toContain("not in the dependency tree");
  });

  it("⚠ refuses a supply whose VERSION has moved on", () => {
    // A licence is version-specific — Arimo's own terms changed between
    // releases — so a supply must not follow a package across an upgrade.
    const out = applySupplies(
      tree([{ ...THREE_DM_ENTRY, version: "9.0.0" }]),
      { supply: { "rhino3dm@8.32.2": { text: "x", ...PROVENANCE } } },
      always,
    );
    expect(out.problems[0]).toContain("not in the dependency tree");
  });

  it("⚠⚠ refuses a supply with no provenance, and names what is missing", () => {
    const entries = tree([THREE_DM_ENTRY]);
    const out = applySupplies(entries, { supply: { "rhino3dm@8.32.2": { text: "MIT…" } } }, always);
    expect(out.problems[0]).toContain("source, read");
    expect(entries.get("rhino3dm@8.32.2")!.text, "it was applied anyway").toBeNull();
  });

  it("⚠ and refuses a provenance with no text", () => {
    const out = applySupplies(tree([THREE_DM_ENTRY]), { supply: { "rhino3dm@8.32.2": { ...PROVENANCE } } }, always);
    expect(out.problems[0]).toContain("text");
  });
});

describe("⚠ a supplied text kept in a repository file (`textFile`)", () => {
  const FILES: Record<string, string> = {
    "t/LICENSE": "MIT License\n\nCopyright (c) 2023 Holder\n",
    "t/SDK.txt": "\nThe vendored part's own terms.\n\n",
  };
  const read = (f: string) => FILES[f] ?? null;

  it("reads the file, trimmed — exactly what an inline text would give", () => {
    const entries = tree([THREE_DM_ENTRY]);
    const out = applySupplies(entries, { supply: { "rhino3dm@8.32.2": { textFile: "t/LICENSE", ...PROVENANCE } } }, always, read);
    expect(out.problems).toEqual([]);
    expect(entries.get("rhino3dm@8.32.2")!.text).toBe("MIT License\n\nCopyright (c) 2023 Holder");
  });

  it("⚠ a LIST is joined by one blank line, in order — a crate's licence and a component it vendors", () => {
    const entries = tree([THREE_DM_ENTRY]);
    applySupplies(entries, { supply: { "rhino3dm@8.32.2": { textFile: ["t/LICENSE", "t/SDK.txt"], ...PROVENANCE } } }, always, read);
    expect(entries.get("rhino3dm@8.32.2")!.text).toBe(
      "MIT License\n\nCopyright (c) 2023 Holder\n\nThe vendored part's own terms.",
    );
  });

  it("⛔ a file that cannot be read is REFUSED, and the notice stays blank for requireTexts to report", () => {
    const entries = tree([THREE_DM_ENTRY]);
    const out = applySupplies(entries, { supply: { "rhino3dm@8.32.2": { textFile: ["t/LICENSE", "t/gone"], ...PROVENANCE } } }, always, read);
    expect(out.problems[0]).toContain("t/gone");
    expect(out.problems[0], "the readable one was named as unreadable").not.toContain("t/LICENSE");
    expect(entries.get("rhino3dm@8.32.2")!.text).toBeNull();
  });

  it("⚠ text AND textFile is refused — one supply, one answer", () => {
    const out = applySupplies(
      tree([THREE_DM_ENTRY]),
      { supply: { "rhino3dm@8.32.2": { text: "x", textFile: "t/LICENSE", ...PROVENANCE } } },
      always,
      read,
    );
    expect(out.problems[0]).toContain("both text and textFile");
  });

  it("⚠ the no-override rule holds for a textFile too", () => {
    const entries = tree([{ ...THREE_DM_ENTRY, text: "shipped" }]);
    const out = applySupplies(entries, { supply: { "rhino3dm@8.32.2": { textFile: "t/LICENSE", ...PROVENANCE } } }, always, read);
    expect(out.problems[0]).toContain("now ships its own licence file");
    expect(entries.get("rhino3dm@8.32.2")!.text).toBe("shipped");
  });
});

describe("⛔⛔ requireTexts — a notice with no text is a finding", () => {
  it("⛔ names every emitted notice that has none", () => {
    const problems = requireTexts(tree([THREE_DM_ENTRY, { ...THREE_DM_ENTRY, name: "other", text: "T" }]), {});
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("rhino3dm@8.32.2 (npm) has NO licence text");
  });

  it("⚠ CONTROL — a tree where every notice has a text reports nothing", () => {
    expect(requireTexts(tree([{ ...THREE_DM_ENTRY, text: "T" }]), {})).toEqual([]);
  });

  it("⚠ noText excuses one, but only with a reason and a read date", () => {
    expect(requireTexts(tree([THREE_DM_ENTRY]), { noText: { "rhino3dm@8.32.2": { reason: "r", read: "2026-10-13" } } })).toEqual([]);
    const bare = requireTexts(tree([THREE_DM_ENTRY]), { noText: { "rhino3dm@8.32.2": {} } });
    expect(bare.join("\n")).toContain("needs reason, read");
  });

  it("⛔ noText for a package that is absent, or that has a text, is a stale claim", () => {
    const absent = requireTexts(tree([]), { noText: { "gone@1.0.0": { reason: "r", read: "d" } } });
    expect(absent[0]).toContain("not emitted");
    const has = requireTexts(tree([{ ...THREE_DM_ENTRY, text: "T" }]), { noText: { "rhino3dm@8.32.2": { reason: "r", read: "d" } } });
    expect(has[0]).toContain("no longer needed");
  });
});

describe("⚠⚠ a vendored artefact, which is in neither tree", () => {
  const ARIMO = {
    license: "OFL-1.1",
    text: "SIL Open Font License, Version 1.1…",
    files: ["src/assets/fonts/Arimo-Regular.ttf"],
    source: "the font's own name table, IDs 13 and 14",
    read: "2026-09-06",
  };

  it("becomes a notice of its own, marked as vendored", () => {
    const entries = tree([]);
    const out = applySupplies(entries, { vendored: { "Arimo@1.33": ARIMO } }, always);
    expect(out.problems).toEqual([]);
    expect(out.vendored).toBe(1);
    const got = entries.get("Arimo@1.33")!;
    expect([got.name, got.version, got.license, got.source]).toEqual([
      "Arimo",
      "1.33",
      "OFL-1.1",
      "vendored",
    ]);
    expect(got.supplied).toContain("name table");
  });

  it("⚠⚠ refuses when the files it names are GONE", () => {
    /**
     * The check that makes this a control rather than a list. **A notice for
     * something no longer shipped is a stale claim** — and it is the one that
     * survives longest, because a notice nobody needs offends nobody.
     */
    const out = applySupplies(tree([]), { vendored: { "Arimo@1.33": ARIMO } }, never);
    expect(out.problems).toHaveLength(1);
    expect(out.problems[0]).toContain("not in the repository");
    expect(out.problems[0]).toContain("Arimo-Regular.ttf");
  });

  it("⚠ refuses a vendored entry that IS in the tree — that is a supply", () => {
    // Or the file-existence check above quietly stops applying to it.
    const out = applySupplies(tree([THREE_DM_ENTRY]), { vendored: { "rhino3dm@8.32.2": ARIMO } }, always);
    expect(out.problems[0]).toContain('belongs under "supply"');
  });

  it("⚠ names every missing field at once rather than one per run", () => {
    const out = applySupplies(tree([]), { vendored: { "Thing@1": { text: "x" } } }, always);
    expect(out.problems[0]).toContain("license");
    expect(out.problems[0]).toContain("files");
    expect(out.problems[0]).toContain("source");
    expect(out.problems[0]).toContain("read");
  });
});

describe("the mechanism is inert until it is used", () => {
  it("⚠ a config with neither key changes nothing and reports nothing", () => {
    // ⚠ The control for every test above: if `applySupplies` refused or altered
    // entries unprompted, the whole suite would be measuring the wrong thing.
    const entries = tree([THREE_DM_ENTRY]);
    const out = applySupplies(entries, {}, always);
    expect(out).toEqual({ problems: [], supplied: 0, vendored: 0 });
    expect(entries.get("rhino3dm@8.32.2")).toEqual(THREE_DM_ENTRY);
  });
});
