import { describe, expect, it } from "vitest";
import { graphOfSummary, type VersionSummaryDto } from "./fromSummary";
import { hasVersionHistory } from "./versionGraph";

/**
 * The chooser's half of the shared layout.
 *
 * ⚠ Every case here is a file the chooser will actually meet — including ones
 * written before the graph existed, which it must show what it can of rather
 * than nothing.
 */

const dto = (over: Partial<VersionSummaryDto> = {}): VersionSummaryDto => ({
  branch: "main",
  branches: ["main"],
  marks: [],
  branchRecords: [],
  allMarks: [],
  ...over,
});

describe("what the chooser can draw without opening a drawing", () => {
  it("says nothing at all for a file that is not a drawing", () => {
    expect(graphOfSummary(null)).toBeNull();
  });

  it("lays out branches at their fork points", () => {
    const g = graphOfSummary(
      dto({
        branch: "wip",
        branchRecords: [{ name: "wip", from: "main", forkAt: 2 }],
        allMarks: [
          ["first cut", 1, 100, "main"],
          ["revised", 3, 500, "wip"],
        ],
      }),
    )!;
    expect(g.lanes.map((l) => l.branch)).toEqual(["main", "wip"]);
    expect(g.lanes.find((l) => l.branch === "wip")!.forkAt).toBe(2);
    expect(hasVersionHistory(g)).toBe(true);
  });

  it("⚠ shows a mark on a branch the drawing is NOT standing on", () => {
    // The case `marks` cannot answer — it is the current branch only, so a
    // tree built from it would silently omit every other branch's work.
    const g = graphOfSummary(
      dto({
        branch: "wip",
        branchRecords: [{ name: "wip", from: "main", forkAt: 2 }],
        allMarks: [["first cut", 1, 100, "main"]],
      }),
    )!;
    expect(g.nodes.some((n) => n.label === "first cut" && n.branch === "main")).toBe(true);
  });

  it("⚠ falls back to the current branch's marks for a file with no allMarks", () => {
    // A drawing saved before the graph existed. Showing the branch it is
    // standing on beats showing nothing.
    const g = graphOfSummary(dto({ marks: [["issued", 4, 900]] }))!;
    expect(g.nodes.some((n) => n.label === "issued")).toBe(true);
  });

  it("⚠ survives a summary missing the new fields entirely", () => {
    // Not a hypothetical: the fields are optional on the wire and an older
    // build's response has neither.
    const partial = { branch: "main", branches: ["main"], marks: [] } as unknown as VersionSummaryDto;
    expect(() => graphOfSummary(partial)).not.toThrow();
    expect(hasVersionHistory(graphOfSummary(partial)!)).toBe(false);
  });

  it("⚠ claims no branch LENGTHS, because it cannot know them", () => {
    // Read without opening the drawing, so where a chain ENDS is unknown. The
    // deepest mark stands in — a branch drawn as ending at its last version.
    const g = graphOfSummary(dto({ allMarks: [["a", 7, 1, "main"]] }))!;
    expect(g.depth).toBe(7);
  });
});
