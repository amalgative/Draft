import { describe, expect, it } from "vitest";
import { openDrawingAt, type OpenTarget } from "./fileCommands";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import { serialize } from "../../io/amdr";
import { amdrWrite } from "../../ipc/commands";
import { resetWritten } from "../../ipc/browserFiles";
import type { TextEntity } from "../../engine/scene/entity";
import type { TextField, TextFieldKind } from "../../engine/scene/textRuns";

/**
 * **THE CALL SITE, not the method** — `drawingFieldRefresh.test.ts` proves
 * `refreshAllFields` obeys the trigger rule, and every one of its cases would
 * still pass if OPEN never called it.
 *
 * ⚠⚠ This file exists because *the rule is a claim about WHEN*, and a rule
 * about when cannot be gated anywhere except at the moment it is supposed to
 * fire. **A drawing whose filename field is stale is one that was saved under
 * another name** — the commonest way to get one is Save As, and the drafter's
 * next act is to open it.
 */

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

const STALE = "OLD NAME.amdr";
const PATH = "site plan rev C.amdr";

const fielded = (id: string, kind: TextFieldKind): TextEntity =>
  ({
    id,
    type: "text",
    layerId: "0",
    at: { x: 0, y: 0 },
    content: STALE,
    height: 10,
    rotation: 0,
    styleId: "s1",
    hAlign: "left",
    vAlign: "baseline",
    fields: [{ kind, from: 0, to: STALE.length }] satisfies TextField[],
  }) as unknown as TextEntity;

/** A drawing on "disk" carrying a stale filename field and a stale date field. */
async function seed(): Promise<void> {
  const saved = new Drawing("saved", "SAVED");
  saved.add(fielded("name", "filename"));
  saved.add(fielded("when", "date"));
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
  resetWritten();
  // ⚠ A real `.amdr` since W2 (it was JSON in the localStorage slot).
  await amdrWrite(PATH, JSON.stringify(serialize(saved)));
}

function target(): OpenTarget {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return {
    drawing,
    versions: session.versions,
    history: historyFor(drawing),
    echo: () => {},
  };
}

const textOf = (d: Drawing, id: string): string => (d.get(id) as unknown as TextEntity).content;

describe("OPEN re-evaluates fields", () => {
  it("a stale filename field shows the file it was actually opened from", async () => {
    await seed();
    const ctx = target();
    expect(await openDrawingAt(ctx, PATH)).toBe(true);
    expect(textOf(ctx.drawing, "name")).toBe(PATH);
  });

  /**
   * ⚠⚠ **The refresh must happen AFTER `filePath` is set.** Reversed, the field
   * re-evaluates against whatever was open before and renders that name — which
   * on a title block is not a blank a drafter would notice, but a confident and
   * wrong filename. This case fails on that ordering and on nothing else, since
   * the drawing it opens INTO starts with no path at all.
   */
  it("does not render the previous drawing's name, or an unresolved blank", async () => {
    await seed();
    const ctx = target();
    ctx.drawing.filePath = "/some/other/previous.amdr";
    await openDrawingAt(ctx, PATH);
    expect(textOf(ctx.drawing, "name")).toBe(PATH);
  });

  /** The trigger rule's exemption, gated where it actually fires. */
  it("leaves the DATE field alone, even though it is stale", async () => {
    await seed();
    const ctx = target();
    await openDrawingAt(ctx, PATH);
    expect(textOf(ctx.drawing, "when")).toBe(STALE);
  });

  /**
   * ⚠⚠ **A drawing that was merely OPENED is not EDITED.** The refresh runs
   * before `markSaved()` for this reason: leaving the document dirty would
   * prompt the drafter to save a change they did not make, and — worse — teach
   * them that the prompt means nothing.
   */
  it("leaves the opened drawing clean, despite having rewritten a field", async () => {
    await seed();
    const ctx = target();
    await openDrawingAt(ctx, PATH);
    expect(ctx.drawing.modified).toBe(false);
  });
});
