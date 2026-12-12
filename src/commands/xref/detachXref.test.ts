import { describe, expect, it } from "vitest";
import { CATALOG } from "../../i18n/catalog";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type Entity } from "../../engine/scene/entity";
import { makeBlockRefFields, type BlockDefinition } from "../../engine/scene/block";
import { pt } from "../../engine/geometry/vec";
import { MODEL_SPACE, PAPER_SIZES } from "../../engine/scene/layout";
import { historyFor } from "../../engine/commands/historyFor";
import { detachXref } from "./xrefCommands";

/**
 * DETACH — the "delete" §7.5 never had.
 *
 * ⚠⚠ XREF's keywords were Attach, Overlay, Reload and List. There was no way to
 * take a reference back out: the panel could reload and clip, and PURGE refuses
 * a definition while any reference to it stands. A drafter who attached the
 * wrong drawing had to erase every insertion by hand and then find PURGE.
 */
const xref = (id: string, name: string, path: string, via: string[] = []): BlockDefinition => ({
  id,
  name,
  basePoint: pt(0, 0),
  entities: [makeLine(`${id}-l`, pt(0, 0), pt(10, 0), "0")],
  source: { path, mode: "attach", status: "loaded", via },
});

const refTo = (id: string, defId: string, at = pt(0, 0)): Entity => ({
  id,
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  ...makeBlockRefFields(defId, at),
});

function host(): Drawing {
  const d = new Drawing("d", "D");
  d.setBlock(xref("X1", "SITE", "/w/site.amdr"));
  d.addMany([refTo("r1", "X1"), refTo("r2", "X1", pt(50, 0))]);
  return d;
}

describe("detaching an external reference", () => {
  it("removes the definition AND every reference to it", () => {
    const d = host();
    expect(d.blockUsage().get("X1")).toBe(2);

    const why = detachXref(d, d.block("X1")!, historyFor(d));
    expect(why, "detach refused a plain, directly-attached reference").toBeNull();

    expect(d.block("X1"), "the definition survived the detach").toBeUndefined();
    expect([...d.all()].filter((e) => e.type === "blockref"), "references were left behind").toHaveLength(0);
  });

  it("⚠⚠ undoes as ONE step, definition and references together", () => {
    // ⚠ The order matters and is asserted by the outcome rather than by reading:
    // a reference restored before its definition names something that is not
    // there. Both must come back, and the reference must resolve.
    const d = host();
    detachXref(d, d.block("X1")!, historyFor(d));
    historyFor(d).undo();

    expect(d.block("X1")?.name).toBe("SITE");
    expect(d.blockUsage().get("X1"), "the references did not come back with it").toBe(2);
  });

  it("⚠ takes NESTED references with it — they came in through this file", () => {
    // §7.5's `via` chain records which host brought a reference in. One that
    // arrived through this file has no other reason to be in the drawing, and
    // leaving it would leave a reloadable row whose parent is gone.
    const d = host();
    d.setBlock(xref("X2", "PLUMBING", "/w/plumbing.amdr", ["/w/site.amdr"]));
    detachXref(d, d.block("X1")!, historyFor(d));

    expect(d.block("X2"), "a nested reference outlived the parent that brought it").toBeUndefined();
  });

  it("⚠ leaves a reference attached DIRECTLY, even from the same file tree", () => {
    // The control for the case above, and the reason `via` is matched rather
    // than nesting depth: a drawing can attach a file directly AND have it
    // arrive inside another. Only the chain tells those apart.
    const d = host();
    d.setBlock(xref("X3", "GRID", "/w/grid.amdr"));
    detachXref(d, d.block("X1")!, historyFor(d));

    expect(d.block("X3"), "a directly-attached reference was taken too").toBeDefined();
  });

  it("⚠⚠ refuses a NESTED reference, naming the parent to detach instead", () => {
    // The rule RELOAD already keeps: its geometry belongs to the parent's
    // resolution, so removing it here would be undone by the parent's next
    // reload — and the drafter would be told nothing.
    const d = host();
    d.setBlock(xref("X2", "PLUMBING", "/w/plumbing.amdr", ["/w/site.amdr"]));

    const why = detachXref(d, d.block("X2")!, historyFor(d));
    expect(why, "a nested reference was detached on its own").not.toBeNull();
    expect(d.block("X2"), "it was removed despite the refusal").toBeDefined();
  });

  it("⚠ refuses a plain block definition — it is not a reference", () => {
    const d = new Drawing("d", "D");
    d.setBlock({ id: "B1", name: "Door", basePoint: pt(0, 0), entities: [] });
    const why = detachXref(d, d.block("B1")!, historyFor(d));
    expect(why).not.toBeNull();
    expect(d.block("B1"), "a plain block was detached").toBeDefined();
  });

  it("⚠ leaves the LAYERS, which is what the echo promises", () => {
    // Not an oversight: removing them is not the inverse of the merge a load
    // does. The host may since have drawn on one or overridden it, and deleting
    // a layer takes its entities. The message says PURGE removes the empty ones.
    const d = host();
    const before = d.layers().length;
    detachXref(d, d.block("X1")!, historyFor(d));
    expect(d.layers().length).toBe(before);
  });
});

describe("⚠⚠ references in EVERY space — `all()` half-detached", () => {
  /**
   * ⚠ MEASURED before the fix, from either space: that space's reference went,
   * the other stayed, `deleteBlock` therefore refused the definition — and
   * `detachXref` returned null, so XREF said "detached". Every fixture above is
   * a `new Drawing(…)` in model space, where `all()` and the drawing agree.
   */
  function twoSpaces(activeOnSheet: boolean) {
    const d = host();
    const sheet = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.addManyTo(sheet.id, [refTo("s1", "X1")]);
    if (activeOnSheet) d.setActiveSpace(sheet.id);
    return { d, sheet };
  }

  for (const onSheet of [false, true]) {
    it(`removes the model's AND the sheet's references, detached from the ${onSheet ? "sheet" : "model"}`, () => {
      const { d } = twoSpaces(onSheet);
      expect(d.blockUsage().get("X1"), "the fixture").toBe(3);
      expect(detachXref(d, d.block("X1")!, historyFor(d))).toBeNull();
      expect(d.block("X1"), "the definition survived — a reference in another space kept it").toBeUndefined();
      for (const id of ["r1", "r2", "s1"]) expect(d.get(id), `${id} was left behind`).toBeUndefined();
    });
  }

  it("⚠⚠ REFUSES while a block definition places it, naming the block, and changes NOTHING", () => {
    // MEASURED before: the spaces' references went, `deleteBlock` kept the
    // definition (a placement in a block is a use) and XREF said "detached".
    // Ruled 2026-09-23: refuse, and name the block.
    const { d } = twoSpaces(true);
    d.setBlock({ id: "PLAN", name: "Plan", basePoint: pt(0, 0), entities: [refTo("p1", "X1")] });
    const snapshot = () =>
      JSON.stringify({ e: d.everyEntity(), b: d.blocks(), l: d.layers(), u: [...d.blockUsage()] });
    const before = snapshot();
    const depth = historyFor(d).entries().length;

    const why = detachXref(d, d.block("X1")!, historyFor(d));
    expect(why).toBe(
      CATALOG["xref.refuse.detachPlacedInBlock"].replace("{name}", "SITE").replace("{blocks}", "Plan"),
    );
    expect(snapshot(), "the refused detach changed the drawing").toBe(before);
    expect(historyFor(d).entries().length, "a refusal went on the undo stack").toBe(depth);
  });

  it("⚠ a nested reference that arrived THROUGH the detached file does not count as a holder", () => {
    // The control: X2 came in through site.amdr and is placed inside X1, the
    // way a nested reference is. Both leave together, so X1 placing X2 is a
    // placement INSIDE the detach, not a block outside it holding one.
    const d = host();
    d.setBlock(xref("X2", "PLUMBING", "/w/plumbing.amdr", ["/w/site.amdr"]));
    d.setBlock({ ...d.block("X1")!, entities: [...d.block("X1")!.entities, refTo("n1", "X2")] });
    expect(detachXref(d, d.block("X1")!, historyFor(d))).toBeNull();
    expect(d.block("X1")).toBeUndefined();
    expect(d.block("X2")).toBeUndefined();
  });

  it("⚠ undo puts each reference back in the space it came from", () => {
    const { d, sheet } = twoSpaces(false);
    detachXref(d, d.block("X1")!, historyFor(d));
    historyFor(d).undo();
    expect(d.spaceOf("r1")).toBe(MODEL_SPACE);
    expect(d.spaceOf("s1"), "the sheet's reference came back in the model").toBe(sheet.id);
    expect(d.blockUsage().get("X1")).toBe(3);
  });
});
