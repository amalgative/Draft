import { describe, expect, it } from "vitest";
import { fieldCommand } from "./fieldCommand";
import { Drawing } from "../../engine/scene/drawing";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { UNRESOLVED } from "../../engine/scene/textFields";
import type { CommandContext, StringResult } from "../types";
import type { Entity, TextEntity } from "../../engine/scene/entity";

/**
 * **FIELD — the half of §8.2 that had no command.**
 *
 * ⚠⚠ Everything else shipped first: the model, the evaluator, the OPEN and
 * template triggers, `UPDATEFIELD`, the DXF loss. **Until this command existed
 * the only way a field could get into a Draft drawing was to import somebody
 * else's DXF** — maintainable but not authorable.
 */

function harness(answer: StringResult, opts: { path?: string | null } = {}) {
  const drawing = new Drawing("d", "D");
  drawing.filePath = opts.path === undefined ? "/home/me/stair core.amdr" : opts.path;
  const echoes: string[] = [];
  const committed: { entities: readonly Entity[]; label?: string }[] = [];
  let nextId = 0;
  const ctx = {
    drawing,
    echo: (text: string) => echoes.push(text),
    nextId: () => `e${++nextId}`,
    getString: async () => answer,
    getPoint: async () => ({ kind: "point", point: { x: 10, y: 20 } }),
    commit: (entities: readonly Entity[], label?: string) => {
      committed.push({ entities, label });
      for (const e of entities) drawing.add(e);
    },
  } as unknown as CommandContext;
  return { drawing, ctx, echoes, committed };
}

const placed = (h: ReturnType<typeof harness>): TextEntity =>
  h.committed[0]!.entities[0] as unknown as TextEntity;

const typed = (value: string): StringResult => ({ kind: "string", value });

describe("FIELD places a field a drafter can author", () => {
  it("places a DATE field showing today's date", async () => {
    const h = harness(typed("Date"));
    await fieldCommand.run(h.ctx);
    expect(placed(h).content).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(placed(h).fields?.[0]?.kind).toBe("date");
  });

  it("places a FILENAME field showing the file it is in", async () => {
    const h = harness(typed("Filename"));
    await fieldCommand.run(h.ctx);
    expect(placed(h).content).toBe("stair core.amdr");
  });

  /**
   * ⚠⚠ **The field must span the WHOLE content, and `value.length` is why this
   * is asserted rather than assumed.** A run is a RANGE into `content`, never a
   * copy — `####` is four characters and a date is ten, so a fixed span would
   * leave the field describing text that is not there the moment it refreshed.
   */
  it("gives the field a span matching the text it actually placed", async () => {
    for (const word of ["Date", "Filename"]) {
      const h = harness(typed(word));
      await fieldCommand.run(h.ctx);
      const e = placed(h);
      expect(e.fields?.[0]?.from).toBe(0);
      expect(e.fields?.[0]?.to).toBe(e.content.length);
    }
  });

  /**
   * ⚠⚠ **AN UNRESOLVABLE FIELD IS PLACED, NOT REFUSED.** An unsaved drawing
   * genuinely has no filename and model space genuinely has no sheet —
   * **and the drafter usually wants the field BEFORE the sheet exists.**
   * Refusing would make a legitimate placement impossible.
   */
  it("places a filename field on an UNSAVED drawing, showing ####", async () => {
    const h = harness(typed("Filename"), { path: null });
    await fieldCommand.run(h.ctx);
    expect(h.committed.length).toBe(1);
    expect(placed(h).content).toBe(UNRESOLVED);
  });

  it("places a sheet field in MODEL space, showing ####", async () => {
    const h = harness(typed("SheetName"));
    h.drawing.addLayout("Plans", PAPER_SIZES["ARCH-D"].size);
    await fieldCommand.run(h.ctx);
    expect(placed(h).content).toBe(UNRESOLVED);
  });

  /** ⚠ Placed against the ACTIVE sheet, not the first one. */
  it("resolves a sheet field against the sheet it is placed on", async () => {
    const h = harness(typed("SheetName"));
    h.drawing.addLayout("A", PAPER_SIZES["ARCH-D"].size);
    const b = h.drawing.addLayout("B", PAPER_SIZES["ARCH-D"].size);
    h.drawing.setActiveSpace(b.id);
    await fieldCommand.run(h.ctx);
    expect(placed(h).content).toBe("B");
  });
});

describe("FIELD reports the RESULT, not the action", () => {
  /**
   * ⚠⚠ The drafter already knows which field they asked for; what they cannot
   * know is what it resolved to. **This is also how the unresolvable case
   * announces itself** — a confident "sheet name field placed" over a row of
   * hashes would say nothing at all.
   */
  it("echoes the value it placed", async () => {
    const h = harness(typed("Filename"));
    await fieldCommand.run(h.ctx);
    expect(h.echoes[0]).toContain("stair core.amdr");
  });

  it("echoes #### when there was nothing to resolve against", async () => {
    const h = harness(typed("Filename"), { path: null });
    await fieldCommand.run(h.ctx);
    expect(h.echoes[0]).toContain(UNRESOLVED);
  });
});

describe("FIELD accepts what it says it accepts", () => {
  it("takes the keyword form as well as the typed form", async () => {
    const h = harness({ kind: "keyword", keyword: "Date" });
    await fieldCommand.run(h.ctx);
    expect(placed(h).fields?.[0]?.kind).toBe("date");
  });

  /** ⚠ The parser is case-insensitive, so the reference must be too. */
  it("takes a lowercase name", async () => {
    const h = harness(typed("sheetnumber"));
    await fieldCommand.run(h.ctx);
    expect(placed(h).fields?.[0]?.kind).toBe("sheetNumber");
  });

  it("commits NOTHING when cancelled", async () => {
    const h = harness({ kind: "cancelled" });
    await fieldCommand.run(h.ctx);
    expect(h.committed.length).toBe(0);
    expect(h.echoes.length).toBe(0);
  });

  /**
   * ⚠⚠ **Every kind must be reachable, and this is the §8.1 door defect in test
   * form.** Five length formats shipped with one listed and unselectable because
   * a `Record<string, T>` typed only the half that cannot be wrong. Here the
   * table is keyed by TYPE, so a fifth kind is a compile error — and this asserts
   * the keyword actually reaches the entity for every one of the four.
   */
  it("can place EVERY kind the union declares", async () => {
    for (const [word, kind] of [
      ["Date", "date"],
      ["Filename", "filename"],
      ["SheetName", "sheetName"],
      ["SheetNumber", "sheetNumber"],
    ] as const) {
      const h = harness(typed(word));
      await fieldCommand.run(h.ctx);
      expect(placed(h).fields?.[0]?.kind, `${word} did not reach the entity`).toBe(kind);
    }
  });
});
