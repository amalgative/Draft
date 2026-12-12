import { describe, expect, test } from "vitest";
import { AddTextStyleCommand, UpdateTextStyleCommand } from "./textStyleCommands";
import { History } from "./history";
import { Drawing } from "../scene/drawing";
import type { TextStyle } from "../scene/textStyle";

const mk = () => new Drawing("d1", "Drawing1");

const style = (over: Partial<TextStyle> = {}): TextStyle => ({
  id: "NOTE",
  name: "NOTE",
  font: "Georgia, serif",
  height: 0,
  widthFactor: 1,
  obliqueAngle: 0,
  bold: false,
  italic: false,
  underline: false,
  ...over,
});

describe("text style history", () => {
  test("adding a style is undoable", () => {
    const d = mk();
    const h = new History();
    h.execute(new AddTextStyleCommand(d, style()));
    expect(d.textStyles().map((s) => s.id)).toContain("NOTE");
    h.undo();
    expect(d.textStyles().map((s) => s.id)).not.toContain("NOTE");
    h.redo();
    expect(d.textStyle("NOTE").font).toBe("Georgia, serif");
  });

  test("undoing an edit restores ONLY the fields it changed", () => {
    // Snapshotting the whole style would make undo clobber a later, unrelated
    // change to a different field — the same trap UpdateLayerCommand avoids.
    const d = mk();
    const h = new History();
    h.execute(new UpdateTextStyleCommand(d, "Standard", { font: "Courier, monospace" }));
    h.execute(new UpdateTextStyleCommand(d, "Standard", { widthFactor: 0.8 }));

    h.undo(); // undo the width change only
    expect(d.textStyle("Standard").widthFactor).toBe(1);
    expect(d.textStyle("Standard").font).toBe("Courier, monospace");
  });

  test("Standard cannot be deleted, because it is the fallback", () => {
    // Every entity naming a missing style resolves through Standard, so removing
    // it would leave text with nothing to render with.
    const d = mk();
    d.deleteTextStyle("Standard");
    expect(d.textStyle("Standard").name).toBe("Standard");
  });
});
