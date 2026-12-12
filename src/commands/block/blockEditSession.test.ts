import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import {
  blockEditFor,
  blockEditHostFor,
  commitBlockEdit,
  forgetBlockEdit,
  openEditOf,
  registerBlockEdit,
  resetBlockEdits,
} from "./blockEditSession";
import { liftForEditing, seedBlocks, seedLayers } from "../../engine/scene/blockEdit";
import { historyFor } from "../../engine/commands/historyFor";
import { AddEntitiesCommand } from "../../engine/commands/entityCommands";
import type { Entity } from "../../engine/scene/entity";
import type { Layer } from "../../engine/scene/layer";

/**
 * The write-back — `spec.md` §7.4a.
 *
 * ⚠ This is the half that can LOSE WORK, so every case here is about what
 * survives: the geometry, the layers a drafter made inside the edit, and the
 * base point that decides where every reference sits.
 */

const line = (id: string, layerId = "0"): Entity =>
  ({ id, type: "line", layerId, a: { x: 0, y: 0 }, b: { x: 1, y: 1 } }) as unknown as Entity;

const layer = (id: string, name = id): Layer =>
  ({ id, name, color: "#fff", lineweight: 0.25, linetype: "Continuous", on: true, frozen: false, locked: false }) as Layer;

function hostWithBlock() {
  const host = new Drawing("host", "Host");
  host.setBlock({
    id: "b1",
    name: "doorsymbol",
    basePoint: { x: 5, y: 3 },
    entities: [line("e1")],
  });
  return host;
}

/** An edit tab, opened the way BEDIT opens one. */
function editTabFor(host: Drawing, blockId = "b1") {
  const def = host.block(blockId)!;
  const edit = new Drawing(`edit-${blockId}`, "Edit");
  edit.setLayers(seedLayers(host.layers()));
  for (const e of liftForEditing(def)) edit.add(e);
  registerBlockEdit(edit.id, {
    host,
    edit,
    rootId: host.id,
    blockId,
    blockName: def.name,
    lifted: liftForEditing(def),
  });
  return edit;
}

beforeEach(() => resetBlockEdits());

describe("writing an edit back", () => {
  it("replaces the definition's geometry, and says every reference moved with it", () => {
    const host = hostWithBlock();
    const edit = editTabFor(host);
    edit.add(line("e2"));

    const r = commitBlockEdit(edit.id, edit)!;

    expect(r.ok).toBe(true);
    expect(r.said).toContain("every reference");
    expect(host.block("b1")!.entities).toHaveLength(2);
  });

  it("⚠⚠ keeps the BASE POINT, so no reference moves", () => {
    // §7.4 stores the base point rather than normalising it "so a definition can
    // be re-based later without moving every reference to it". A write-back that
    // recomputed it would shift every insertion of the block on screen.
    const host = hostWithBlock();
    const edit = editTabFor(host);
    edit.add(line("e2"));
    commitBlockEdit(edit.id, edit);
    expect(host.block("b1")!.basePoint).toEqual({ x: 5, y: 3 });
  });

  it("⚠ merges a layer made inside the edit into the host — by ruling", () => {
    const host = hostWithBlock();
    const edit = editTabFor(host);
    edit.addLayer(layer("DOOR-SWING"));
    edit.add(line("e2", "DOOR-SWING"));

    const r = commitBlockEdit(edit.id, edit)!;

    expect(host.layer("DOOR-SWING"), "the new layer did not reach the drawing").toBeDefined();
    // ⚠ And it SAYS so. The merge is the behaviour, not a secret — a drafter who
    // gains a layer should be able to connect it to what they just did.
    expect(r.said).toContain("DOOR-SWING");
  });

  it("⚠ says nothing about layers when none were made", () => {
    const host = hostWithBlock();
    const edit = editTabFor(host);
    edit.add(line("e2"));
    expect(commitBlockEdit(edit.id, edit)!.said).not.toContain("layer");
  });

  it("⚠⚠ writes LAYERS BEFORE GEOMETRY", () => {
    // Geometry that lands referencing a layer the host does not have yet
    // resolves against nothing and draws with default appearance — on every
    // reference at once. Asserted by the outcome: the entity's layer exists.
    const host = hostWithBlock();
    const edit = editTabFor(host);
    edit.addLayer(layer("L9"));
    edit.add(line("e2", "L9"));
    commitBlockEdit(edit.id, edit);
    const written = host.block("b1")!.entities.find((e) => e.id === "e2")!;
    expect(host.layer(written.layerId)).toBeDefined();
  });
});

describe("⚠⚠ what must not silently lose work", () => {
  it("refuses a definition that would contain ITSELF, and keeps the edit open", () => {
    // A block editor makes this easy to reach: open doorsymbol, insert
    // doorsymbol. §7.4 refuses a cycle in the table so a save can never write
    // one out — but the drafter's geometry is still in the tab and must stay.
    const host = hostWithBlock();
    const edit = editTabFor(host);
    edit.add({ id: "r1", type: "blockref", layerId: "0", definitionId: "b1", at: { x: 0, y: 0 }, rotation: 0, scale: 1 } as unknown as Entity);

    const r = commitBlockEdit(edit.id, edit)!;

    expect(r.ok, "a self-containing block was accepted").toBe(false);
    expect(r.said).toContain("cannot contain itself");
    expect(host.block("b1")!.entities, "the host was written anyway").toHaveLength(1);
  });

  it("⚠ says so when the definition was purged while its tab was open", () => {
    const host = hostWithBlock();
    const edit = editTabFor(host);
    host.deleteBlock("b1");

    const r = commitBlockEdit(edit.id, edit)!;

    // ⚠ `ok` is TRUE: there is nothing to save it to and nothing keeping the tab
    // open would recover it. Holding it hostage would be a trap with no way out.
    expect(r.ok).toBe(true);
    expect(r.said).toContain("no longer in the drawing");
  });

  it("returns null for a tab that is not a block edit at all", () => {
    const plain = new Drawing("plain", "Plain");
    expect(commitBlockEdit(plain.id, plain)).toBeNull();
  });
});

describe("one tab per definition", () => {
  it("finds the tab a definition is already open in", () => {
    // Two tabs editing one block would each write the whole geometry back, so
    // the one closed SECOND would silently discard the other's work.
    const host = hostWithBlock();
    const edit = editTabFor(host);
    expect(openEditOf("b1")).toBe(edit.id);
  });

  it("forgets a tab once it has been written back", () => {
    const host = hostWithBlock();
    const edit = editTabFor(host);
    expect(blockEditFor(edit.id)).toBeDefined();
    forgetBlockEdit(edit.id);
    expect(blockEditFor(edit.id)).toBeUndefined();
    expect(openEditOf("b1"), "the definition still looks open").toBeUndefined();
  });
});

describe("⚠⚠ a definition renamed while its tab is open", () => {
  it("saves to the RIGHT block and reports its CURRENT name", () => {
    // The link stores the name it was opened with. Renaming mid-edit is a
    // plausible thing to do, and a write-back that reported the stale name
    // would tell the drafter it had saved something that no longer exists.
    const host = hostWithBlock();
    const edit = editTabFor(host);
    edit.add(line("e2"));

    const def = host.block("b1")!;
    host.setBlock({ ...def, name: "door-90" });

    const r = commitBlockEdit(edit.id, edit)!;

    expect(r.ok).toBe(true);
    // ⚠ Matched by ID, so the rename does not lose the edit...
    expect(host.block("b1")!.entities).toHaveLength(2);
    // ...and the message names what the block is called NOW.
    expect(r.said, "the write-back reported a name the drawing no longer uses").toContain("door-90");
    expect(r.said).not.toContain("doorsymbol");
  });
});

describe("⚠ a sub-block made inside the edit", () => {
  it("travels to the host, or every reference to the outer block draws a hole", () => {
    const host = hostWithBlock();
    const edit = editTabFor(host);
    edit.setBlock({ id: "hinge", name: "hinge", basePoint: { x: 0, y: 0 }, entities: [line("h1")] });
    edit.add({ id: "hr", type: "blockref", layerId: "0", definitionId: "hinge", at: { x: 0, y: 0 }, rotation: 0, scale: 1 } as unknown as Entity);

    const r = commitBlockEdit(edit.id, edit)!;

    expect(r.ok).toBe(true);
    expect(host.block("hinge"), "the sub-block did not reach the drawing").toBeDefined();
  });
});

/**
 * §7.4a's NESTED case — opening the inner block from inside the outer one.
 *
 * ⚠⚠ **This was never refused, and it silently lost the work.** The edit tab is
 * seeded with the host's whole block table and the Blocks panel lists it, so the
 * inner definition is two clicks away from inside an edit. Hosted against the
 * TAB, `blocksToMerge` then dropped the edit on the outer tab's close — because
 * the real host already knew that id — *after* the inner tab had reported that
 * every reference to it was updated.
 *
 * ⚠ Every case here closes the two tabs in a stated ORDER, because the order is
 * the thing that used to decide whether the work survived.
 */

const nestedRef = (id: string, definitionId: string): Entity =>
  ({
    id,
    type: "blockref",
    layerId: "0",
    definitionId,
    at: { x: 0, y: 0 },
    rotation: 0,
    scale: 1,
  }) as unknown as Entity;

/** A drawing holding `door`, which contains a reference to `hinge`. */
function docWithNestedBlocks() {
  const doc = new Drawing("doc", "Doc");
  doc.setBlock({ id: "hinge", name: "hinge", basePoint: { x: 0, y: 0 }, entities: [line("i1")] });
  doc.setBlock({
    id: "door",
    name: "door",
    basePoint: { x: 0, y: 0 },
    entities: [line("o1"), nestedRef("o2", "hinge")],
  });
  return doc;
}

/**
 * Exactly what `BEDIT` does, including the host resolution.
 *
 * ⚠ It calls the REAL `blockEditHostFor` rather than re-deciding the host here.
 * A helper that repeated the resolution would pass while the command was wrong,
 * which is the whole thing these cases exist to catch.
 */
function openEditFrom(current: Drawing, blockId: string, tabId: string) {
  const { host, rootId } = blockEditHostFor(current, blockId);
  const source = host.block(blockId) ?? current.block(blockId)!;
  const edit = new Drawing(tabId, "Edit");
  edit.setLayers(seedLayers(host.layers()));
  for (const b of seedBlocks(host.blocks())) edit.setBlock(b);
  for (const e of liftForEditing(source)) edit.add(e);
  registerBlockEdit(edit.id, {
    host,
    edit,
    rootId,
    blockId: source.id,
    blockName: source.name,
    lifted: liftForEditing(source),
  });
  return edit;
}

describe("⚠⚠ editing the INNER block from inside the outer one", () => {
  it("reaches the real drawing when the INNER tab closes first", () => {
    const doc = docWithNestedBlocks();
    const outer = openEditFrom(doc, "door", "tab-door");
    const inner = openEditFrom(outer, "hinge", "tab-hinge");

    inner.add(line("i2"));
    expect(commitBlockEdit(inner.id, inner)!.ok).toBe(true);
    forgetBlockEdit(inner.id);

    // ⚠ The claim the old code made and could not keep: it is in the DRAWING,
    // not merely in the tab that said so.
    expect(
      doc.block("hinge")!.entities,
      "the nested edit never reached the drawing",
    ).toHaveLength(2);

    // ...and the outer tab's close does not undo it.
    expect(commitBlockEdit(outer.id, outer)!.ok).toBe(true);
    expect(
      doc.block("hinge")!.entities,
      "closing the outer tab wrote its stale copy back over the edit",
    ).toHaveLength(2);
  });

  it("survives the OUTER tab being closed first", () => {
    const doc = docWithNestedBlocks();
    const outer = openEditFrom(doc, "door", "tab-door");
    const inner = openEditFrom(outer, "hinge", "tab-hinge");

    inner.add(line("i2"));

    // The drafter closes the door tab while the hinge tab is still open.
    expect(commitBlockEdit(outer.id, outer)!.ok).toBe(true);
    forgetBlockEdit(outer.id);

    // ⚠ The hinge edit is hosted by the DRAWING, so the tab it was opened from
    // going away does not take its write-back with it.
    expect(commitBlockEdit(inner.id, inner)!.ok).toBe(true);
    expect(doc.block("hinge")!.entities).toHaveLength(2);
  });

  it("shows the change in the outer tab, which is drawing the same definition", () => {
    const doc = docWithNestedBlocks();
    const outer = openEditFrom(doc, "door", "tab-door");
    const inner = openEditFrom(outer, "hinge", "tab-hinge");

    inner.add(line("i2"));
    commitBlockEdit(inner.id, inner);

    // ⚠ Without the refresh the drafter saves a change and watches the thing
    // they changed stay exactly as it was, with nothing to explain it.
    expect(
      outer.block("hinge")!.entities,
      "the outer tab is still drawing the copy it opened with",
    ).toHaveLength(2);
  });

  it("does not reach into an UNRELATED drawing that happens to share the id", () => {
    // ⚠⚠ A definition's id is its NAME — `blockCommands.ts` mints `id: name` —
    // so a second drawing with its own `hinge` collides exactly. The refresh
    // must narrow to one document family before it touches anything.
    const doc = docWithNestedBlocks();
    const other = new Drawing("other-doc", "Other");
    other.setBlock({ id: "hinge", name: "hinge", basePoint: { x: 0, y: 0 }, entities: [line("x1")] });
    const otherTab = openEditFrom(other, "hinge", "tab-other-hinge");

    const outer = openEditFrom(doc, "door", "tab-door");
    const inner = openEditFrom(outer, "hinge", "tab-hinge");
    inner.add(line("i2"));
    commitBlockEdit(inner.id, inner);

    expect(
      otherTab.block("hinge")!.entities,
      "a commit in one drawing rewrote another drawing's edit tab",
    ).toHaveLength(1);
    expect(other.block("hinge")!.entities).toHaveLength(1);
  });

  it("re-homes an edit of a sub-block MADE inside the outer tab", () => {
    // ⚠⚠ The one case that is legitimately hosted by the tab: the drawing has
    // never seen this definition, so it must merge out with its parent. But if
    // the parent then closes FIRST, a child still pointing at it would write
    // into a document that is about to go — silent loss by the other route.
    const doc = docWithNestedBlocks();
    const outer = openEditFrom(doc, "door", "tab-door");

    outer.setBlock({ id: "latch", name: "latch", basePoint: { x: 0, y: 0 }, entities: [line("l1")] });
    outer.add(nestedRef("lr", "latch"));

    const latchTab = openEditFrom(outer, "latch", "tab-latch");
    // Hosted by the TAB, because `doc` has never seen `latch`.
    expect(blockEditFor(latchTab.id)!.host.id).toBe(outer.id);

    latchTab.add(line("l2"));

    // The door tab closes first; `latch` merges out to the drawing.
    expect(commitBlockEdit(outer.id, outer)!.ok).toBe(true);
    forgetBlockEdit(outer.id);
    expect(doc.block("latch"), "the sub-block did not merge out").toBeDefined();

    // ⚠ And the latch tab now writes to the DRAWING instead of the closed tab.
    expect(blockEditFor(latchTab.id)!.host.id).toBe(doc.id);
    expect(commitBlockEdit(latchTab.id, latchTab)!.ok).toBe(true);
    expect(doc.block("latch")!.entities, "the re-homed edit was lost").toHaveLength(2);
  });
});

/**
 * §7.4a's write-back as an UNDOABLE step, and as an ATOMIC one.
 *
 * ⚠⚠ **`BCLOSE` used to change the host outside the undo stack**, and the harm
 * was not only that the redefinition could not be taken back: Ctrl+Z afterwards
 * SILENTLY UNDID THE PREVIOUS DRAWING OPERATION while the redefinition stayed.
 * A redefinition reaches every reference in the drawing, so the one gesture a
 * drafter reaches for after a change they regret did something else and said
 * nothing about it.
 */
describe("⚠⚠ writing a block edit back is undoable", () => {
  it("takes the REDEFINITION back, not the drafter's previous step", () => {
    const host = hostWithBlock();
    const h = historyFor(host);
    // an ordinary step first, so there is something else on the stack to take
    h.execute(new AddEntitiesCommand(host, [line("kept")]));

    const edit = editTabFor(host);
    edit.add(line("e2"));
    expect(commitBlockEdit(edit.id, edit)!.ok).toBe(true);
    expect(host.block("b1")!.entities).toHaveLength(2);

    h.undo();

    expect(
      host.block("b1")!.entities,
      "undo did not take the redefinition back",
    ).toHaveLength(1);
    expect(
      [...host.all()],
      "undo reached past the redefinition and took the previous step instead",
    ).toHaveLength(1);
  });

  it("⚠ takes the merged LAYER and the sub-block back with it", () => {
    // ⚠ All three or none: a layer made inside the edit merges into the host and
    // a sub-block built there comes with it, so an undo restoring only the
    // definition leaves the host carrying both.
    const host = hostWithBlock();
    const h = historyFor(host);
    const edit = editTabFor(host);
    edit.setLayers([...edit.layers(), layer("DOOR-SWING")]);
    edit.setBlock({ id: "hinge", name: "hinge", basePoint: { x: 0, y: 0 }, entities: [line("h1")] });
    edit.add(line("e2"));

    expect(commitBlockEdit(edit.id, edit)!.ok).toBe(true);
    expect(host.layers().some((l) => l.id === "DOOR-SWING")).toBe(true);
    expect(host.block("hinge")).toBeDefined();

    h.undo();

    expect(host.block("hinge"), "the sub-block outlived the undo").toBeUndefined();
    expect(
      host.layers().some((l) => l.id === "DOOR-SWING"),
      "the merged layer outlived the undo",
    ).toBe(false);
    expect(host.block("b1")!.entities).toHaveLength(1);
  });

  it("⚠⚠ a REFUSED close changes nothing at all", () => {
    // The layers and sub-blocks used to be merged BEFORE the cycle was found,
    // so a refusal had already changed the host while saying "nothing has been
    // saved yet".
    const host = hostWithBlock();
    const h = historyFor(host);
    const edit = editTabFor(host);
    edit.setLayers([...edit.layers(), layer("DOOR-SWING")]);
    // the definition inserts ITSELF — refused
    edit.add({
      id: "self",
      type: "blockref",
      layerId: "0",
      definitionId: "b1",
      at: { x: 0, y: 0 },
      rotation: 0,
      scale: 1,
    } as unknown as Entity);

    const r = commitBlockEdit(edit.id, edit)!;
    expect(r.ok).toBe(false);
    expect(r.said).toMatch(/cannot contain itself/);

    expect(
      host.layers().some((l) => l.id === "DOOR-SWING"),
      "a refused close merged a layer into the host anyway",
    ).toBe(false);
    expect(host.block("b1")!.entities, "a refused close changed the definition").toHaveLength(1);
    expect(h.canUndo(), "a refused close pushed an undo step").toBe(false);
  });
});
