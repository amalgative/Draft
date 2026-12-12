import { describe, expect, it } from "vitest";
import {
  canSaveEverything,
  cannotBeSaved,
  hasUnsavedWork,
  needSaving,
  pathsToReopen,
  type ReopenableDoc,
} from "./reopen";

const doc = (p: Partial<ReopenableDoc>): ReopenableDoc => ({
  path: null,
  modified: false,
  label: "Drawing1",
  ...p,
});

describe("what comes back after the restart", () => {
  it("reopens every drawing that has a file, in order", () => {
    const docs = [
      doc({ path: "/a/site.amdr", label: "site" }),
      doc({ path: "/a/plan.amdr", label: "plan" }),
    ];
    expect(pathsToReopen(docs)).toEqual(["/a/site.amdr", "/a/plan.amdr"]);
  });

  it("⚠ never lists the same file twice", () => {
    // The same drawing open in two tabs is possible, and reopening it twice
    // would turn one restart into a session that quietly gained a tab.
    const docs = [doc({ path: "/a/site.amdr" }), doc({ path: "/a/site.amdr" })];
    expect(pathsToReopen(docs)).toEqual(["/a/site.amdr"]);
  });

  it("skips a drawing that has never been saved — there is no file", () => {
    const docs = [doc({ path: null, label: "Drawing1" }), doc({ path: "/a/site.amdr" })];
    expect(pathsToReopen(docs)).toEqual(["/a/site.amdr"]);
  });
});

describe("⚠⚠ the line between what can be saved and what cannot", () => {
  it("saves a modified drawing that has a path, without asking anything", () => {
    const docs = [doc({ path: "/a/site.amdr", modified: true, label: "site" })];
    expect(needSaving(docs).map((d) => d.label)).toEqual(["site"]);
    expect(cannotBeSaved(docs)).toEqual([]);
    expect(canSaveEverything(docs)).toBe(true);
  });

  it("⚠ refuses to promise 'save all' while an unnamed drawing is dirty", () => {
    // `file.save` on a drawing with no path degrades to Save As and opens a file
    // chooser. A "Save all and restart" that fired a dialog at somebody who has
    // just asked to restart would be worse than not offering the button — and
    // one that silently skipped them would lose the work.
    const docs = [
      doc({ path: "/a/site.amdr", modified: true, label: "site" }),
      doc({ path: null, modified: true, label: "Drawing1" }),
    ];
    expect(canSaveEverything(docs)).toBe(false);
    expect(cannotBeSaved(docs).map((d) => d.label)).toEqual(["Drawing1"]);
    // ⚠ And the savable one is still reported, so the prompt can say "these
    // four will be saved, this one needs a name" rather than refusing wholesale.
    expect(needSaving(docs).map((d) => d.label)).toEqual(["site"]);
  });

  it("an UNMODIFIED unnamed drawing blocks nothing", () => {
    // A blank `Drawing1` nobody has touched is the state every launch starts in.
    // Treating it as unsaved work would put a prompt in front of every single
    // update, which is how a warning stops being read.
    const docs = [doc({ path: null, modified: false })];
    expect(hasUnsavedWork(docs)).toBe(false);
    expect(canSaveEverything(docs)).toBe(true);
    expect(cannotBeSaved(docs)).toEqual([]);
  });

  it("nothing open at all is not a problem", () => {
    expect(hasUnsavedWork([])).toBe(false);
    expect(canSaveEverything([])).toBe(true);
    expect(pathsToReopen([])).toEqual([]);
  });
});
