import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  forgetBlockEdit,
  registerBlockEdit,
  resetBlockEdits,
} from "./blockEditSession";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, type BlockRefEntity, type Entity } from "../../engine/scene/entity";
import { makeBlockRefFields } from "../../engine/scene/block";
import { preselectBlock, purgeBlock, unusedBlocks } from "./blockCommands";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import { DeleteEntitiesCommand } from "../../engine/commands/entityCommands";
import { describeUse } from "../../ui/panels/BlocksPanel";
import { registry } from "../registry";
import { availabilityOf, unavailableReason } from "../availability";

/**
 * PURGE, and the Blocks panel's row (spec.md §7.4, §11.4).
 *
 * `deleteBlock` existed on the Drawing, was tested, and NO COMMAND REACHED IT —
 * a drafter could make a definition they did not want and had no way to remove
 * it. So what is worth testing is the rule the engine already had and nothing
 * exposed: a definition still referenced cannot go.
 */
function withBlock(name: string, refs: number): Drawing {
  const d = new Drawing("d1", "Drawing1");
  const parts: Entity[] = [makeLine("b1", { x: 0, y: 0 }, { x: 1, y: 0 }, d.activeLayer)];
  d.setBlock({ id: name, name, basePoint: { x: 0, y: 0 }, entities: parts });
  for (let i = 0; i < refs; i++) {
    const ref: BlockRefEntity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      color: "BYLAYER",
      linetype: "BYLAYER",
      lineweight: -1,
      ...makeBlockRefFields(name, { x: i, y: 0 }, { rotation: 0, scale: 1 }),
    } as BlockRefEntity;
    d.add(ref);
  }
  return d;
}

describe("purging a definition", () => {
  it("takes one nothing references", () => {
    const d = withBlock("Door", 0);
    expect(purgeBlock(d, "Door", historyFor(d))).toBeNull();
    expect(d.blocks()).toHaveLength(0);
  });

  it("REFUSES one that is in use, and counts the references", () => {
    // The engine's own rule: an orphaned reference would draw nothing with no
    // way to say why. The COUNT is what makes the refusal actionable.
    const d = withBlock("Door", 3);
    expect(purgeBlock(d, "Door", historyFor(d))).toBe('"Door" is used by 3 references — erase them first.');
    expect(d.blocks()).toHaveLength(1);
  });

  it("says 'reference' rather than 'references' for one", () => {
    const one = withBlock("Door", 1);
    expect(purgeBlock(one, "Door", historyFor(one))).toMatch(/1 reference —/);
  });

  it("refuses a name that is not a definition, rather than doing nothing", () => {
    const none = withBlock("Door", 0);
    expect(purgeBlock(none, "Window", historyFor(none))).toMatch(/no such block/i);
  });
});

describe("which definitions PURGE can take", () => {
  it("lists only the unreferenced ones", () => {
    const d = withBlock("Door", 2);
    d.setBlock({ id: "Spare", name: "Spare", basePoint: { x: 0, y: 0 }, entities: [] });
    expect(unusedBlocks(d).map((b) => b.name)).toEqual(["Spare"]);
  });

  it("is UNAVAILABLE when every definition is in use", () => {
    // The same predicate the menu greys on. A PURGE offered with nothing to
    // purge is a menu item that fails on click.
    const def = registry.get("block.purge")!;
    expect(unavailableReason(def, availabilityOf(withBlock("Door", 1)))).toMatch(/every block/);
    expect(unavailableReason(def, availabilityOf(withBlock("Door", 0)))).toBeNull();
  });
});

describe("a block chosen somewhere other than INSERT's prompt", () => {
  it("skips the name prompt, and is CONSUMED so the next INSERT asks again", async () => {
    // §3.4's noun-verb rule applied to blocks. The consumption is the half that
    // matters: a preselection outliving the command it was made for would fire
    // on some unrelated later INSERT and put the wrong symbol down with nothing
    // on screen explaining why — the same reason §6.8's snap override is
    // one-shot.
    const d = withBlock("Door", 0);
    const log: string[] = [];
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text) => log.push(text),
    });
    const insert = registry.get("block.insert")!;

    preselectBlock("Door");
    void session.run(insert);
    await Promise.resolve();
    expect(log).toContain('Inserting "Door".');
    expect(session.prompt).toMatch(/insertion point/);

    session.cancel();
    void session.run(insert);
    await Promise.resolve();
    expect(session.prompt).toMatch(/block name/);
    session.cancel();
  });
});

describe("what a panel row says", () => {
  it("spells UNUSED out rather than showing a zero", () => {
    // It is the state that means something — the one that decides whether the
    // row can be purged at all.
    expect(describeUse(0, 4)).toBe("Unused · 4 objects");
    expect(describeUse(1, 1)).toBe("1 reference · 1 object");
    expect(describeUse(7, 2)).toBe("7 references · 2 objects");
  });
});

/**
 * ⚠⚠ A definition OPEN FOR EDITING cannot be purged — §7.4a.
 *
 * The Blocks panel's ✕ is enabled on anything unreferenced, and a definition
 * being edited in another tab is usually unreferenced — so the click threw away
 * work in flight. The far end already announced it, but only later, when the
 * drafter closed the edit tab and was told there was nothing left to save it
 * to. Refused at the near end instead, while the edit still exists.
 */
describe("⚠⚠ purging a definition somebody is editing", () => {
  beforeEach(() => resetBlockEdits());
  afterEach(() => resetBlockEdits());

  it("REFUSES while its edit tab is open, and says which tab", () => {
    const d = withBlock("Door", 0);
    // Unreferenced, so nothing else stands between it and the panel's ✕.
    expect(purgeBlock(d, "Door", historyFor(d)), "the fixture was not purgeable to begin with").toBeNull();

    const again = withBlock("Door", 0);
    const edit = new Drawing("edit-1", "Door [block]");
    registerBlockEdit(edit.id, {
      host: again,
      edit,
      rootId: again.id,
      blockId: "Door",
      blockName: "Door",
      lifted: [],
    });

    const why = purgeBlock(again, "Door", historyFor(again));
    expect(why, "an open edit was purged from under the drafter").not.toBeNull();
    expect(why!).toMatch(/open for editing/);
    expect(again.blocks(), "the definition went anyway").toHaveLength(1);
  });

  it("allows it again once the edit tab has gone", () => {
    // ⚠ The other direction: a guard that never lets go is a definition that
    // can never be purged after it has once been edited.
    const d = withBlock("Door", 0);
    const edit = new Drawing("edit-1", "Door [block]");
    registerBlockEdit(edit.id, {
      host: d,
      edit,
      rootId: d.id,
      blockId: "Door",
      blockName: "Door",
      lifted: [],
    });
    expect(purgeBlock(d, "Door", historyFor(d))).not.toBeNull();

    forgetBlockEdit(edit.id);
    expect(purgeBlock(d, "Door", historyFor(d)), "it stayed unpurgeable after the tab closed").toBeNull();
    expect(d.blocks()).toHaveLength(0);
  });
});

/**
 * ⚠⚠ **PURGE outside the undo stack could leave an ORPHANED REFERENCE** — the
 * one thing `deleteBlock`'s own comment exists to prevent.
 *
 * The refusal asks whether anything references the definition NOW, and that
 * answer GOES STALE: erase the last insertion, purge, then Ctrl+Z. The erase
 * undoes, the reference returns, and the definition it names is gone for good —
 * geometry that draws nothing with no way to say why. The guard never failed; it
 * was asked at a moment when its answer was true.
 *
 * ⚠ Deleting a LAYER has always gone through `DeleteLayerCommand`. Definitions
 * were the outlier, which is why nobody had noticed the stack was not involved.
 */
describe("⚠⚠ purging is undoable", () => {
  const refTo = (d: Drawing, name: string): BlockRefEntity =>
    ({
      id: d.nextId(),
      layerId: d.activeLayer,
      color: "BYLAYER",
      linetype: "BYLAYER",
      lineweight: -1,
      ...makeBlockRefFields(name, { x: 0, y: 0 }, { rotation: 0, scale: 1 }),
    }) as BlockRefEntity;

  it("puts the definition back on undo", () => {
    const d = withBlock("Door", 0);
    const h = historyFor(d);

    expect(purgeBlock(d, "Door", h)).toBeNull();
    expect(d.blocks(), "the purge did not happen").toHaveLength(0);

    expect(h.canUndo(), "PURGE pushed no undo step").toBe(true);
    h.undo();
    expect(d.blockByName("Door"), "undo did not bring the definition back").toBeDefined();
  });

  it("⚠ restores the WHOLE definition, base point included", () => {
    // §7.4 stores the base point rather than normalising it away, so anything
    // less than the whole definition moves every reference made afterwards.
    const d = withBlock("Door", 0);
    d.setBlock({ ...d.blockByName("Door")!, basePoint: { x: 7, y: 3 } });
    const h = historyFor(d);

    purgeBlock(d, "Door", h);
    h.undo();

    expect(d.blockByName("Door")!.basePoint).toEqual({ x: 7, y: 3 });
    expect(d.blockByName("Door")!.entities).toHaveLength(1);
  });

  it("⚠⚠ ERASE the last reference, PURGE, then Ctrl+Z — no orphan", () => {
    const d = new Drawing("orphan", "D");
    d.setBlock({
      id: "Door",
      name: "Door",
      basePoint: { x: 0, y: 0 },
      entities: [makeLine("p1", { x: 0, y: 0 }, { x: 1, y: 0 }, d.activeLayer)],
    });
    const ref = refTo(d, "Door");
    d.add(ref);
    const h = historyFor(d);

    // An ordinary undoable erase leaves the definition unreferenced...
    h.execute(new DeleteEntitiesCommand(d, [ref.id]));
    // ...so PURGE accepts it, correctly, on the information it has.
    expect(purgeBlock(d, "Door", h)).toBeNull();

    // The drafter changes their mind. ONE undo takes the purge back...
    h.undo();
    expect(d.blockByName("Door"), "the purge did not undo").toBeDefined();
    // ...and the second takes the erase back, to a definition that still exists.
    h.undo();

    const back = [...d.all()];
    expect(back, "the erase did not undo").toHaveLength(1);
    expect(
      d.blockByName("Door"),
      "the restored reference names a definition the drawing no longer has",
    ).toBeDefined();
  });
});
