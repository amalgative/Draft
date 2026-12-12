import { afterEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { makeBlockRefFields, type BlockDefinition } from "../../engine/scene/block";
import type { BlockRefEntity } from "../../engine/scene/entity";
import { blockCloseCommand, blockEditCommand, saveBlockEditOnClose } from "./blockEditCommands";
import { blockEditFor, resetBlockEdits } from "./blockEditSession";
import {
  activeDocument,
  closeDocument,
  documents,
  newDocument,
  resetDocuments,
  serveBeforeClose,
  serveDocuments,
  setActiveDocument,
  type DraftDocument,
} from "../../state/documents";
import { guardUnsavedClose, resetCloseGuard } from "../file/closeGuard";

/**
 * ⛔ **Closing a block-edit tab returns to the drawing it was opened from** (DRIVE ND1).
 *
 * The ✕ on a `Name [graph]` tab landed on the NEIGHBOURING tab. The shell's ✕ reaches
 * `closeDocument` from dockview's `onDidRemovePanel`, which dockview fires BEFORE it
 * picks a successor (measured: the removed panel is still `activePanel` inside the
 * handler, and dockview then opens its most-recently-used tab — which is whichever
 * tab the store's reconciliation has just fronted). So the store's choice is the one
 * the drafter sees, and the store chose the neighbour.
 *
 * ⚠ `BCLOSE` used the same neighbour rule. It looked right because an edit tab is
 * appended LAST and the host was usually the tab before it; with any other drawing
 * opened after the host, BCLOSE landed on that drawing too. Both are driven here with
 * a drawing between the host and the edit tab, which is the arrangement that tells
 * "back home" from "next door".
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

let served: (() => void) | null = null;
let unhook: (() => void) | null = null;

/** A shell that builds documents the way the app's does (`nestedBlockEdit.test.ts`). */
function serveShell(): void {
  let n = 0;
  served = serveDocuments((): DraftDocument => {
    const drawing = new Drawing(`tab-${++n}`, `Drawing${n}`);
    const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
    return { drawing, session };
  });
  // The shell's REAL `beforeClose` composition, repeated because it lives in `App.tsx`.
  unhook = serveBeforeClose((id) => {
    if (blockEditFor(id)) return saveBlockEditOnClose(id, () => {});
    const doc = documents().find((d) => d.drawing.id === id);
    return doc ? guardUnsavedClose(doc.drawing, () => {}) : true;
  });
}

afterEach(() => {
  unhook?.();
  unhook = null;
  resetCloseGuard();
  served?.();
  served = null;
  resetDocuments();
  resetBlockEdits();
});

const block = (d: Drawing, id: string, entities: BlockDefinition["entities"]): void => {
  d.setBlock({ id, name: id, basePoint: { x: 0, y: 0 }, entities });
};

const ref = (d: Drawing, definitionId: string): BlockRefEntity =>
  ({
    id: d.nextId(),
    layerId: d.activeLayer,
    color: "BYLAYER",
    linetype: "BYLAYER",
    lineweight: -1,
    ...makeBlockRefFields(definitionId, { x: 0, y: 0 }, { rotation: 0, scale: 1 }),
  }) as BlockRefEntity;

/** HOST, then ANOTHER drawing opened after it, with the host in front. */
function twoDrawings(): { host: DraftDocument; other: DraftDocument } {
  serveShell();
  const host = newDocument()!;
  const other = newDocument()!;
  block(host.drawing, "hinge", [makeLine("i1", { x: 0, y: 0 }, { x: 1, y: 0 }, host.drawing.activeLayer)]);
  block(host.drawing, "door", [makeLine("o1", { x: 0, y: 0 }, { x: 0, y: 5 }, host.drawing.activeLayer), ref(host.drawing, "hinge")]);
  host.drawing.markSaved();
  setActiveDocument(host.drawing.id);
  return { host, other };
}

/** `BEDIT <name>` in a given session; returns the tab it opened. */
async function bedit(session: CommandSession, name: string): Promise<DraftDocument> {
  const running = session.run(blockEditCommand);
  await settle();
  session.submitText(name);
  await running;
  await settle();
  return activeDocument()!;
}

const activeId = () => activeDocument()?.drawing.id;

describe("⛔ a block-edit tab goes BACK to where it was opened from", () => {
  it("⛔ its ✕ (the shell's `closeDocument`) returns to the host, not the neighbouring tab", async () => {
    const { host, other } = twoDrawings();
    const edit = await bedit(host.session, "door");
    // ⚠ The premise: the edit tab's neighbour is NOT the host.
    expect(documents().map((d) => d.drawing.id)).toEqual([host.drawing.id, other.drawing.id, edit.drawing.id]);
    expect(activeId()).toBe(edit.drawing.id);
    expect(closeDocument(edit.drawing.id)).toBe(true);
    expect(activeId(), "the ✕ landed next door rather than at home").toBe(host.drawing.id);
  });

  it("⛔ BCLOSE returns to the host too — the same rule, not the neighbour agreeing by luck", async () => {
    const { host, other } = twoDrawings();
    const edit = await bedit(host.session, "door");
    await edit.session.run(blockCloseCommand);
    await settle();
    expect(documents().map((d) => d.drawing.id)).toEqual([host.drawing.id, other.drawing.id]);
    expect(activeId()).toBe(host.drawing.id);
  });

  it("⚠ a NESTED edit returns to the edit tab it was opened from, which is where the drafter was", async () => {
    const { host } = twoDrawings();
    const outer = await bedit(host.session, "door");
    const inner = await bedit(outer.session, "hinge");
    expect(closeDocument(inner.drawing.id)).toBe(true);
    expect(activeId()).toBe(outer.drawing.id);
    expect(closeDocument(outer.drawing.id)).toBe(true);
    expect(activeId()).toBe(host.drawing.id);
  });

  it("⚠ closing one in the BACKGROUND leaves the drafter where they are", async () => {
    const { host, other } = twoDrawings();
    const edit = await bedit(host.session, "door");
    setActiveDocument(other.drawing.id);
    expect(closeDocument(edit.drawing.id)).toBe(true);
    expect(activeId()).toBe(other.drawing.id);
  });

  it("⚠ a home that has closed since is ignored, and the neighbour rule stands", async () => {
    const { host, other } = twoDrawings();
    const edit = await bedit(host.session, "door");
    // The host goes first (through no guard: it is saved).
    expect(closeDocument(host.drawing.id)).toBe(true);
    setActiveDocument(edit.drawing.id);
    expect(closeDocument(edit.drawing.id)).toBe(true);
    expect(activeId()).toBe(other.drawing.id);
  });
});
