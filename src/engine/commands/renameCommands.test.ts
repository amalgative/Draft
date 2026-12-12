import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, makeText } from "../scene/entity";
import { pt } from "../geometry/vec";
import { makeDimensionFields } from "../scene/dimension";
import { MODEL_SPACE, PAPER_SIZES } from "../scene/layout";
import { RenameLayerCommand, RenameStyleCommand, renameRefusal, RESERVED } from "./renameCommands";

/**
 * Renaming a layer (spec.md §14 gap 12).
 *
 * "The name IS the id, so a rename is a MIGRATION across every referencing
 * entity, not a field edit. No behaviour is specified for what happens to
 * references, or for a name collision." These are the tests for the two
 * behaviours that had to be decided.
 */

const layer = (name: string) => ({
  id: name,
  name,
  color: "#d8dce3",
  lineweight: 0.25,
  linetype: "Continuous",
  on: true,
  frozen: false,
  locked: false,
  plot: true,
});

function scene() {
  const d = new Drawing("d", "test");
  d.setLayers([layer("0"), layer("WALLS"), layer("DOORS")]);
  d.addMany([
    makeLine("a", pt(0, 0), pt(1, 0), "WALLS"),
    makeLine("b", pt(0, 1), pt(1, 1), "WALLS"),
    makeLine("c", pt(0, 2), pt(1, 2), "DOORS"),
  ]);
  return d;
}

describe("a rename MIGRATES every reference", () => {
  it("moves the objects on the layer with it", () => {
    // The alternative — leaving them pointing at a name that no longer exists —
    // silently moves every object on the layer onto whatever the fallback is,
    // which is the most destructive thing a rename could do.
    const d = scene();
    new RenameLayerCommand(d, "WALLS", "STRUCTURE").do();
    expect(d.layers().map((l) => l.name).sort()).toEqual(["0", "DOORS", "STRUCTURE"]);
    expect(d.get("a")!.layerId).toBe("STRUCTURE");
    expect(d.get("b")!.layerId).toBe("STRUCTURE");
    // And leaves the other layer's objects entirely alone.
    expect(d.get("c")!.layerId).toBe("DOORS");
  });

  it("migrates entities inside BLOCK DEFINITIONS too", () => {
    // They carry a layerId like anything else and are NOT in the entity table,
    // so the walk over the drawing misses them — a definition left behind would
    // draw its contents on a layer the drawing no longer has, the moment it is
    // inserted.
    const d = scene();
    d.setBlock({
      id: "B",
      name: "B",
      basePoint: pt(0, 0),
      entities: [makeLine("inner", pt(0, 0), pt(1, 0), "WALLS")],
    });
    new RenameLayerCommand(d, "WALLS", "STRUCTURE").do();
    expect(d.block("B")!.entities[0].layerId).toBe("STRUCTURE");
  });

  it("follows the ACTIVE layer, so new geometry keeps landing where it did", () => {
    const d = scene();
    d.setActiveLayer("WALLS");
    new RenameLayerCommand(d, "WALLS", "STRUCTURE").do();
    expect(d.activeLayer).toBe("STRUCTURE");
  });

  it("leaves the active layer alone when something ELSE was renamed", () => {
    const d = scene();
    d.setActiveLayer("DOORS");
    new RenameLayerCommand(d, "WALLS", "STRUCTURE").do();
    expect(d.activeLayer).toBe("DOORS");
  });
});

describe("undo puts all of it back", () => {
  it("restores the layer, its objects and the active layer in one step", () => {
    // A rename that could be half-undone would leave entities pointing at a
    // layer that is gone, which is why the whole migration is one command.
    const d = scene();
    d.setActiveLayer("WALLS");
    const cmd = new RenameLayerCommand(d, "WALLS", "STRUCTURE");
    cmd.do();
    cmd.undo();
    expect(d.layers().map((l) => l.name).sort()).toEqual(["0", "DOORS", "WALLS"]);
    expect(d.get("a")!.layerId).toBe("WALLS");
    expect(d.activeLayer).toBe("WALLS");
  });

  it("restores block definitions with it", () => {
    const d = scene();
    d.setBlock({
      id: "B",
      name: "B",
      basePoint: pt(0, 0),
      entities: [makeLine("inner", pt(0, 0), pt(1, 0), "WALLS")],
    });
    const cmd = new RenameLayerCommand(d, "WALLS", "STRUCTURE");
    cmd.do();
    cmd.undo();
    expect(d.block("B")!.entities[0].layerId).toBe("WALLS");
  });
});

describe("a name collision is REFUSED, not merged", () => {
  it("refuses a name another layer already has", () => {
    // Renaming WALLS to DOORS is either a mistake or a request to MERGE two
    // layers, and those want different commands — merging is destructive in a
    // way renaming is not, and guessing which was meant would be wrong half the
    // time.
    const d = scene();
    expect(renameRefusal(d, "layer", "WALLS", "DOORS")).toMatch(/already exists/);
    expect(renameRefusal(d, "layer", "WALLS", "STRUCTURE")).toBeNull();
  });

  it("refuses a collision that differs only in CASE", () => {
    // Every other layer lookup in the app is case-insensitive (§2.1's LAYER
    // finds `walls` when the layer is `Walls`), so two names differing only in
    // case would be one name to every consumer and two to the table.
    const d = scene();
    expect(renameRefusal(d, "layer", "WALLS", "doors")).toMatch(/already exists/);
  });

  it("refuses an empty name", () => {
    expect(renameRefusal(scene(), "layer", "WALLS", "   ")).toMatch(/cannot be empty/);
  });

  it("allows renaming a layer to ITSELF, which changes nothing", () => {
    // Not a collision with itself: a drafter who retypes the same name has made
    // no mistake, and refusing would be a error message for a no-op.
    expect(renameRefusal(scene(), "layer", "WALLS", "WALLS")).toBeNull();
  });

  it("⚠ allows a layer to change its own CASE, which it could not", () => {
    // ⚠⚠ `WALLS` → `Walls` collided with ITSELF. The same-string early return
    // misses it, and the case-insensitive scan then finds `WALLS` in the table
    // and refuses — reporting "a layer called Walls already exists", which names
    // a layer that does not exist. The scan is right and had one row too many in
    // it: the thing it must not catch is the name being renamed.
    const d = scene();
    expect(renameRefusal(d, "layer", "WALLS", "Walls")).toBeNull();
    expect(renameRefusal(d, "layer", "WALLS", "walls")).toBeNull();
    // And the case above still refuses, which is what makes this a narrowing
    // rather than a hole: a DIFFERENT layer differing only in case is still one
    // name to every consumer and two to the table.
    expect(renameRefusal(d, "layer", "WALLS", "doors")).toMatch(/already exists/);
  });

  it("names the clash as it is SPELLED, not as it was typed", () => {
    // "A layer called doors already exists" sends a drafter looking for a row
    // that reads `DOORS`.
    expect(renameRefusal(scene(), "layer", "WALLS", "doors")).toContain("DOORS");
  });

  it("and the MIGRATION survives a case-only rename, which is the half that matters", () => {
    // ⚠ Allowing the refusal is worth nothing if the migration then leaves two
    // layers or an orphaned entity — the id IS the name, so `WALLS` → `Walls`
    // rewrites the key of the row being read. Checked rather than assumed,
    // because "the refusal was the only thing broken" is a claim about code
    // nobody had run this path through.
    const d = scene();
    d.setActiveLayer("WALLS");
    new RenameLayerCommand(d, "WALLS", "Walls").do();
    expect(d.layers().map((l) => l.id)).toEqual(["0", "Walls", "DOORS"]);
    expect(d.get("a")!.layerId).toBe("Walls");
    // The active layer follows, or the next thing drawn lands on a layer that
    // no longer exists under that key.
    expect(d.activeLayer).toBe("Walls");
  });
});

describe("appearance survives the migration", () => {
  it("keeps the layer's own colour, linetype and states", () => {
    // The layer is the same layer under a new name — a rename that reset its
    // properties would be a delete and a create wearing a disguise.
    const d = scene();
    d.updateLayer("WALLS", { color: "#ff0000", locked: true, plot: false });
    new RenameLayerCommand(d, "WALLS", "STRUCTURE").do();
    const l = d.layer("STRUCTURE")!;
    expect(l.color).toBe("#ff0000");
    expect(l.locked).toBe(true);
    expect(l.plot).toBe(false);
  });

  it("keeps an entity's own overrides", () => {
    const d = scene();
    const e = d.get("a")!;
    d.replace({ ...e, ...DEFAULT_APPEARANCE, color: "#00ff00" });
    new RenameLayerCommand(d, "WALLS", "STRUCTURE").do();
    expect(d.get("a")!.color).toBe("#00ff00");
    expect(d.get("a")!.layerId).toBe("STRUCTURE");
  });
});


/**
 * Renaming a STYLE — the other half of §14 gap 12.
 *
 * The same migration over a narrower set of references, so the tests are about
 * what is narrower: only the entities that read that KIND of style move, and the
 * table and the entities have to move together.
 */
describe("renaming a text style", () => {
  function styled() {
    const d = new Drawing("d", "test");
    d.setTextStyles([
      { id: "Standard", name: "Standard", font: "sans-serif", height: 2.5, widthFactor: 1, obliqueAngle: 0, bold: false, italic: false, underline: false },
      { id: "TITLE", name: "TITLE", font: "serif", height: 5, widthFactor: 1, obliqueAngle: 0, bold: false, italic: false, underline: false },
    ]);
    d.addMany([
      makeText("t1", pt(0, 0), "a", 5, "0", { styleId: "TITLE" }),
      makeText("t2", pt(0, 5), "b", 2.5, "0", { styleId: "Standard" }),
    ]);
    return d;
  }

  it("moves the table AND the entities using it", () => {
    // A drawing where the table has been renamed and the entities have not is
    // one where every one of them silently falls back to Standard, which looks
    // like a formatting change nobody made.
    const d = styled();
    new RenameStyleCommand(d, "textstyle", "TITLE", "HEADING").do();
    expect(d.textStyles().map((s) => s.name).sort()).toEqual(["HEADING", "Standard"]);
    expect((d.get("t1") as { styleId: string }).styleId).toBe("HEADING");
    // And leaves everything on another style alone.
    expect((d.get("t2") as { styleId: string }).styleId).toBe("Standard");
  });

  it("does not touch DIMENSION ENTITIES, which read a different table", () => {
    // Both kinds carry a field called styleId, so a migration matching on the
    // FIELD rather than on the entity KIND would rename across tables and leave
    // a dimension pointing at a text style. It takes an actual dimension ENTITY
    // to see that — a dim style table entry alone has nothing to migrate, which
    // is how the first version of this test managed to pass either way.
    const d = styled();
    d.setDimStyles([
      { ...d.dimStyle("Standard") },
      { ...d.dimStyle("Standard"), id: "TITLE", name: "TITLE" },
    ]);
    d.add({
      id: "dim",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("linear", pt(0, 0), pt(10, 0), pt(0, 5), { styleId: "TITLE" }),
    });
    new RenameStyleCommand(d, "textstyle", "TITLE", "HEADING").do();
    expect((d.get("dim") as { styleId: string }).styleId).toBe("TITLE");
    expect(d.dimStyles().map((s) => s.name)).toContain("TITLE");
  });

  it("migrates styled entities inside BLOCK DEFINITIONS", () => {
    const d = styled();
    d.setBlock({
      id: "B",
      name: "B",
      basePoint: pt(0, 0),
      entities: [makeText("inner", pt(0, 0), "x", 5, "0", { styleId: "TITLE" })],
    });
    new RenameStyleCommand(d, "textstyle", "TITLE", "HEADING").do();
    expect((d.block("B")!.entities[0] as { styleId: string }).styleId).toBe("HEADING");
  });

  it("puts all of it back on undo", () => {
    const d = styled();
    const cmd = new RenameStyleCommand(d, "textstyle", "TITLE", "HEADING");
    cmd.do();
    cmd.undo();
    expect(d.textStyles().map((s) => s.name).sort()).toEqual(["Standard", "TITLE"]);
    expect((d.get("t1") as { styleId: string }).styleId).toBe("TITLE");
  });

  it("refuses a collision against the STYLE table, not the layer table", () => {
    // The refusal has to look in the right place: a style called WALLS is fine
    // in a drawing with a layer called WALLS, and vice versa.
    const d = styled();
    expect(renameRefusal(d, "textstyle", "TITLE", "Standard")).toMatch(/already exists/);
    expect(renameRefusal(d, "textstyle", "TITLE", "0")).toBeNull();
  });

  it("names Standard as the one that cannot be renamed", () => {
    // Every entity falls back to it when its own style has gone, so its name is
    // part of what the format means rather than a label somebody chose — the
    // same kind of reason layer 0 has.
    expect(RESERVED.textstyle).toBe("Standard");
    expect(RESERVED.dimstyle).toBe("Standard");
    expect(RESERVED.layer).toBe("0");
  });
});

describe("⚠⚠ a rename migrates EVERY space, not the tab on screen", () => {
  /**
   * ⚠ MEASURED before the fix: both renames walked `all()`, the ACTIVE space.
   * `WALLS` → `MURS` from the model left the sheet's line on `WALLS`, a layer
   * that no longer existed; a style renamed from a sheet left the model's text
   * on a style that no longer existed. Every case above is a `new Drawing(…)`
   * with nothing but model space, where the two cannot be told apart.
   */
  function twoSpaces() {
    const d = scene();
    const sheet = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.addManyTo(sheet.id, [makeLine("s", pt(0, 0), pt(1, 0), "WALLS"), makeText("st", pt(0, 0), "B", 2.5, "0")]);
    d.add(makeText("mt", pt(0, 0), "A", 2.5, "0"));
    return { d, sheet };
  }

  for (const fromSheet of [false, true]) {
    it(`a LAYER rename reaches the other space, run from the ${fromSheet ? "sheet" : "model"}`, () => {
      const { d, sheet } = twoSpaces();
      if (fromSheet) d.setActiveSpace(sheet.id);
      const cmd = new RenameLayerCommand(d, "WALLS", "MURS");
      cmd.do();
      for (const id of ["a", "b", "s"]) expect(d.get(id)!.layerId, `${id} stayed on WALLS`).toBe("MURS");

      cmd.undo();
      for (const id of ["a", "b", "s"]) expect(d.get(id)!.layerId).toBe("WALLS");
      // ⚠ And each back in ITS space: `addMany` writes to whatever is on screen.
      expect(d.spaceOf("s"), "the sheet's line came back in the model").toBe(sheet.id);
      expect(d.spaceOf("a"), "the model's line came back on the sheet").toBe(MODEL_SPACE);
      expect(d.spaceOf("c")).toBe(MODEL_SPACE);
    });
  }

  it("a TEXT STYLE rename reaches the model when run from a sheet, and undoes into place", () => {
    const { d, sheet } = twoSpaces();
    d.setActiveSpace(sheet.id);
    const style = d.textStyles()[0].name;
    const cmd = new RenameStyleCommand(d, "textstyle", style, "Titre");
    cmd.do();
    const styleOf = (id: string) => (d.get(id) as { styleId?: string }).styleId;
    expect(styleOf("mt"), "the model's text kept a style that no longer exists").toBe("Titre");
    expect(styleOf("st")).toBe("Titre");
    cmd.undo();
    expect(styleOf("mt")).toBe(style);
    expect(d.spaceOf("mt")).toBe(MODEL_SPACE);
    expect(d.spaceOf("st")).toBe(sheet.id);
  });
});
