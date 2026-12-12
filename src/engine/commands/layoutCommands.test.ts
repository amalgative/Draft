import { beforeEach, describe, expect, it } from "vitest";
import {
  AddLayoutCommand,
  DeleteLayoutCommand,
  RenameLayoutCommand,
  SetLayoutPaperCommand,
  layoutRenameRefusal,
} from "./layoutCommands";
import { historyFor } from "./historyFor";
import { Drawing } from "../scene/drawing";
import { MODEL_SPACE, PAPER_SIZES } from "../scene/layout";
import { makeLine } from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * Sheets as undoable steps (spec.md §9).
 *
 * ⚠⚠ **DELETING A SHEET WAS NOT UNDOABLE and took every object on it.**
 * `LAYOUT Delete` called `drawing.deleteLayout` straight — the one mutation in
 * the application that destroyed geometry with no way back. It did not look like
 * an omission: a sheet reads as a container rather than as geometry, and every
 * other named table already had its commands under `engine/commands/`, so what
 * was missing was a FILE rather than a line.
 *
 * Found by asking what a right-click `Delete` on a tab would do. The gesture did
 * not create the defect; it made it certain.
 */

/**
 * ⚠ `ISO_A3`, not `"A3"` — which is not a key, and the `?? PAPER_SIZES["ARCH-D"].size`
 * this was first written with made the page-setup case compare ARCH-D against
 * ARCH-D and pass for nothing. A default that silently substitutes the value
 * under test is the vacuous-gate trap this project keeps a guard for; there is
 * one below.
 */
const A3 = PAPER_SIZES.ISO_A3.size;
const ARCH_D = PAPER_SIZES["ARCH-D"].size;

function fresh(): Drawing {
  // ⚠ Nothing to clear: undo is PER DRAWING now, so a new one starts with an
  // empty stack by construction rather than by a shared one being reset.
  // `createDrawing` mints a default sheet; a bare `Drawing` starts with none,
  // which is the state these assertions want to control themselves.
  return new Drawing("d", "D");
}

let drawing: Drawing;
beforeEach(() => {
  drawing = fresh();
});

describe("adding a sheet", () => {
  it("adds it, and undo takes it away again", () => {
    historyFor(drawing).execute(new AddLayoutCommand(drawing, "Cover", PAPER_SIZES["ARCH-D"].size));
    expect(drawing.layouts().map((l) => l.name)).toEqual(["Cover"]);
    historyFor(drawing).undo();
    expect(drawing.layouts()).toEqual([]);
  });

  it("⚠ REDO brings back what was drawn on it, not a blank sheet", () => {
    const cmd = new AddLayoutCommand(drawing, "Cover", PAPER_SIZES["ARCH-D"].size);
    historyFor(drawing).execute(cmd);
    const layout = cmd.made!;
    layout.space.put(makeLine("l1", pt(0, 0), pt(1, 0), "0"));

    historyFor(drawing).undo();
    historyFor(drawing).redo();
    // A second `addLayout` on redo would hand back an empty sheet with the same
    // name, and nothing would look wrong until the drafter noticed their title
    // block had gone.
    expect(drawing.layouts()).toHaveLength(1);
    expect([...drawing.layouts()[0].space.all()]).toHaveLength(1);
  });
});

describe("deleting a sheet", () => {
  it("takes the geometry with it and UNDO brings all of it back", () => {
    const cmd = new AddLayoutCommand(drawing, "Cover", PAPER_SIZES["ARCH-D"].size);
    historyFor(drawing).execute(cmd);
    const id = cmd.made!.id;
    cmd.made!.space.put(makeLine("l1", pt(0, 0), pt(1, 0), "0"));

    historyFor(drawing).execute(new DeleteLayoutCommand(drawing, id));
    expect(drawing.layouts()).toEqual([]);

    historyFor(drawing).undo();
    expect(drawing.layouts().map((l) => l.name)).toEqual(["Cover"]);
    // The whole reason undo keeps the INSTANCE rather than rebuilding one.
    expect([...drawing.layout(id)!.space.all()]).toHaveLength(1);
  });

  it("puts the drafter back on the sheet they were looking at", () => {
    const cmd = new AddLayoutCommand(drawing, "Cover", PAPER_SIZES["ARCH-D"].size);
    historyFor(drawing).execute(cmd);
    const id = cmd.made!.id;
    drawing.setActiveSpace(id);

    historyFor(drawing).execute(new DeleteLayoutCommand(drawing, id));
    // `deleteLayout` falls back to model space, which is right and one-way.
    expect(drawing.activeSpace).toBe(MODEL_SPACE);

    historyFor(drawing).undo();
    // Without this, undo restores the sheet and leaves you looking at the model,
    // which reads as "undo half worked".
    expect(drawing.activeSpace).toBe(id);
  });

  it("⚠ restores it in its OWN PLACE in the tab strip", () => {
    // Found by driving: a `Map` keeps insertion order, so a plain re-insert
    // always lands the sheet last. Delete the first of three, undo, and the tabs
    // come back in a different order than they went — a small wrongness on the
    // one operation where trusting undo matters most.
    const ids = ["One", "Two", "Three"].map((n) => {
      const c = new AddLayoutCommand(drawing, n, PAPER_SIZES["ARCH-D"].size);
      historyFor(drawing).execute(c);
      return c.made!.id;
    });
    historyFor(drawing).execute(new DeleteLayoutCommand(drawing, ids[0]));
    expect(drawing.layouts().map((l) => l.name)).toEqual(["Two", "Three"]);
    historyFor(drawing).undo();
    expect(drawing.layouts().map((l) => l.name)).toEqual(["One", "Two", "Three"]);
  });
});

describe("renaming a sheet", () => {
  it("is a LABEL change — the id does not move, so nothing else has to", () => {
    // The contrast with §7.1's layers, where the name IS the id and a rename is
    // a migration over every entity. A `Layout` has carried its own id all along.
    const cmd = new AddLayoutCommand(drawing, "Sheet 1", PAPER_SIZES["ARCH-D"].size);
    historyFor(drawing).execute(cmd);
    const id = cmd.made!.id;
    drawing.setActiveSpace(id);

    historyFor(drawing).execute(new RenameLayoutCommand(drawing, id, "Cover"));
    expect(drawing.layout(id)!.name).toBe("Cover");
    // Nothing had to follow it, which is the whole claim.
    expect(drawing.activeSpace).toBe(id);

    historyFor(drawing).undo();
    expect(drawing.layout(id)!.name).toBe("Sheet 1");
  });

  it("⚠ leaves the OLD NAME free, and the `+` then makes a new sheet with it", () => {
    // ⚠⚠ The trap the id change exists to close. The id used to be
    // `layout:${name}`, so after renaming "Sheet 1" to "Cover", `nextSheetName`
    // would offer "Sheet 1" as free — which it is, as a NAME — while the derived
    // id was still Cover's. `addLayout` returns the existing layout for an id it
    // already has, so the `+` SILENTLY SWITCHED to Cover instead of adding a
    // sheet. Exactly the failure `nextSheetName`'s own comment was written to
    // prevent, arriving through the other door.
    const first = new AddLayoutCommand(drawing, "Sheet 1", PAPER_SIZES["ARCH-D"].size);
    historyFor(drawing).execute(first);
    historyFor(drawing).execute(new RenameLayoutCommand(drawing, first.made!.id, "Cover"));

    const second = new AddLayoutCommand(drawing, "Sheet 1", PAPER_SIZES["ARCH-D"].size);
    historyFor(drawing).execute(second);
    expect(drawing.layouts().map((l) => l.name)).toEqual(["Cover", "Sheet 1"]);
    expect(second.made!.id).not.toBe(first.made!.id);
  });

  it("refuses an empty name and a duplicate, but not its own", () => {
    const a = new AddLayoutCommand(drawing, "Cover", PAPER_SIZES["ARCH-D"].size);
    const b = new AddLayoutCommand(drawing, "Plan", PAPER_SIZES["ARCH-D"].size);
    historyFor(drawing).execute(a);
    historyFor(drawing).execute(b);

    expect(layoutRenameRefusal(drawing, b.made!.id, "  ")).toMatch(/needs a name/);
    expect(layoutRenameRefusal(drawing, b.made!.id, "cover")).toMatch(/already exists/);
    // Its own name is not a clash — otherwise opening the box and pressing Enter
    // would report an error for having changed nothing.
    expect(layoutRenameRefusal(drawing, b.made!.id, "Plan")).toBeNull();
    expect(layoutRenameRefusal(drawing, b.made!.id, "Sections")).toBeNull();
  });
});

describe("page setup", () => {
  it("has two DIFFERENT sizes to test with, or the case below proves nothing", () => {
    // The guard every gate in this project has needed. `PAPER_SIZES["A3"]` is
    // undefined — the key is `ISO_A3` — and the fallback that hid it made the
    // next case assert ARCH-D equals ARCH-D.
    expect(A3).toBeDefined();
    expect(A3.width).not.toBeCloseTo(ARCH_D.width, 9);
  });

  it("changes the paper and undoes back to the old size", () => {
    const cmd = new AddLayoutCommand(drawing, "Cover", PAPER_SIZES["ARCH-D"].size);
    historyFor(drawing).execute(cmd);
    const id = cmd.made!.id;
    const before = { ...drawing.layout(id)!.paper };

    historyFor(drawing).execute(new SetLayoutPaperCommand(drawing, id, A3));
    expect(drawing.layout(id)!.paper.width).toBeCloseTo(A3.width, 9);
    historyFor(drawing).undo();
    expect(drawing.layout(id)!.paper.width).toBeCloseTo(before.width, 9);
  });
});
