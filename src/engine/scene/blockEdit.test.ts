import { describe, expect, it } from "vitest";
import {
  blocksToMerge,
  captureEdit,
  layersToMerge,
  liftForEditing,
  seedBlocks,
  seedLayers,
  whyNotEditable,
} from "./blockEdit";
import type { BlockDefinition } from "./block";
import type { Entity } from "./entity";
import type { Layer } from "./layer";

const ent = (id: string, layerId = "0"): Entity =>
  ({ id, type: "line", layerId, a: { x: 0, y: 0 }, b: { x: 1, y: 1 } }) as unknown as Entity;

const layer = (id: string, name = id): Layer =>
  ({
    id,
    name,
    color: "#fff",
    lineweight: 0.25,
    linetype: "Continuous",
    on: true,
    frozen: false,
    locked: false,
  }) as Layer;

const def = (over: Partial<BlockDefinition> = {}): BlockDefinition =>
  ({
    id: "b1",
    name: "doorsymbol",
    basePoint: { x: 5, y: 3 },
    entities: [ent("e1"), ent("e2", "WALLS")],
    ...over,
  }) as BlockDefinition;

describe("lifting a definition into its own tab", () => {
  it("⚠⚠ CLONES, so the definition is untouched until the tab closes", () => {
    // The definition's array is handed to every reference that draws it.
    // Editing it in place would rewrite every insertion as the drafter typed,
    // with nothing to cancel and nothing to write back FROM.
    const d = def();
    const lifted = liftForEditing(d);
    (lifted[0] as { id: string }).id = "MUTATED";
    expect(d.entities[0]!.id, "the live definition was edited through the lift").toBe("e1");
  });

  it("⚠ does NOT normalise the base point away", () => {
    // §7.4 stores it rather than normalising "so a definition can be re-based
    // later without moving every reference to it". Moving the geometry to put
    // the base point at the origin would shift every insertion of the block.
    const d = def();
    const lifted = liftForEditing(d);
    expect(lifted).toHaveLength(2);
    expect(captureEdit(d, lifted).basePoint).toEqual({ x: 5, y: 3 });
  });
});

describe("⚠⚠ the layer table, which is the part that could corrupt a drawing", () => {
  it("seeds the edit document from the HOST", () => {
    // Entities carry a layerId. A definition drawn on WALLS in a fresh drawing
    // would resolve against nothing and draw with default appearance — a silent
    // change to what the drafter sees.
    const host = [layer("0"), layer("WALLS")];
    expect(seedLayers(host).map((l) => l.id)).toEqual(["0", "WALLS"]);
  });

  it("seeds a COPY, so editing the block cannot restyle the host's layers", () => {
    const host = [layer("0")];
    const seeded = seedLayers(host);
    seeded[0]!.color = "#ff0000";
    expect(host[0]!.color).toBe("#fff");
  });

  it("merges a layer CREATED during the edit back into the host — by ruling", () => {
    const host = [layer("0")];
    const edit = [layer("0"), layer("DOOR-SWING")];
    expect(layersToMerge(host, edit).map((l) => l.id)).toEqual(["DOOR-SWING"]);
  });

  it("⚠ merges nothing when no layer was created — the common case is silent", () => {
    const host = [layer("0"), layer("WALLS")];
    expect(layersToMerge(host, [layer("0"), layer("WALLS")])).toEqual([]);
  });

  it("⚠⚠ compares by ID, not by name, so a RENAME does not duplicate a layer", () => {
    // A layer renamed inside the edit is the same layer. Matching on name would
    // add a second one to the host carrying half the geometry.
    const host = [layer("L1", "WALLS")];
    const edit = [layer("L1", "PARTITIONS")];
    expect(
      layersToMerge(host, edit),
      "a renamed layer came back as a new one",
    ).toEqual([]);
  });
});

describe("writing the edit back", () => {
  it("replaces the geometry and keeps everything else about the definition", () => {
    const d = def();
    const after = captureEdit(d, [ent("new1")]);
    expect(after.entities.map((e) => e.id)).toEqual(["new1"]);
    expect(after.id).toBe("b1");
    expect(after.name).toBe("doorsymbol");
    expect(after.basePoint).toEqual({ x: 5, y: 3 });
  });

  it("⚠ an emptied definition writes back EMPTY rather than being refused here", () => {
    // Deleting everything inside a block edit is a real intention. Whether it is
    // sensible is the command's question, not this function's — and a capture
    // that silently kept the old geometry would be a write-back that lied.
    expect(captureEdit(def(), []).entities).toEqual([]);
  });

  it("clones on the way back out too", () => {
    const edited = [ent("e9")];
    const after = captureEdit(def(), edited);
    (edited[0] as { id: string }).id = "MUTATED";
    expect(after.entities[0]!.id).toBe("e9");
  });
});

describe("⚠⚠ what cannot be edited", () => {
  it("refuses an XREF, and names the file so it can be opened", () => {
    // §7.5's reference behaves as a block whose definition lives in another
    // file. An edit here would be discarded by the next reload, or would have to
    // write to a file the drafter never opened.
    const x = def({ source: { path: "/site/grid.amdr" } as BlockDefinition["source"] });
    const why = whyNotEditable(x);
    expect(why).toContain("external reference");
    expect(why, "the refusal does not say which file").toContain("/site/grid.amdr");
  });

  it("⚠ allows an ordinary definition — the guard is not a blanket", () => {
    // POSITIVE CONTROL. A refusal that fired on everything would pass the test
    // above and make BEDIT useless.
    expect(whyNotEditable(def())).toBeNull();
  });
});

describe("⚠⚠ nested definitions — the hole a block containing another would draw", () => {
  it("seeds the edit document with the host's definitions, so a nested block RESOLVES", () => {
    // A `blockref` resolves through the drawing's block table. An edit document
    // given geometry alone holds the reference and nothing to resolve it
    // against, so the nested block draws NOTHING and the drafter sees a hole
    // where half the symbol should be. Found by asking, not by a failure.
    const host = [def({ id: "inner", name: "leaf" }), def({ id: "outer", name: "outer" })];
    expect(seedBlocks(host).map((b) => b.id)).toEqual(["inner", "outer"]);
  });

  it("⚠ seeds ALL of them, not only the ones already referenced", () => {
    // INSERT inside a block edit is legitimate; a drafter offered only the
    // blocks already used could not place a new one.
    const host = [def({ id: "a" }), def({ id: "b" }), def({ id: "c" })];
    expect(seedBlocks(host)).toHaveLength(3);
  });

  it("seeds COPIES, so editing a nested block cannot reach the host's copy", () => {
    const host = [def({ id: "inner", entities: [ent("x")] })];
    const seeded = seedBlocks(host);
    seeded[0]!.entities.push(ent("y"));
    expect(host[0]!.entities).toHaveLength(1);
  });

  it("⚠⚠ merges a definition CREATED inside the edit back to the host", () => {
    // BLOCK works inside a block edit — it is an ordinary drawing. Written back
    // without its definition, the geometry would reference something the host
    // cannot resolve and every insertion of the OUTER block draws a hole.
    const host = [def({ id: "outer" })];
    const edit = [def({ id: "outer" }), def({ id: "made-inside", name: "hinge" })];
    expect(blocksToMerge(host, edit).map((b) => b.id)).toEqual(["made-inside"]);
  });

  it("⚠ merges nothing when the edit made none — the common case is silent", () => {
    const host = [def({ id: "outer" }), def({ id: "inner" })];
    expect(blocksToMerge(host, [def({ id: "outer" }), def({ id: "inner" })])).toEqual([]);
  });

  it("⚠ compares by ID, so RENAMING a nested block does not duplicate it", () => {
    const host = [def({ id: "inner", name: "leaf" })];
    const edit = [def({ id: "inner", name: "leaf-v2" })];
    expect(blocksToMerge(host, edit), "a renamed definition came back as a new one").toEqual([]);
  });
});
