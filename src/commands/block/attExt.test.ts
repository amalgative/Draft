import { beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG } from "../../i18n/catalog";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { makeBlockRefFields, type BlockDefinition } from "../../engine/scene/block";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  makeText,
  type BlockRefEntity,
} from "../../engine/scene/entity";
import { attExtCommand } from "./attributeCommands";
import { needsAttributedReference } from "../availability";
import { availabilityOf } from "../availability";
import { pt } from "../../engine/geometry/vec";
import { PAPER_SIZES } from "../../engine/scene/layout";
import type { TableEntity } from "../../engine/scene/entity";

/**
 * ATTEXT (spec.md §7.4), driven end to end.
 *
 * **The filesystem is the browser-preview one**, which is a real code path
 * rather than a mock — `wblock.test.ts`'s argument, and the same reason: with no
 * Tauri, `writeTextFile` falls back to a download, so stubbing the two globals
 * it reaches for exercises the command, the extractor and the writer together.
 * A mock of `ipc/commands` would have tested the command against my own idea of
 * what writing does.
 */
const L = "0";
const settle = () => new Promise((r) => setTimeout(r, 0));

/** What the "download" produced, by filename. */
const written = new Map<string, string>();

beforeEach(() => {
  written.clear();
  let pending = "";
  vi.stubGlobal("URL", {
    createObjectURL: (b: Blob) => {
      // `Blob.text()` is async and the writer is not, so the contents are read
      // here — which is the only moment they are both available synchronously.
      pending = (b as unknown as { __text: string }).__text;
      return "blob:test";
    },
    revokeObjectURL: () => {},
  });
  vi.stubGlobal(
    "Blob",
    class {
      __text: string;
      constructor(parts: string[]) {
        this.__text = parts.join("");
      }
    },
  );
  vi.stubGlobal("document", {
    createElement: () => ({
      href: "",
      download: "",
      click() {
        written.set(this.download, pending);
      },
    }),
  });
});

function harness() {
  const drawing = new Drawing("Plan", "Plan");
  drawing.setLayers(defaultLayers());
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

const DOOR: BlockDefinition = {
  id: "DOOR",
  name: "DOOR",
  basePoint: pt(0, 0),
  entities: [
    makeLine("l", pt(0, 0), pt(4, 0), L),
    makeText("w", pt(1, 1), "36in", 2.5, L, { tag: "WIDTH" }),
  ],
};

const GRID: BlockDefinition = {
  id: "GRID",
  name: "GRID",
  basePoint: pt(0, 0),
  entities: [makeLine("g", pt(0, 0), pt(10, 0), L)],
};

function place(drawing: Drawing, defId: string, attributes?: Record<string, string>) {
  const ref: BlockRefEntity = {
    id: drawing.nextId(),
    layerId: L,
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields(defId, pt(0, 0), attributes ? { attributes } : {}),
  };
  drawing.add(ref);
  return ref;
}

const csv = () => [...written.values()][0] ?? "";

describe("ATTEXT writes a schedule", () => {
  it("takes every reference in MODEL SPACE on an empty Enter", async () => {
    // The common case for a schedule, and the one place a selection prompt's
    // Enter should not simply cancel.
    const { drawing, session, echoes } = harness();
    drawing.setBlock(DOOR);
    place(drawing, "DOOR", { WIDTH: "42in" });
    place(drawing, "DOOR");

    const running = session.run(attExtCommand);
    await settle();
    session.submitText("");
    await settle();
    // ⚠ The DESTINATION prompt, added with §8.12's table target. Enter takes
    // `<File>`, and this Enter is the assertion that it does: a command that
    // silently started putting its output somewhere else would be the worst kind
    // of surprise for the drafter who already uses it.
    session.submitText("");
    await settle();
    await running;

    expect(csv().trim().split("\n")).toHaveLength(3); // header + two rows
    expect(csv()).toContain("42in");
    expect(csv()).toContain("36in");
    expect(echoes.join("\n")).toContain(CATALOG["att.echo.extractedFile.other"].replace("{count}", "2").split(",")[0]);
    // ⚠ Ends in `.csv` AND carries no `.amdr`. The stem comes from the save
    // picker, which in the browser preview answers a fixed `dev-preview.amdr` —
    // appended to rather than replaced, the file would be
    // `dev-preview.amdr.csv`, which is what STLOUT already learned not to write.
    const name = [...written.keys()][0];
    expect(name).toMatch(/\.csv$/);
    expect(name).not.toContain(".amdr");
  });

  it("⚠⚠ ALL is MODEL SPACE from a sheet, and says so — ruling of 2026-09-23", async () => {
    // `all()` is the tab on screen: run from a sheet, ALL extracted the title
    // block and none of the doors.
    const { drawing, session, echoes } = harness();
    drawing.setBlock(DOOR);
    drawing.setBlock({
      id: "TB",
      name: "TB",
      basePoint: pt(0, 0),
      entities: [makeText("n", pt(0, 0), "A-101", 2.5, L, { tag: "SHEETNO" })],
    });
    place(drawing, "DOOR", { WIDTH: "42in" });
    const sheet = drawing.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    drawing.setActiveSpace(sheet.id);
    place(drawing, "TB", { SHEETNO: "A-999" });

    const running = session.run(attExtCommand);
    await settle();
    session.submitText("");
    await settle();
    session.submitText(""); // destination: File
    await settle();
    await running;

    expect(csv()).toContain("42in");
    expect(csv(), "the sheet's title block was extracted").not.toContain("A-999");
    expect(csv()).not.toContain("SHEETNO");
    expect(echoes).toContain(CATALOG["att.echo.modelSpaceOnly"]);
  });

  it("⚠ is AVAILABLE from an empty sheet over a model with attributed references", () => {
    const { drawing } = harness();
    drawing.setBlock(DOOR);
    place(drawing, "DOOR");
    const sheet = drawing.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    drawing.setActiveSpace(sheet.id);
    expect(needsAttributedReference(availabilityOf(drawing))).toBeNull();
  });

  it("takes a SELECTION when one is given", async () => {
    const { drawing, session } = harness();
    drawing.setBlock(DOOR);
    const one = place(drawing, "DOOR", { WIDTH: "42in" });
    place(drawing, "DOOR", { WIDTH: "99in" });

    const running = session.run(attExtCommand);
    await settle();
    session.pointerPickMany([one.id]);
    await settle();
    session.submitText("");
    await settle();
    session.submitText(""); // destination: File
    await settle();
    await running;

    expect(csv()).toContain("42in");
    // The pair: the other reference is NOT in the file, or "takes a selection"
    // and "takes everything" would be the same run.
    expect(csv()).not.toContain("99in");
  });

  it("counts the references it skipped, and only when it skipped any", async () => {
    const { drawing, session, echoes } = harness();
    drawing.setBlock(DOOR);
    drawing.setBlock(GRID);
    place(drawing, "DOOR");
    place(drawing, "GRID");
    place(drawing, "GRID");

    const running = session.run(attExtCommand);
    await settle();
    session.submitText("");
    await settle();
    session.submitText(""); // destination: File
    await settle();
    await running;

    expect(echoes.join("\n")).toContain(
      CATALOG["att.echo.skipped.other"].replace("{count}", "2").split(" — ")[0],
    );
    expect(csv().trim().split("\n")).toHaveLength(2);
  });
});

describe("ATTEXT refuses before the file dialog", () => {
  it("is unavailable when nothing in the drawing has attributes", async () => {
    const { drawing, session, echoes } = harness();
    drawing.setBlock(GRID);
    place(drawing, "GRID");

    // The predicate and the runtime guard are one sentence (§11.5) — asserted
    // for every predicated command in `availability.test.ts`; this is the one
    // that says WHICH drawing state it is about.
    expect(needsAttributedReference(availabilityOf(drawing))).toMatch(/no block reference/);

    await session.run(attExtCommand);
    await settle();
    expect(echoes.join("\n")).toMatch(/no block reference/);
    // And no file: an empty CSV is a worse answer than no file.
    expect(written.size).toBe(0);
  });

  it("says so when the SELECTION has none, without writing one", async () => {
    // A different sentence from the one above, because the fix is different: the
    // drawing does have attributed references, and this drafter picked others.
    const { drawing, session, echoes } = harness();
    drawing.setBlock(DOOR);
    drawing.setBlock(GRID);
    place(drawing, "DOOR");
    const grid = place(drawing, "GRID");

    const running = session.run(attExtCommand);
    await settle();
    session.pointerPickMany([grid.id]);
    await settle();
    session.submitText("");
    await settle();
    await running;

    expect(echoes.join("\n")).toMatch(/None of those references has attributes/);
    expect(written.size).toBe(0);
  });
});

describe("ATTEXT extracts to a TABLE (§8.12)", () => {
  /** Run it to completion with the Table target, placed at a point. */
  async function toTable(drawing: Drawing, session: ReturnType<typeof harness>["session"]) {
    const running = session.run(attExtCommand);
    await settle();
    session.submitText(""); // every reference
    await settle();
    session.submitText("Table");
    await settle();
    session.submitText("100,50");
    await settle();
    await running;
    return [...drawing.all()].find((e): e is TableEntity => e.type === "table");
  }

  it("places a table of the same rows and columns the CSV would have had", async () => {
    // The extractor already produced exactly what a table needs — which is why
    // §7.4 could name this gap and hand it to §8.12 rather than to §17. Header
    // row plus one row per reference; Block, Handle, then the tags.
    const { drawing, session, echoes } = harness();
    drawing.setBlock(DOOR);
    place(drawing, "DOOR", { WIDTH: "42in" });
    place(drawing, "DOOR");

    const table = (await toTable(drawing, session))!;
    expect(table).toBeDefined();
    // ALL read model space, and the table target says so too (ruled 2026-09-23).
    expect(echoes).toContain(CATALOG["att.echo.modelSpaceOnly"]);
    expect(table.at).toEqual(pt(100, 50));
    expect(table.cells).toHaveLength(3);
    expect(table.cells[0]).toEqual(["Block", "Handle", "WIDTH"]);
    expect(table.cells[1][0]).toBe("DOOR");
    expect(table.cells[1][2]).toBe("42in");
    // The second reference takes the definition's DEFAULT, exactly as it does in
    // the CSV — the value resolution is the extractor's and is not repeated here.
    expect(table.cells[2][2]).toBe("36in");
  });

  it("makes the extractor's first row the HEADER TIER, with no title row", async () => {
    // ⚠ A title row would be an EMPTY row at the top for a drafter to notice and
    // delete. The extractor's first row is already the column names, so the tier
    // is switched on over what is there rather than a row being inserted.
    const { drawing, session } = harness();
    drawing.setBlock(DOOR);
    place(drawing, "DOOR", { WIDTH: "42in" });

    const table = (await toTable(drawing, session))!;
    expect(table.hasTitle).toBe(false);
    expect(table.hasHeader).toBe(true);
    expect(table.cells[0][0]).toBe("Block");
  });

  it("FITS the columns, so no value is wrapped on arrival", async () => {
    // A schedule that arrives with "Handle" wrapped over three lines reads as
    // broken. The fit is the same command `TABLEDIT Fit` runs.
    const { drawing, session } = harness();
    drawing.setBlock(DOOR);
    place(drawing, "DOOR", { WIDTH: "a considerably longer value than the others" });

    const table = (await toTable(drawing, session))!;
    const widthCol = table.colWidths[2];
    expect(widthCol).toBeGreaterThan(table.colWidths[0]);
    // ⚠ And the row did not have to GROW to hold it, which is what "no value is
    // wrapped" means in terms the entity can state: with the columns fitted,
    // §8.12's minimum-height rule asks for nothing above the authored height.
    expect(table.drawnHeights).toBeUndefined();
  });

  it("is a ONE-TIME PASTE: the table does not follow a later edit", async () => {
    // ⚠ §8.12's stated narrowing, asserted rather than left as prose. A table
    // that regenerated when a tag changed is geometry depending on data, which
    // is §17's graph by another name — so the schedule holds what it was given
    // and re-running ATTEXT is how it is brought up to date.
    const { drawing, session } = harness();
    drawing.setBlock(DOOR);
    const ref = place(drawing, "DOOR", { WIDTH: "42in" });

    const table = (await toTable(drawing, session))!;
    expect(table.cells[1][2]).toBe("42in");

    drawing.replace({ ...ref, attributes: { WIDTH: "48in" } });
    expect((drawing.get(table.id) as TableEntity).cells[1][2]).toBe("42in");
  });

  it("writes NO file when the destination is a table", async () => {
    // The two targets are alternatives, not a table AND a download — a stray
    // file in the browser preview's downloads is the kind of thing nobody
    // notices until they wonder what it is.
    const { drawing, session } = harness();
    drawing.setBlock(DOOR);
    place(drawing, "DOOR", { WIDTH: "42in" });
    await toTable(drawing, session);
    expect(written.size).toBe(0);
  });
});
