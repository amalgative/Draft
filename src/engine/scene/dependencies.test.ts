import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { drawingDependencies, missingDependencies } from "./dependencies";
import { DEFAULT_APPEARANCE, type Entity, type EntityId } from "./entity";
import type { BlockDefinition } from "./block";

/**
 * §13.4's ETRANSMIT, report half.
 *
 * ⚠⚠ **This does not take `ETRANSMIT` off the absent list and the tests should
 * not read as though it did.** A drafter who types the command wants a package;
 * what this answers is *"this drawing depends on four files and one of them
 * cannot be found"* — the question that actually burns people, and one worth
 * answering while the packager is written.
 *
 * ⚠ The witness is real: `basement.dwg` references a masonry drawing by relative
 * path and **that file is not in the corpus**, so the dependency case and the
 * missing-dependency case are the same drawing.
 */

let n = 0;
const nextId = () => `d${++n}` as EntityId;

const xref = (name: string, path: string, loaded: boolean, problem?: string): BlockDefinition =>
  ({
    id: name,
    name,
    basePoint: { x: 0, y: 0 },
    entities: [],
    source: { path, mode: "attach", status: loaded ? "loaded" : "unresolved", ...(problem ? { problem } : {}) },
  }) as unknown as BlockDefinition;

const underlay = (path: string): Entity =>
  ({
    id: nextId(),
    type: "underlay",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    source: { path, page: 1, kind: "pdf" },
    at: { x: 0, y: 0 },
    rotation: 0,
    scale: 1,
    fade: 50,
    size: { width: 100, height: 100 },
  }) as unknown as Entity;

describe("⚠⚠ what a drawing needs besides itself", () => {
  it("⚠ finds all three kinds", () => {
    const d = new Drawing("e", "E");
    d.setBlock(xref("SITE", "../site/site plan.dwg", true));
    d.setImageDef({ id: "i1", path: "photos/north.jpg", size: { width: 8, height: 8 }, loaded: true });
    d.addMany([underlay("sheets/A-101.pdf")]);
    const deps = drawingDependencies(d);
    expect(deps.map((x) => x.kind).sort()).toEqual(["image", "underlay", "xref"]);
    expect(deps.map((x) => x.path).sort()).toEqual([
      "../site/site plan.dwg",
      "photos/north.jpg",
      "sheets/A-101.pdf",
    ]);
  });

  it("⚠⚠ an ORDINARY block is not a dependency", () => {
    // ⚠ The discriminator is `source`, not the block table: a drawing's own
    // blocks travel inside it. Listing them would tell a recipient to go and
    // find files that are already in their hands.
    const d = new Drawing("e", "E");
    d.setBlock({ id: "DOOR", name: "DOOR", basePoint: { x: 0, y: 0 }, entities: [] } as never);
    d.setBlock(xref("SITE", "site.dwg", true));
    expect(drawingDependencies(d).map((x) => x.path)).toEqual(["site.dwg"]);
  });

  it("⚠⚠ ten uses of one file are ONE entry and a count of ten", () => {
    /**
     * ⚠ `imageDefs`' own rule, and the noun this repository has got wrong
     * twice: **ten placements of one scan are one file and one repair.** A list
     * repeating the path ten times tells a drafter to find ten things.
     */
    const d = new Drawing("e", "E");
    for (let i = 0; i < 10; i++) d.addMany([underlay("sheets/A-101.pdf")]);
    const deps = drawingDependencies(d);
    expect(deps).toHaveLength(1);
    expect(deps[0].uses).toBe(10);
  });

  it("⚠ the path is reported EXACTLY as the drawing states it", () => {
    // ⚠⚠ Not normalised, not resolved. A recipient has to recognise what their
    // own drawing says, and a tidied separator is a path they cannot search for.
    const raw = "..\\4000 masonry\\4000-001 MASONRY.dwg";
    const d = new Drawing("e", "E");
    d.setBlock(xref("M", raw, false));
    expect(drawingDependencies(d)[0].path).toBe(raw);
  });
});

describe("⚠⚠ the ones that cannot be found — the half that burns people", () => {
  it("⚠⚠ an unresolved xref is reported missing, with the reason verbatim", () => {
    const d = new Drawing("e", "E");
    d.setBlock(xref("OK", "here.dwg", true));
    d.setBlock(xref("GONE", "../4000 masonry/4000-001 MASONRY.dwg", false, "no such file"));
    const missing = missingDependencies(drawingDependencies(d));
    expect(missing).toHaveLength(1);
    expect(missing[0].path).toContain("4000-001 MASONRY.dwg");
    expect(missing[0].problem).toBe("no such file");
  });

  it("⚠⚠ ONE unresolved use makes the whole entry unresolved", () => {
    /**
     * ⚠ Two references to one file where the second failed: the file is missing,
     * and reporting it as found because the first attach succeeded would send a
     * drafter looking for a problem they cannot see.
     */
    const d = new Drawing("e", "E");
    d.setBlock(xref("A", "shared.dwg", true));
    d.setBlock(xref("B", "shared.dwg", false, "no such file"));
    const deps = drawingDependencies(d);
    expect(deps).toHaveLength(1);
    expect(deps[0].uses).toBe(2);
    expect(deps[0].resolved).toBe(false);
  });

  it("⛔ an image or underlay says UNDEFINED, not 'found'", () => {
    /**
     * ⚠⚠ Only `XrefSource` carries a status the attach path sets. Defaulting
     * the other two to `true` would be a claim this query cannot make — **and
     * the claim would be invisible**, because "resolved: true" beside a file
     * that is missing reads exactly like a file that is there.
     */
    const d = new Drawing("e", "E");
    d.setImageDef({ id: "i1", path: "gone.jpg", size: { width: 8, height: 8 }, loaded: false });
    d.addMany([underlay("gone.pdf")]);
    const deps = drawingDependencies(d);
    expect(deps.every((x) => x.resolved === undefined)).toBe(true);
    expect(missingDependencies(deps)).toEqual([]);
  });

  it("⚠ a drawing that depends on nothing reports nothing", () => {
    expect(drawingDependencies(new Drawing("e", "E"))).toEqual([]);
  });
});
