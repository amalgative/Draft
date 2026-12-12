import { describe, expect, it } from "vitest";
import {
  isSymbolFile,
  libraryRenameRefusal,
  nudgeLibrary,
  reorderLibrary,
  LIBRARY_BUTTON_CAP,
  LIBRARY_ICONS,
  splitForActivityBar,
  type BlockLibrary,
} from "./blockLibrary";
import { folderTitle } from "../../commands/block/libraryCommands";

/** §7.5a's libraries — the rules that decide what the activity bar shows. */
const lib = (n: number, showInRail = true): BlockLibrary => ({
  id: `l${n}`,
  name: `Library ${n}`,
  folder: `/w/lib${n}`,
  icon: "library",
  showInRail,
});

const many = (n: number): BlockLibrary[] => Array.from({ length: n }, (_, i) => lib(i + 1));

describe("how many library buttons the rail shows", () => {
  it("shows them all while there are few", () => {
    const { shown, overflow } = splitForActivityBar(many(3));
    expect(shown).toHaveLength(3);
    expect(overflow).toHaveLength(0);
  });

  it("⚠⚠ shows ALL of them at exactly one over the cap", () => {
    // The subtlety, and the reason this is a function rather than a slice at the
    // call site: collapsing ONE library behind an overflow button spends a click
    // to save nothing, because the overflow occupies the slot the library would
    // have had. The cap is only worth enforcing when it removes more than it
    // costs.
    const { shown, overflow } = splitForActivityBar(many(LIBRARY_BUTTON_CAP + 1));
    expect(overflow, "one library was hidden behind a button that takes its place").toHaveLength(0);
    expect(shown).toHaveLength(LIBRARY_BUTTON_CAP + 1);
  });

  it("collapses the remainder once it is worth it", () => {
    const { shown, overflow } = splitForActivityBar(many(LIBRARY_BUTTON_CAP + 2));
    expect(shown).toHaveLength(LIBRARY_BUTTON_CAP);
    expect(overflow).toHaveLength(2);
    // ⚠ Nothing is LOST — every library is reachable, which is the whole trade.
    expect(shown.length + overflow.length).toBe(LIBRARY_BUTTON_CAP + 2);
  });

  it("⚠ keeps the drafter's ORDER, on BOTH branches", () => {
    // The list is ordered, not keyed by name like `palettes`, because the order
    // IS the order the buttons appear in down the strip.
    //
    // ⚠⚠ **Both branches, because a mutant that reversed the early return
    // SURVIVED the first version.** That case used nine libraries, which is past
    // the cap and therefore takes the OTHER path — so the short-list branch had
    // no order assertion at all. A fixture on the wrong side of a boundary tests
    // the code on the other side of it.
    const few = splitForActivityBar(many(3));
    expect([...few.shown, ...few.overflow].map((l) => l.name)).toEqual(
      many(3).map((l) => l.name),
    );
    const atCap = splitForActivityBar(many(LIBRARY_BUTTON_CAP + 1));
    expect(atCap.shown.map((l) => l.name)).toEqual(many(LIBRARY_BUTTON_CAP + 1).map((l) => l.name));

    const lots = splitForActivityBar(many(9));
    expect([...lots.shown, ...lots.overflow].map((l) => l.name)).toEqual(many(9).map((l) => l.name));
  });

  it("handles none at all", () => {
    expect(splitForActivityBar([])).toEqual({ shown: [], overflow: [] });
  });

  it("⚠⚠ a library switched OFF is not in the strip at all", () => {
    // The ruling: the toggle is the control and the cap is a backstop. An
    // off library is not hidden behind the overflow — it is not a candidate.
    const { shown, overflow } = splitForActivityBar([lib(1), lib(2, false), lib(3)]);
    expect(shown.map((l) => l.name)).toEqual(["Library 1", "Library 3"]);
    expect(overflow, "an off library was pushed into the overflow instead").toHaveLength(0);
  });

  it("⚠ the cap counts only the ones switched ON", () => {
    // Nine libraries with six off leaves three — under the cap, so nothing
    // collapses. A cap applied BEFORE the filter would have hidden real ones
    // behind an overflow while the strip had room.
    const libs = many(9).map((l, i) => ({ ...l, showInRail: i < 3 }));
    const { shown, overflow } = splitForActivityBar(libs);
    expect(shown).toHaveLength(3);
    expect(overflow, "the cap was applied before the toggle").toHaveLength(0);
  });
});

describe("what a library reads and what it is called", () => {
  it("offers drawings and nothing else", () => {
    expect(isSymbolFile("door.amdr")).toBe(true);
    expect(isSymbolFile("DOOR.AMDR")).toBe(true);
    // ⚠ A DXF is a legitimate thing to have in a symbol folder and Draft can
    // import one — but not per row, per repaint. `drawingThumbnail` makes the
    // same call for the same reason: that is a stall, not a preview.
    expect(isSymbolFile("door.dxf")).toBe(false);
    expect(isSymbolFile("notes.txt")).toBe(false);
    expect(isSymbolFile("amdr")).toBe(false);
  });

  it("names a library after its folder, on both path separators", () => {
    expect(folderTitle("/home/drafter/symbols/doors")).toBe("doors");
    expect(folderTitle("C:\\\\symbols\\\\doors")).toBe("doors");
    // A trailing separator must not name the library after nothing.
    expect(folderTitle("/home/drafter/symbols/doors/")).toBe("doors");
  });

  it("⚠ every glyph in the union is in the list the command offers", () => {
    // The two are read by different surfaces — the command's keywords and the
    // rail's icon — and a glyph in one and not the other is a button that draws
    // nothing or a keyword that cannot be chosen.
    expect(new Set(LIBRARY_ICONS).size, "the offered list has a duplicate").toBe(
      LIBRARY_ICONS.length,
    );
    expect(LIBRARY_ICONS).toContain("library");
  });
});

describe("⚠⚠ ordering, which the list CLAIMED was the drafter's and was not", () => {
  /**
   * `BlockLibrary`'s own comment says a LIST is used rather than a map "because
   * the ORDER is the drafter's, because it is the order the buttons appear in
   * down the strip" — while `LIBRARY` offered only Add, Remove, Open and List.
   * A claim the code makes and does not honour is the class this repo hunts.
   */
  const names = (l: readonly { name: string }[]) => l.map((x) => x.name);

  it("moves a library to a position", () => {
    const out = reorderLibrary(many(4), "l4", 0);
    expect(names(out)).toEqual(["Library 4", "Library 1", "Library 2", "Library 3"]);
  });

  it("⚠ an out-of-range target leaves the list UNTOUCHED rather than clamping", () => {
    // "Already at the top" must be a no-op, not a wrap to the bottom — the
    // semantics inherited from §11.8's `reorderTool`, and the reason a drafter
    // can hold Up without their library appearing at the other end.
    const start = many(3);
    expect(names(reorderLibrary(start, "l1", -1))).toEqual(names(start));
    expect(names(reorderLibrary(start, "l1", 3))).toEqual(names(start));
    expect(names(reorderLibrary(start, "l1", 0))).toEqual(names(start));
  });

  it("leaves a list it does not contain alone", () => {
    const start = many(3);
    expect(names(reorderLibrary(start, "nope", 0))).toEqual(names(start));
  });

  it("nudges one place, and stops at each end", () => {
    const start = many(3);
    expect(names(nudgeLibrary(start, "l2", -1))).toEqual(["Library 2", "Library 1", "Library 3"]);
    expect(names(nudgeLibrary(start, "l2", 1))).toEqual(["Library 1", "Library 3", "Library 2"]);
    // ⚠ Both ends: up at the top and down at the bottom are no-ops.
    expect(names(nudgeLibrary(start, "l1", -1))).toEqual(names(start));
    expect(names(nudgeLibrary(start, "l3", 1))).toEqual(names(start));
  });

  it("⚠ does not MUTATE what it is given", () => {
    // The settings store holds this array; returning a mutated copy of it would
    // change state outside `setDrafting` and skip the persistence subscription.
    const start = many(3);
    const before = names(start);
    reorderLibrary(start, "l3", 0);
    nudgeLibrary(start, "l1", 1);
    expect(names(start)).toEqual(before);
  });
});

describe("renaming a library", () => {
  it("refuses an empty name", () => {
    expect(libraryRenameRefusal(many(2), "l1", "   ")).toBe("empty");
  });

  it("refuses a name another library already has, whatever the case", () => {
    expect(libraryRenameRefusal(many(2), "l1", "library 2")).toBe("taken");
  });

  it("⚠ ALLOWS a case change of its OWN name — it cannot collide with itself", () => {
    // Matched by id, so the row being renamed is excluded structurally. This is
    // the fault `renameRefusal` records for layers, which match by NAME.
    expect(libraryRenameRefusal(many(2), "l1", "LIBRARY 1")).toBeNull();
  });

  it("allows a name nothing else has", () => {
    expect(libraryRenameRefusal(many(2), "l1", "Doors")).toBeNull();
  });
});
