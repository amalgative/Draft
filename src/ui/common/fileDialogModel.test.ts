import { describe, expect, it } from "vitest";
import {
  breadcrumbs,
  formatModified,
  renameForFormat,
  extensionOf,
  formatSize,
  joinPath,
  resolveSaveName,
  visibleEntries,
  type DirEntry,
} from "./fileDialogModel";

/**
 * The in-app file chooser's rules (spec.md §13).
 *
 * ⚠ **These are the boring judgements, which is exactly why they are tested.**
 * A file dialog loses a drafter's work not by crashing but by writing
 * `plan.amdr.amdr`, by hiding the folder their drawing is in, or by putting the
 * one file they wanted below two hundred they did not.
 */

const entry = (over: Partial<DirEntry> & { name: string }): DirEntry => ({
  path: `/d/${over.name}`,
  isDir: false,
  size: 0,
  modified: 0,
  hidden: over.name.startsWith("."),
  ...over,
});

describe("what the list shows", () => {
  it("keeps DIRECTORIES whatever the filter is", () => {
    // A filter says which files are interesting. Hiding folders because they are
    // not `.amdr` hides the route to every drawing that is not in this one.
    const rows = visibleEntries(
      [entry({ name: "site", isDir: true }), entry({ name: "notes.txt" }), entry({ name: "a.amdr" })],
      ["amdr"],
      false,
    );
    expect(rows.map((r) => r.name)).toEqual(["site", "a.amdr"]);
  });

  it("shows everything when no filter is given", () => {
    const rows = visibleEntries([entry({ name: "a.txt" }), entry({ name: "b.amdr" })], [], false);
    expect(rows).toHaveLength(2);
  });

  it("matches the extension case-insensitively", () => {
    // A drawing from a Windows office arrives as PLAN.AMDR and must not vanish.
    const rows = visibleEntries([entry({ name: "PLAN.AMDR" })], ["amdr"], false);
    expect(rows.map((r) => r.name)).toEqual(["PLAN.AMDR"]);
  });

  it("hides dotfiles until asked", () => {
    const all = [entry({ name: ".hidden.amdr" }), entry({ name: "shown.amdr" })];
    expect(visibleEntries(all, ["amdr"], false).map((r) => r.name)).toEqual(["shown.amdr"]);
    expect(visibleEntries(all, ["amdr"], true)).toHaveLength(2);
  });

  it("puts folders first, then sorts naturally", () => {
    // "plan10" after "plan2", which is what a drafter numbering sheets expects
    // and what a plain string sort gets wrong.
    const rows = visibleEntries(
      [
        entry({ name: "plan10.amdr" }),
        entry({ name: "plan2.amdr" }),
        entry({ name: "zz", isDir: true }),
        entry({ name: "aa", isDir: true }),
      ],
      ["amdr"],
      false,
    );
    expect(rows.map((r) => r.name)).toEqual(["aa", "zz", "plan2.amdr", "plan10.amdr"]);
  });
});

describe("the extension of a name", () => {
  it("is empty for a dotfile, which has none", () => {
    // `.bashrc` is hidden, not a `bashrc` file — and treating it as one would
    // let it match a filter.
    expect(extensionOf(".bashrc")).toBe("");
    expect(extensionOf(".amdr")).toBe("");
  });

  it("is the last one, lower-cased", () => {
    expect(extensionOf("plan.backup.AMDR")).toBe("amdr");
    expect(extensionOf("plan")).toBe("");
  });
});

describe("what Save actually writes", () => {
  it("adds the extension when it is missing", () => {
    expect(resolveSaveName("plan", "amdr")).toBe("plan.amdr");
  });

  it("⚠ does NOT add it twice", () => {
    // `plan.amdr.amdr` is the classic, and a drafter only finds out later.
    expect(resolveSaveName("plan.amdr", "amdr")).toBe("plan.amdr");
    expect(resolveSaveName("plan.AMDR", "amdr")).toBe("plan.AMDR");
  });

  it("respects a DIFFERENT extension rather than correcting it", () => {
    // The writer decides the format; someone typing `notes.txt` has said
    // something deliberate, and renaming it leaves them hunting for a file that
    // does not exist.
    expect(resolveSaveName("notes.txt", "dxf")).toBe("notes.txt");
  });

  it("trims, and leaves an empty name empty", () => {
    expect(resolveSaveName("  plan  ", "amdr")).toBe("plan.amdr");
    expect(resolveSaveName("   ", "amdr")).toBe("");
  });
});

describe("paths", () => {
  it("joins without doubling the separator", () => {
    expect(joinPath("/a/b", "c.amdr")).toBe("/a/b/c.amdr");
    expect(joinPath("/", "c.amdr")).toBe("/c.amdr");
  });

  it("gives the root its own crumb, so the top of the tree is clickable", () => {
    expect(breadcrumbs("/home/me/Dev")).toEqual([
      { label: "/", path: "/" },
      { label: "home", path: "/home" },
      { label: "me", path: "/home/me" },
      { label: "Dev", path: "/home/me/Dev" },
    ]);
    expect(breadcrumbs("/")).toEqual([{ label: "/", path: "/" }]);
  });
});

describe("sizes a drafter reads", () => {
  it("says nothing for a directory", () => {
    expect(formatSize(0, true)).toBe("");
  });

  it("scales, and keeps one decimal only where it means something", () => {
    expect(formatSize(512, false)).toBe("512 B");
    expect(formatSize(2048, false)).toBe("2.0 kB");
    expect(formatSize(109603320, false)).toBe("105 MB");
  });
});

describe("switching the format dropdown", () => {
  it("re-points a name this dialog had extended", () => {
    // The whole point of the dropdown: pick DXF and the name follows.
    expect(renameForFormat("plan.amdr", "amdr", "dxf")).toBe("plan.dxf");
  });

  it("⚠ leaves a name whose suffix is NOT the old format alone", () => {
    // `site.v2` is a name a drafter chose; `v2` is not a format, and rewriting
    // it to `site.dxf` would destroy the revision they were tracking.
    expect(renameForFormat("site.v2", "amdr", "dxf")).toBe("site.v2");
  });

  it("adds one when there is none", () => {
    expect(renameForFormat("plan", "amdr", "dxf")).toBe("plan.dxf");
  });

  it("matches the old extension case-insensitively", () => {
    expect(renameForFormat("PLAN.AMDR", "amdr", "dxf")).toBe("PLAN.dxf");
  });

  it("does nothing for the All-files row, which has no extension", () => {
    expect(renameForFormat("plan.amdr", "amdr", "")).toBe("plan.amdr");
  });
});

describe("the modified column", () => {
  const noon = new Date(2026, 7, 11, 12, 0, 0).getTime();

  it("shows a CLOCK for today and a DATE for anything older", () => {
    // Among this morning's exports the time tells them apart; among last year's
    // the date does. One format answers only one of those.
    expect(formatModified(new Date(2026, 7, 11, 9, 5).getTime(), noon)).toBe("09:05");
    expect(formatModified(new Date(2025, 0, 2).getTime(), noon)).toBe("2025-01-02");
  });

  it("says nothing when the platform would not say", () => {
    expect(formatModified(0, noon)).toBe("");
  });
});
