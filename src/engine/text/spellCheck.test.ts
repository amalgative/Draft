import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { BY_LAYER } from "../scene/entity";
import { History } from "../commands/history";
import {
  applySpellReplacement,
  collectSpellTargets,
  findSpellingIssues,
  suggestSpelling,
} from "./spellCheck";

describe("spellCheck", () => {
  it("detects misspelled CAD words and ignores acronyms, dimensions, and numbers", () => {
    const issues = findSpellingIssues(
      "DETIAL 12'-6\" HVAC M10 Concreet W12x26 TYP Tolerence <>",
    );
    expect(issues.map((i) => i.word)).toEqual(["Concreet", "Tolerence"]);
    const mixed = findSpellingIssues("Detial Concete Typcial");
    expect(mixed.map((i) => i.word)).toEqual(["Detial", "Concete", "Typcial"]);
  });

  it("suggests close dictionary words preserving casing", () => {
    expect(suggestSpelling("Detial")[0]).toBe("Detail");
    expect(suggestSpelling("tolerence")[0]).toBe("tolerance");
    expect(suggestSpelling("CONCREET")[0]).toBe("CONCRETE");
  });

  it("collects text, dim override, table cells, and block attributes and applies undoable replacements", () => {
    const d = new Drawing("d1", "d1");
    const history = new History();
    d.add({
      id: "t1",
      layerId: "0",
      color: BY_LAYER,
      lineweight: BY_LAYER,
      linetype: BY_LAYER,
      type: "text",
      at: { x: 0, y: 0 },
      rotation: 0,
      height: 1,
      content: "Structral Steel Beam",
      styleId: "Standard",
      hAlign: "left",
      vAlign: "baseline",
    });
    d.add({
      id: "tab1",
      layerId: "0",
      color: BY_LAYER,
      lineweight: BY_LAYER,
      linetype: BY_LAYER,
      type: "table",
      at: { x: 10, y: 10 },
      rotation: 0,
      styleId: "Standard",
      colWidths: [10],
      rowHeights: [5],
      cells: [["Mechnical Note"]],
      hasTitle: false,
      hasHeader: false,
    });

    const targets = collectSpellTargets(d);
    expect(targets).toHaveLength(2);

    const tIssue = findSpellingIssues(targets[0]!.text)[0]!;
    expect(tIssue.word).toBe("Structral");
    applySpellReplacement(d, targets[0]!, tIssue.start, tIssue.end, "Structural", history);
    expect((d.get("t1") as { content: string }).content).toBe("Structural Steel Beam");

    const cellIssue = findSpellingIssues(targets[1]!.text)[0]!;
    expect(cellIssue.word).toBe("Mechnical");
    applySpellReplacement(d, targets[1]!, cellIssue.start, cellIssue.end, "Mechanical", history);
    expect((d.get("tab1") as { cells: string[][] }).cells[0]![0]).toBe("Mechanical Note");

    history.undo();
    expect((d.get("tab1") as { cells: string[][] }).cells[0]![0]).toBe("Mechnical Note");
  });
});
