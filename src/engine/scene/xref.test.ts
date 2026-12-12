import { describe, expect, it } from "vitest";
import {
  belongsTo,
  cycleAt,
  describeCycle,
  mangle,
  mangleEntity,
  mangleLayer,
  mangledUnder,
  mergeXrefLayers,
  mergeXrefStyles,
  samePath,
  xrefPrefix,
} from "./xref";
import { makeLine, makeText, type BlockRefEntity, type Entity } from "./entity";
import { makeBlockRefFields } from "./block";
import { makeDimensionFields } from "./dimension";
import type { Layer } from "./layer";

/**
 * §7.5's naming and merge rules, without a filesystem.
 *
 * The pure half is worth testing on its own because it is where the two rules
 * live that nothing else can check: what a name becomes when it crosses a file
 * boundary, and which of two rows wins when a reload brings the same layer back.
 */

const layer = (id: string, color: string, over: Partial<Layer> = {}): Layer => ({
  id,
  name: id,
  color,
  lineweight: 0.25,
  linetype: "Continuous",
  on: true,
  frozen: false,
  locked: false,
  plot: true,
  ...over,
});

describe("the prefix a file contributes", () => {
  it("is the stem, whatever directory it came from", () => {
    expect(xrefPrefix("/jobs/1204/BUILDING_A.amdr")).toBe("BUILDING_A");
    expect(xrefPrefix("C:\\jobs\\BUILDING_A.amdr")).toBe("BUILDING_A");
    expect(xrefPrefix("site.amdr")).toBe("site");
  });

  it("keeps the case it was given", () => {
    // Upper-casing would make the layer table disagree with the file name a
    // drafter typed, which is the one string they have to match by hand.
    expect(xrefPrefix("Site Plan.amdr")).toBe("Site Plan");
  });

  it("takes the LAST dot, so a dotted name keeps its dots", () => {
    expect(xrefPrefix("A-101.rev2.amdr")).toBe("A-101.rev2");
  });

  it("refuses to produce the separator itself", () => {
    // A stem containing `|` would make the scheme ambiguous in both directions:
    // an unmangled name could not be recovered, and two different files could
    // produce the same prefix.
    expect(xrefPrefix("we|rd.amdr")).toBe("we_rd");
  });

  it("survives a path with no stem at all", () => {
    expect(xrefPrefix(".amdr")).toBe(".amdr");
    expect(xrefPrefix("")).toBe("xref");
  });
});

describe("what a mangled name says about where it came from", () => {
  it("reads from the LEFT, so nesting attributes to the outermost file", () => {
    // `SITE|BUILDING|A-WALL` belongs to SITE — the reference a drafter can
    // actually reload and detach. Reading from the right would name BUILDING,
    // which arrived through SITE and cannot be touched on its own.
    const nested = mangle("SITE", mangle("BUILDING", "A-WALL"));
    expect(nested).toBe("SITE|BUILDING|A-WALL");
    expect(mangledUnder(nested)).toBe("SITE");
    expect(belongsTo(nested, "SITE")).toBe(true);
    expect(belongsTo(nested, "BUILDING")).toBe(false);
  });

  it("says nothing about a host name", () => {
    expect(mangledUnder("A-WALL")).toBeNull();
    expect(mangledUnder("|leading")).toBeNull();
  });

  it("does not mistake a PREFIX of a prefix for the prefix", () => {
    // `SITEWORKS|X` starts with `SITE` as a string and belongs to a different
    // file. Without the separator in the test this would silently be detached
    // and purged along with SITE.
    expect(belongsTo("SITEWORKS|X", "SITE")).toBe(false);
    expect(belongsTo("SITE|X", "SITE")).toBe(true);
  });
});

describe("the recursion guard", () => {
  it("finds a path already on the branch, however it was spelled", () => {
    expect(samePath("/a/B.amdr", "\\a\\b.amdr")).toBe(true);
    expect(cycleAt(["/jobs/a.amdr", "/jobs/b.amdr"], "/JOBS/A.AMDR")).toBe(0);
    expect(cycleAt(["/jobs/a.amdr", "/jobs/b.amdr"], "/jobs/b.amdr")).toBe(1);
  });

  it("lets an unrelated file through", () => {
    expect(cycleAt(["/jobs/a.amdr"], "/jobs/c.amdr")).toBeNull();
    expect(cycleAt([], "/jobs/c.amdr")).toBeNull();
  });

  it("names the whole chain when it breaks one", () => {
    // The point of the sentence is that a drafter can see WHICH loop: "circular
    // reference" on its own leaves them opening three files to find out.
    expect(describeCycle(["/j/a.amdr", "/j/b.amdr"], "/j/a.amdr")).toBe(
      "a → b → a — circular reference, broken here",
    );
  });
});

describe("mangling an entity", () => {
  it("prefixes the layer of anything", () => {
    const l = makeLine("e1", { x: 0, y: 0 }, { x: 1, y: 0 }, "A-WALL");
    expect(mangleEntity(l, "SITE").layerId).toBe("SITE|A-WALL");
  });

  it("prefixes a TEXT style, which nothing else in the entity does", () => {
    const t = makeText("e2", { x: 0, y: 0 }, "note", 2.5, "A-ANNO", { styleId: "Standard" });
    const m = mangleEntity(t, "SITE");
    expect(m.type === "text" && m.styleId).toBe("SITE|Standard");
  });

  it("prefixes a DIMENSION style too", () => {
    const dim: Entity = {
      id: "e3",
      layerId: "A-DIMS",
      color: "BYLAYER",
      linetype: "BYLAYER",
      lineweight: -1,
      ...makeDimensionFields(
        "linear",
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 0, y: 1 },
        { styleId: "Detail" },
      ),
    } as Entity;
    const m = mangleEntity(dim, "SITE");
    expect(m.type === "dimension" && m.styleId).toBe("SITE|Detail");
  });

  it("prefixes a nested block's DEFINITION, or the reference would point at the host's", () => {
    // This is the collision §7.5's mangling exists to stop: a referenced drawing
    // with a block called "Door" must not start drawing the HOST's Door.
    const ref: BlockRefEntity = {
      id: "e4",
      layerId: "0",
      color: "BYLAYER",
      linetype: "BYLAYER",
      lineweight: -1,
      ...makeBlockRefFields("Door", { x: 0, y: 0 }),
    } as BlockRefEntity;
    const m = mangleEntity(ref, "SITE");
    expect(m.type === "blockref" && m.definitionId).toBe("SITE|Door");
    expect(m.layerId).toBe("SITE|0");
  });

  it("invents no style on an entity that has none", () => {
    const l = mangleEntity(makeLine("e5", { x: 0, y: 0 }, { x: 1, y: 0 }, "0"), "SITE");
    expect("styleId" in l).toBe(false);
    expect("definitionId" in l).toBe(false);
  });

  it("leaves the entity ID alone", () => {
    // Definition geometry never enters the drawing's entity table, so two files'
    // ids can never meet — and a hatch inside the reference names its own
    // boundaries by id.
    expect(mangleEntity(makeLine("e6", { x: 0, y: 0 }, { x: 1, y: 0 }, "0"), "S").id).toBe("e6");
  });
});

describe("VISRETAIN — which layer row survives a reload", () => {
  // The host has RESTYLED a referenced layer: red where the source file says
  // green, and frozen where the source says visible. Both differ from the
  // incoming row AND from each other, so a merge that took the wrong side can be
  // told from one that took no side at all.
  const hostRow = layer("SITE|A-WALL", "#ff0000", { frozen: true });
  const incoming = [layer("SITE|A-WALL", "#00ff00"), layer("SITE|A-GRID", "#0000ff")];

  it("keeps the host's overrides and still merges the NEW layer in", () => {
    // §7.5 in one assertion: "on reload, new geometry is merged in but the
    // host's overrides survive". A merge that dropped the second layer would
    // pass the first half of this on its own.
    const merged = mergeXrefLayers([layer("0", "#ffffff"), hostRow], incoming, true);
    expect(merged.find((l) => l.id === "SITE|A-WALL")).toMatchObject({
      color: "#ff0000",
      frozen: true,
    });
    expect(merged.find((l) => l.id === "SITE|A-GRID")?.color).toBe("#0000ff");
    expect(merged.find((l) => l.id === "0")?.color).toBe("#ffffff");
  });

  it("takes the referenced file's row when it is OFF", () => {
    const merged = mergeXrefLayers([layer("0", "#ffffff"), hostRow], incoming, false);
    expect(merged.find((l) => l.id === "SITE|A-WALL")).toMatchObject({
      color: "#00ff00",
      frozen: false,
    });
  });

  it("never touches a host layer the reference has nothing to say about", () => {
    const merged = mergeXrefLayers([layer("A-WALL", "#111111")], incoming, false);
    expect(merged.find((l) => l.id === "A-WALL")?.color).toBe("#111111");
    expect(merged).toHaveLength(3);
  });

  it("keeps a layer the reference has DROPPED, rather than deleting it", () => {
    // It is empty by then and PURGE-shaped work. Deleting a row a drafter may
    // have deliberately frozen, because somebody else's file changed, is the
    // bigger surprise.
    const merged = mergeXrefLayers([layer("SITE|A-OLD", "#222222")], incoming, true);
    expect(merged.map((l) => l.id)).toContain("SITE|A-OLD");
  });

  it("applies the same rule to styles, which are keyed the same way", () => {
    const host = [{ id: "SITE|Standard", name: "SITE|Standard", height: 5 }];
    const from = [{ id: "SITE|Standard", name: "SITE|Standard", height: 2.5 }];
    expect(mergeXrefStyles(host, from, true)[0].height).toBe(5);
    expect(mergeXrefStyles(host, from, false)[0].height).toBe(2.5);
  });
});

describe("mangling a layer", () => {
  it("prefixes the NAME as well as the id, or the table reads as the host's own", () => {
    // The id is what geometry resolves through; the NAME is what the Layers
    // panel shows. Prefixing only the id would give a drafter a second layer
    // called "A-WALL" with no way to tell which drawing it belongs to.
    const m = mangleLayer(layer("A-WALL", "#fff"), "SITE");
    expect(m.id).toBe("SITE|A-WALL");
    expect(m.name).toBe("SITE|A-WALL");
    expect(m.color).toBe("#fff");
  });
});
