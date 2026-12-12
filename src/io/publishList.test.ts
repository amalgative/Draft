import { describe, expect, it } from "vitest";
import {
  addEntries,
  emptyPublishList,
  moveEntry,
  perSheetFileNames,
  PublishListError,
  readPublishList,
  relativeToList,
  removeEntry,
  resolveFromList,
  setEntryEnabled,
  writePublishList,
  type PublishList,
} from "./publishList";

/**
 * PUBLISH's list file, `.amdpub` (added 2026-10-06): a named list of sheets
 * from several drawings, saved as its own file and reopened.
 *
 * ⚠ The round trip is checked against a list written BY HAND as well as against
 * itself: a field the writer dropped would vanish from both sides of a
 * self-comparison and the test would still pass.
 */
const LIST = "/home/drafter/Jobs/Smith/Issue/permit.amdpub";

const sample: PublishList = {
  name: "Permit set",
  entries: [
    { drawing: "/home/drafter/Jobs/Smith/A/plans.amdr", sheetId: "layout:a1", sheet: "A-101", enabled: true },
    { drawing: "/home/drafter/Jobs/Smith/S/framing.amdr", sheetId: "layout:s1", sheet: "S-201", enabled: false },
    { drawing: "/mnt/share/Library/details.amdr", sheetId: "layout:d", sheet: "D-1", enabled: true },
  ],
  settings: {
    kind: "preset",
    name: "Check plot",
    settings: { paperIs: "plot", paperName: "ARCH-A", scaleMode: { kind: "fit" }, areaId: "sheet", monochrome: true, ink: "gray" },
  },
  output: { kind: "pdf", pdf: "combined", path: "/home/drafter/Jobs/Smith/Issue/out/Permit set.pdf" },
};

describe("the list file round trip", () => {
  it("reads back exactly what it wrote", () => {
    const text = writePublishList(sample, LIST);
    expect(readPublishList(text, LIST)).toEqual(sample);
  });

  it("writes drawing and output paths RELATIVE to the list where one exists", () => {
    const raw = JSON.parse(writePublishList(sample, LIST));
    expect(raw.format).toBe("amalgative-draft-publish-list");
    expect(raw.version).toBe(1);
    expect(raw.entries.map((e: { drawing: string }) => e.drawing)).toEqual([
      "../A/plans.amdr",
      "../S/framing.amdr",
      // Nothing in common past `/`: absolute, since climbing to the root
      // and back would break the moment the project moved.
      "/mnt/share/Library/details.amdr",
    ]);
    expect(raw.output.path).toBe("out/Permit set.pdf");
    expect(raw.entries[1].enabled).toBe(false);
    expect(raw.settings.settings.monochrome).toBe(true);
  });

  it("a list MOVED with its project still finds every drawing", () => {
    const text = writePublishList(sample, LIST);
    const moved = readPublishList(text, "/media/usb/Smith/Issue/permit.amdpub");
    expect(moved.entries[0]!.drawing).toBe("/media/usb/Smith/A/plans.amdr");
    expect(moved.output).toEqual({ kind: "pdf", pdf: "combined", path: "/media/usb/Smith/Issue/out/Permit set.pdf" });
  });

  it("reads a list written by hand, by another tool or an older build", () => {
    const text = JSON.stringify({
      format: "amalgative-draft-publish-list",
      version: 1,
      name: "Hand",
      entries: [{ drawing: "plans.amdr", sheetId: "x", sheet: "A-1" }],
      settings: { kind: "each" },
      output: { kind: "printer", printer: "Office", copies: 2, tray: "Tray2" },
    });
    const list = readPublishList(text, LIST);
    expect(list.entries).toEqual([
      // ⚠ `enabled` absent reads as ON: a sheet in a list is there to be issued.
      { drawing: "/home/drafter/Jobs/Smith/Issue/plans.amdr", sheetId: "x", sheet: "A-1", enabled: true },
    ]);
    expect(list.output).toEqual({ kind: "printer", printer: "Office", copies: 2, tray: "Tray2" });
    expect(list.settings).toEqual({ kind: "each" });
  });

  it("Windows paths: same drive goes relative, another drive stays absolute", () => {
    const winList = "C:\\Jobs\\Smith\\permit.amdpub";
    expect(relativeToList(winList, "C:\\Jobs\\Smith\\A\\plans.amdr")).toBe("A/plans.amdr");
    expect(relativeToList(winList, "D:\\Library\\d.amdr")).toBe("D:/Library/d.amdr");
    expect(resolveFromList(winList, "A/plans.amdr")).toBe("C:/Jobs/Smith/A/plans.amdr");
  });

  it("a damaged output block falls back rather than losing the sheets", () => {
    const raw = JSON.parse(writePublishList(sample, LIST));
    raw.output = { kind: "fax" };
    const list = readPublishList(JSON.stringify(raw), LIST);
    expect(list.entries).toHaveLength(3);
    expect(list.output).toEqual({ kind: "pdf", pdf: "combined" });
  });

  it("refuses a file that is not a list, and a NEWER list, by name", () => {
    expect(() => readPublishList("{", LIST)).toThrow(PublishListError);
    expect(() => readPublishList(JSON.stringify({ name: "x" }), LIST)).toThrow(/is not a publish list/);
    const newer = JSON.parse(writePublishList(sample, LIST));
    newer.version = 2;
    expect(() => readPublishList(JSON.stringify(newer), LIST)).toThrow(/newer version/);
  });
});

describe("editing a list", () => {
  const base = emptyPublishList("L");
  const two = addEntries(base, "/a.amdr", [
    { id: "1", name: "One" },
    { id: "2", name: "Two" },
  ]);

  it("adds in order, ON, and does not add a sheet twice", () => {
    expect(two.entries.map((e) => [e.sheet, e.enabled])).toEqual([
      ["One", true],
      ["Two", true],
    ]);
    expect(addEntries(two, "/a.amdr", [{ id: "1", name: "One" }])).toBe(two);
    // The same sheet id in ANOTHER drawing is another sheet.
    expect(addEntries(two, "/b.amdr", [{ id: "1", name: "One" }]).entries).toHaveLength(3);
  });

  it("reorders, toggles and removes", () => {
    expect(moveEntry(two, 1, -1).entries.map((e) => e.sheet)).toEqual(["Two", "One"]);
    expect(moveEntry(two, 0, -1)).toBe(two);
    expect(moveEntry(two, 1, 1)).toBe(two);
    expect(setEntryEnabled(two, 1, false).entries.map((e) => e.enabled)).toEqual([true, false]);
    expect(removeEntry(two, 0).entries.map((e) => e.sheet)).toEqual(["Two"]);
  });
});

describe("per-sheet PDF names", () => {
  it("are the SHEET's name", () => {
    expect(
      perSheetFileNames([
        { drawingName: "plans", sheetName: "A-101" },
        { drawingName: "framing", sheetName: "S-201" },
      ]),
    ).toEqual(["A-101.pdf", "S-201.pdf"]);
  });

  it("take the drawing's name only when two sheets share one, and never collide", () => {
    expect(
      perSheetFileNames([
        { drawingName: "plans", sheetName: "Cover" },
        { drawingName: "framing", sheetName: "cover" },
        { drawingName: "plans", sheetName: "Cover" },
        { drawingName: "x", sheetName: "a/b:c" },
      ]),
    ).toEqual(["plans-Cover.pdf", "framing-cover.pdf", "plans-Cover (2).pdf", "a_b_c.pdf"]);
  });
});
