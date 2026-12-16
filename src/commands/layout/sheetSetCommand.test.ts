import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeBlockRefFields } from "../../engine/scene/block";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  type BlockRefEntity,
  type TableEntity,
} from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { evaluateTableCell } from "../../engine/scene/tableFormulas";
import { sheetSetCommand } from "./sheetSetCommand";

function harness() {
  const drawing = new Drawing("d1", "SheetsCmd");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("SHEETSET command", () => {
  it("adds sheets, renumbers sequentially, syncs title blocks, and inserts Sheet Index table", async () => {
    const { drawing, session } = harness();
    drawing.setBlock({
      id: "tb",
      name: "Title",
      basePoint: pt(0, 0),
      entities: [makeLine("b1", pt(0, 0), pt(5, 0), "0")],
    });

    const running = session.run(sheetSetCommand);
    await settle();
    session.submitText("Add");
    await settle();
    session.submitText("Ground Floor");
    await settle();
    session.submitText("Add");
    await settle();
    session.submitText("Upper Floor");
    await settle();

    // Place a title block on the first added sheet before renumbering/syncing
    const firstSheet = drawing.layouts()[0];
    const tb: BlockRefEntity = {
      id: "tb-sheet1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("tb", pt(0, 0), {
        attributes: { SHEET_NO: "?", SHEET_NAME: "?", REVISION: "A" },
      }),
    };
    firstSheet.space.put(tb);

    session.submitText("Renumber");
    await settle();
    session.submitText("S-");
    await settle();
    session.submitText("101");
    await settle();

    session.submitText("Sync");
    await settle();
    session.submitText("Civic Hall");
    await settle();
    session.submitText("R3");
    await settle();

    session.submitText("Index");
    await settle();
    session.submitText("0,0");
    await settle();
    session.cancel();
    await running;

    const layouts = drawing.layouts();
    expect(layouts).toHaveLength(2);
    expect(layouts.map((l) => l.name)).toEqual(["S-101", "S-102"]);
    expect((layouts[0].space.get("tb-sheet1") as BlockRefEntity).attributes).toEqual({
      SHEET_NO: "1",
      SHEET_NAME: "S-101",
      REVISION: "R3",
    });

    const tables = [...drawing.all()].filter((e): e is TableEntity => e.type === "table");
    expect(tables).toHaveLength(1);
    expect(tables[0].cells[2][1]).toBe("S-101");
    expect(evaluateTableCell(tables[0], tables[0].cells.length - 1, 0)).toBe("2");
  });
});
