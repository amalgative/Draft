import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * ⚠ Only the PICKER is mocked. `startFromTemplate` reads through `amdrRead`,
 * which without Tauri reads the browser's file store (a real `.amdt` since W2)
 * — so the template below is a real
 * one, deserialised by the real code, and the assertions are about what the
 * command did with it rather than about a stub.
 */
let picked: string | null = null;
vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return { ...actual, pickFileToRead: vi.fn(async () => picked) };
});

import { templateCommand } from "./templateCommands";
import { CommandSession } from "../session";
import { Drawing, createDrawing } from "../../engine/scene/drawing";
import {
  addDocument,
  documentLabel,
  documents,
  resetDocuments,
  serveDocuments,
  shellDocument,
  type DraftDocument,
} from "../../state/documents";
import { serialize } from "../../io/amdr";
import { makeLine } from "../../engine/scene/entity";
import { historyFor } from "../../engine/commands/historyFor";
import { AddEntitiesCommand } from "../../engine/commands/entityCommands";
import { pt } from "../../engine/geometry/vec";
import { DEFAULT_UNITS } from "../../engine/units/units";
import { amdrWrite } from "../../ipc/commands";
import { resetWritten } from "../../ipc/browserFiles";

/**
 * ⛔⛔ **`NEW FROM TEMPLATE` REPORTED SUCCESS AND MADE NOTHING**, from the start
 * screen — the first thing a new drafter does. Driven 2026-09-10 on a shipping
 * build: *"Started from Architectural (imperial).amdt."*, the layer dropdown
 * filled with the template's layers, the tab strip still read `Start`, the
 * canvas still read *"No drawing is open"*, and `LINE` then answered *"Line
 * needs a drawing. NEW starts one, or OPEN opens one."*
 *
 * ⚠⚠ **The cause was that `ctx.drawing` IS the shell there**, and the command
 * loaded the template straight into it. Everything the drafter saw was real —
 * the chrome renders against the shell — and the drawing was not.
 *
 * ⛔ **And `withoutADrawing.ts` let it through on a CLAIM.** `file.template`
 * sits in a list headed *"The commands that MAKE a drawing, plus leaving"*,
 * and it did not make one. **A membership test asserting that entry passes
 * whether or not the claim is true** — which is why this file runs the command
 * and asks the document store, rather than asking the list.
 */
afterEach(() => {
  resetDocuments();
  picked = null;
});

/** A shell, as `App` serves one. */
function serveShell(): () => void {
  return serveDocuments((scaffolding = false): DraftDocument => {
    const drawing = createDrawing(undefined, scaffolding);
    return {
      drawing,
      session: new CommandSession(drawing, {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: () => {},
      }),
    };
  });
}

class MemoryStorage {
  private map = new Map<string, string>();
  getItem = (k: string): string | null => this.map.get(k) ?? null;
  setItem = (k: string, v: string): void => void this.map.set(k, v);
  removeItem = (k: string): void => void this.map.delete(k);
  clear = (): void => this.map.clear();
  key = (i: number): string | null => [...this.map.keys()][i] ?? null;
  get length(): number {
    return this.map.size;
  }
}

/** A template on "disk", with one line in it so its arrival is observable. */
async function seedTemplate(path: string): Promise<void> {
  const tpl = new Drawing("tpl", "TPL");
  tpl.add(makeLine(tpl.nextId(), pt(0, 0), pt(42, 0), tpl.activeLayer));
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
  resetWritten();
  // ⚠ A real `.amdt` since W2 (it was JSON in the localStorage slot).
  await amdrWrite(path, JSON.stringify(serialize(tpl, DEFAULT_UNITS)));
  picked = path;
}

const runOnShell = async (): Promise<string[]> => {
  const shell = shellDocument()!;
  const log: string[] = [];
  const session = new CommandSession(shell.drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  await session.run(templateCommand);
  return log;
};

describe("⛔⛔ NEW FROM TEMPLATE from the start screen makes a real drawing", () => {
  it("⛔ makes a document rather than filling the shell", async () => {
    const off = serveShell();
    await seedTemplate("tpl.amdt");
    const shell = shellDocument()!;

    await runOnShell();
    off();

    expect(
      documents(),
      "TEMPLATE reported success and made no document — the drafter is left on the start screen",
    ).toHaveLength(1);
    expect(
      documents()[0]!.drawing,
      "the template was loaded into the SHELL, which is the defect itself",
    ).not.toBe(shell.drawing);
  });

  it("⛔ and the template's contents land in that document, not nowhere", async () => {
    const off = serveShell();
    await seedTemplate("tpl.amdt");

    await runOnShell();
    off();

    const made = documents()[0]!.drawing;
    expect(
      [...made.modelSpace().all()].some((e) => e.type === "line"),
      "a document appeared but the template did not arrive in it",
    ).toBe(true);
  });

  /**
   * ⛔⛔ **A TAB, NOT A REPLACEMENT** — the ruling of 2026-09-10. TEMPLATE used
   * to load into the drawing it was run on; it now opens one, like `NEW`. This
   * is the direction a fix that only special-cased the shell would leave broken.
   */
  it("⛔ with a real drawing open it opens a SECOND tab and leaves that drawing alone", async () => {
    const off = serveShell();
    await seedTemplate("tpl.amdt");
    const mine = new Drawing("mine", "Mine");
    const log: string[] = [];
    const session = new CommandSession(mine, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (t) => log.push(t),
    });

    await session.run(templateCommand);
    off();

    expect(documents(), "TEMPLATE replaced the current tab instead of opening one").toHaveLength(1);
    expect(
      [...mine.modelSpace().all()],
      "the template was loaded into the drawing the command was run on",
    ).toHaveLength(0);
    expect(
      [...documents()[0]!.drawing.modelSpace().all()].some((e) => e.type === "line"),
      "the new tab did not receive the template",
    ).toBe(true);
  });

  /**
   * ⛔⛔ **THE REFUSAL IS GONE, and this is what says so.** *"This drawing has
   * unsaved changes — SAVE first, or undo them"* existed only because TEMPLATE
   * overwrote the current tab. It opens one now, and **a new tab destroys
   * nothing** — the same removal `NEW` had when multi-document landed. A
   * refusal that outlived its reason is a refusal a drafter cannot act on.
   */
  it("⛔ does NOT refuse over unsaved changes — it opens a tab beside them", async () => {
    const off = serveShell();
    await seedTemplate("tpl.amdt");
    const dirty = new Drawing("dirty", "Dirty");
    historyFor(dirty).execute(
      new AddEntitiesCommand(dirty, [makeLine("L", pt(0, 0), pt(10, 0), dirty.activeLayer)]),
    );
    expect(dirty.modified, "the fixture is not dirty, so this proves nothing").toBe(true);

    const log: string[] = [];
    const session = new CommandSession(dirty, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (t) => log.push(t),
    });
    await session.run(templateCommand);
    off();

    expect(log.join(" "), "the unsaved-changes refusal outlived the reason for it").not.toMatch(
      /unsaved changes/i,
    );
    expect(documents(), "a dirty drawing still blocked the new tab").toHaveLength(1);
    expect([...dirty.modelSpace().all()], "the dirty drawing was overwritten").toHaveLength(1);
  });

  /** ⚠ Cancelling the chooser must make nothing at all. */
  it("⚠ makes no document when the chooser is cancelled", async () => {
    const off = serveShell();
    picked = null;
    await runOnShell();
    off();
    expect(documents(), "a cancelled TEMPLATE left an empty tab behind").toHaveLength(0);
  });
});

/**
 * ⛔⛔ **THE TAB LOST ITS NAME TO AN UNRELATED EVENT.** A drawing started from
 * `Architectural (imperial).amdt` was labelled that — until **any other
 * document was created**, at which point it silently became `Drawing9`.
 * Driven 2026-09-10:
 *
 * ```
 * before:            Drawing7 •  Drawing8 •  Architectural (imperial) • ✕
 * after a plain NEW: Drawing7 •  Drawing8 •  Drawing9 •  Drawing10 ✕
 * ```
 *
 * ⚠⚠ **The obvious wrong explanation was ruled out first**: `REDRAW` and
 * `ZOOM E` leave the label intact, so it is not a stale repaint — it changes
 * when a document appears. **A document's displayed name changing because a
 * DIFFERENT document was created is wrong whatever the right name is.**
 */
describe("⛔⛔ a template tab keeps its name when another document appears", () => {
  it("⛔ is named after the template it was started from", async () => {
    const off = serveShell();
    await seedTemplate("Architectural (imperial).amdt");
    await runOnShell();
    off();

    expect(
      documentLabel(documents()[0]!.drawing),
      "a drawing started from a template is not named after it",
    ).toBe("Architectural (imperial)");
  });

  it("⛔ and KEEPS that name when an unrelated document is created", async () => {
    const off = serveShell();
    await seedTemplate("Architectural (imperial).amdt");
    await runOnShell();
    const started = documents()[0]!.drawing;

    // ⚠ The unrelated event. Nothing here touches the template's document.
    addDocument({
      drawing: new Drawing("other", "Drawing99"),
      session: new CommandSession(new Drawing("other-s", "S"), {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: () => {},
      }),
    });
    off();

    expect(
      documentLabel(started),
      "the template tab was renamed because a different document appeared",
    ).toBe("Architectural (imperial)");
  });

  /**
   * ⚠ The direction a fix that pinned the name too eagerly would break: a
   * document that HAS a file is named by the file, not by whatever it was
   * started from. `documentLabel` reads the file first for that reason.
   */
  it("⚠ but a FILE still wins once the drawing has one", async () => {
    const off = serveShell();
    await seedTemplate("Architectural (imperial).amdt");
    await runOnShell();
    const started = documents()[0]!.drawing;
    started.filePath = "/home/me/plans/job-1042.amdr";
    off();

    expect(documentLabel(started), "the saved file stopped naming its own drawing").toBe("job-1042");
  });
});
