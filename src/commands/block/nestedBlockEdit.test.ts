import { afterEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { makeBlockRefFields } from "../../engine/scene/block";
import type { BlockRefEntity } from "../../engine/scene/entity";
import { blockCloseCommand, blockEditCommand } from "./blockEditCommands";
import { closeDocument } from "../../state/documents";
import { resetBlockEdits } from "./blockEditSession";
import {
  documents,
  activeDocument,
  resetDocuments,
  serveBeforeClose,
  serveDocuments,
  type DraftDocument,
} from "../../state/documents";
import { guardUnsavedClose, resetCloseGuard } from "../file/closeGuard";
import { blockEditFor } from "./blockEditSession";
import { saveBlockEditOnClose } from "./blockEditCommands";

/**
 * §7.4a's nested block edit, driven through the REAL `BEDIT` and `BCLOSE`.
 *
 * ⚠⚠ **`blockEditSession.test.ts` covers the write-back; this covers the
 * COMMANDS.** The two halves fail differently: the session tests would go on
 * passing if `BEDIT` seeded the edit tab from the wrong drawing or lifted a
 * stale copy of the definition, because they build the tab themselves. Nothing
 * here builds a tab — `newDocument` does, exactly as it does in the app.
 *
 * ⚠ The shell is a factory, the same seam `NEW` uses. Absent means headless,
 * and `BEDIT` says so rather than half-opening something nothing can draw.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

let served: (() => void) | null = null;
const echoes: string[] = [];

/** A shell that builds documents the way the app's does. */
function serveShell(): void {
  let n = 0;
  served = serveDocuments((): DraftDocument => {
    const drawing = new Drawing(`tab-${++n}`, `Drawing${n}`);
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (t) => echoes.push(t),
    });
    return { drawing, session };
  });
}

let unhook: (() => void) | null = null;

/**
 * The shell's REAL `beforeClose` composition — a block edit writes itself back,
 * anything else is refused while it has unsaved work.
 *
 * ⚠ It is repeated here rather than imported because it lives in `App.tsx`,
 * which this suite cannot mount. That is exactly why the two guards could
 * contradict each other unnoticed: each was tested alone.
 */
function installShellCloseHook(): void {
  unhook = serveBeforeClose((id) => {
    if (blockEditFor(id)) return saveBlockEditOnClose(id, () => {});
    const doc = documents().find((d) => d.drawing.id === id);
    if (!doc) return true;
    return guardUnsavedClose(doc.drawing, () => {});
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
  echoes.length = 0;
});

const ref = (d: Drawing, definitionId: string): BlockRefEntity =>
  ({
    id: d.nextId(),
    layerId: d.activeLayer,
    color: "BYLAYER",
    linetype: "BYLAYER",
    lineweight: -1,
    ...makeBlockRefFields(definitionId, { x: 0, y: 0 }, { rotation: 0, scale: 1 }),
  }) as BlockRefEntity;

/** A drawing whose `door` definition contains a reference to `hinge`. */
function docWithNested() {
  const doc = new Drawing("doc", "Doc");
  doc.setBlock({
    id: "hinge",
    name: "hinge",
    basePoint: { x: 0, y: 0 },
    entities: [makeLine("i1", { x: 0, y: 0 }, { x: 1, y: 0 }, doc.activeLayer)],
  });
  doc.setBlock({
    id: "door",
    name: "door",
    basePoint: { x: 0, y: 0 },
    entities: [makeLine("o1", { x: 0, y: 0 }, { x: 0, y: 5 }, doc.activeLayer), ref(doc, "hinge")],
  });
  const session = new CommandSession(doc, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { doc, session };
}

/** `BEDIT <name>` against a given session, answering the one prompt it asks. */
async function bedit(session: CommandSession, name: string): Promise<DraftDocument> {
  const running = session.run(blockEditCommand);
  await settle();
  session.submitText(name);
  await running;
  await settle();
  const doc = activeDocument();
  if (!doc) throw new Error(`BEDIT ${name} opened no tab — echoes: ${echoes.join(" | ")}`);
  return doc;
}

describe("⚠⚠ BEDIT inside a block edit — driven through the real commands", () => {
  it("opens the nested definition and writes it back to the DRAWING", async () => {
    serveShell();
    const { doc, session } = docWithNested();

    // BEDIT door
    const outer = await bedit(session, "door");
    expect(outer.drawing.name).toBe("door [block]");
    // ⚠ The seeded table is why this is reachable at all: the Blocks panel
    // lists it, so `hinge` is two clicks away from inside the door tab.
    expect(outer.drawing.block("hinge"), "the tab cannot draw the nested block").toBeDefined();

    // BEDIT hinge, FROM INSIDE the door tab
    const inner = await bedit(outer.session, "hinge");
    expect(inner.drawing.name).toBe("hinge [block]");
    expect([...inner.drawing.all()]).toHaveLength(1);

    // The drafter adds a line to the hinge, then BCLOSE.
    inner.drawing.add(makeLine("i2", { x: 0, y: 9 }, { x: 1, y: 9 }, inner.drawing.activeLayer));
    await inner.session.run(blockCloseCommand);
    await settle();

    // ⚠⚠ THE CLAIM THE OLD CODE MADE AND COULD NOT KEEP. It reported
    // "every reference to it is updated" and the drawing never saw it.
    expect(
      doc.block("hinge")!.entities,
      "the nested edit never reached the drawing",
    ).toHaveLength(2);
    expect(echoes.join(" | ")).toContain("every reference to it is updated");

    // The door tab is still open and now draws the hinge as it is.
    expect(
      outer.drawing.block("hinge")!.entities,
      "the door tab is still drawing the copy it opened with",
    ).toHaveLength(2);

    // And closing the door tab does not put the old hinge back.
    await outer.session.run(blockCloseCommand);
    await settle();
    expect(doc.block("hinge")!.entities).toHaveLength(2);
    expect(doc.block("door")!.entities).toHaveLength(2);
  });

  it("refuses a SECOND tab on the definition already open nested", async () => {
    // ⚠ One tab per definition is what stops two write-backs racing, and the
    // nested route must not be a way around it.
    serveShell();
    const { session } = docWithNested();
    const outer = await bedit(session, "door");
    const inner = await bedit(outer.session, "hinge");

    const before = documents().length;
    // Asked for again from the ORIGINAL drawing, not the tab it was opened from.
    await bedit(session, "hinge");
    expect(documents(), "a second tab opened on the same definition").toHaveLength(before);
    expect(activeDocument()!.drawing.id, "it did not step to the open one").toBe(inner.drawing.id);
    expect(echoes.join(" | ")).toContain("already open for editing");
  });

  it("lifts the HOST's copy, not the tab's stale one", async () => {
    // ⚠⚠ The door tab's block table is a snapshot taken when it opened. If the
    // drawing's `hinge` moves on afterwards, opening it from inside the door
    // tab must give the CURRENT definition — a stale lift would be written back
    // over the newer one on close, losing whatever changed it.
    serveShell();
    const { doc, session } = docWithNested();
    const outer = await bedit(session, "door");

    const current = doc.block("hinge")!;
    doc.setBlock({
      ...current,
      entities: [
        ...current.entities,
        makeLine("i9", { x: 5, y: 5 }, { x: 6, y: 6 }, doc.activeLayer),
      ],
    });
    expect(outer.drawing.block("hinge")!.entities, "the tab's snapshot moved").toHaveLength(1);

    const inner = await bedit(outer.session, "hinge");
    expect(
      [...inner.drawing.all()],
      "BEDIT lifted the tab's stale copy instead of the drawing's",
    ).toHaveLength(2);
  });
});

/**
 * ⚠⚠ **`BCLOSE` and the unsaved-changes guard contradicted each other.**
 *
 * `blockCloseCommand` forgets the link BEFORE calling `closeDocument`, so by the
 * time the shell's hook runs, the document is no longer recognisable as a block
 * edit — and it fell through to the guard, which saw an edit document full of
 * the drafter's new geometry and REFUSED. `BCLOSE` announced *"Saved"* and the
 * tab stayed open with a refusal underneath contradicting it.
 *
 * ⚠ Neither guard was wrong alone, and each had tests. Found by driving.
 */
describe("⚠⚠ BCLOSE with the shell's close guard installed", () => {
  it("actually closes the tab after saving", async () => {
    serveShell();
    const { doc, session } = docWithNested();
    installShellCloseHook();

    const edit = await bedit(session, "door");
    // the drafter changes the definition, so the edit document is now DIRTY
    edit.drawing.add(makeLine("x1", { x: 0, y: 9 }, { x: 4, y: 9 }, edit.drawing.activeLayer));
    expect(edit.drawing.modified, "the fixture is not exercising the guard").toBe(true);

    await edit.session.run(blockCloseCommand);
    await settle();

    expect(
      documents().map((d) => d.drawing.id),
      "BCLOSE saved and then the unsaved-changes guard refused the close",
    ).not.toContain(edit.drawing.id);
    // ...and the save really did land, so nothing was traded for the close.
    expect(doc.block("door")!.entities).toHaveLength(3);
  });

  it("⚠ still refuses an ORDINARY dirty drawing, so the fix did not blunt it", () => {
    // The positive control: if `markSaved` had been applied to the wrong thing,
    // or the hook short-circuited, this would close too.
    serveShell();
    const { doc } = docWithNested();
    installShellCloseHook();
    doc.add(makeLine("y1", { x: 0, y: 0 }, { x: 1, y: 1 }, doc.activeLayer));

    expect(closeDocument(doc.id), "an ordinary dirty drawing closed").toBe(false);
  });
});

/**
 * ⚠⚠ The THIRD pairing in the shell's `beforeClose` composition: a block edit
 * whose write-back is REFUSED, closed by the tab's ✕.
 *
 * The two halves are independently correct and were independently tested. Put
 * together they have to agree on one thing: `closeDocument` must return FALSE,
 * because dockview has already taken the tab out of the strip by then and the
 * shell only reconciles it back when the close is refused. If the hook returned
 * true here the tab would go, taking an edit that was never saved with it —
 * exactly what the refusal exists to prevent.
 */
describe("⚠⚠ a REFUSED block edit closed by the tab's ✕", () => {
  it("vetoes the close, so the shell can put the tab back", async () => {
    serveShell();
    const { session } = docWithNested();
    installShellCloseHook();

    const outer = await bedit(session, "door");
    // Insert the definition into ITSELF — §7.4a's refusal.
    outer.drawing.add(ref(outer.drawing, "door"));

    const before = documents().length;
    expect(
      closeDocument(outer.drawing.id),
      "the ✕ closed an edit whose write-back was refused",
    ).toBe(false);
    expect(documents(), "the document went anyway").toHaveLength(before);
    expect(
      documents().map((d) => d.drawing.id),
      "the edit tab is gone despite the refusal",
    ).toContain(outer.drawing.id);
  });

  it("⚠ and closes normally once the cycle is removed", () => {
    // The positive control: without this, a veto that never lifted would read
    // as "refusal works" while making the tab unclosable forever.
    serveShell();
    const { session } = docWithNested();
    installShellCloseHook();
    return (async () => {
      const outer = await bedit(session, "door");
      const cycle = ref(outer.drawing, "door");
      outer.drawing.add(cycle);
      expect(closeDocument(outer.drawing.id)).toBe(false);

      outer.drawing.remove([cycle.id]);
      expect(
        closeDocument(outer.drawing.id),
        "the tab stayed unclosable after the cycle was removed",
      ).toBe(true);
    })();
  });
});
