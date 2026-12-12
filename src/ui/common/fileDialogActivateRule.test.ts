import { describe, expect, test } from "vitest";
import { activateAction } from "./fileDialogAccept";
import type { DirEntry } from "./fileDialogModel";

/**
 * ⚠⚠ **The double-click rule, which was a LIVE DEFECT in Draft until
 * 2026-08-20** — folder mode answered with a FILE, and the value was persisted.
 * `fileDialogAccept.ts` carries the full account; this pins it.
 *
 * ⚠⚠ **The rule moved into `fileDialogAccept.ts` on 2026-08-20**, which is where
 * it always belonged — that file is on `chooserDrift.test.ts`'s SHARED list and
 * is byte-identical across Draft, the Editor and Manage, so the rule is now
 * pinned from ALL THREE SIDES rather than only here. It sat in a Draft-only file
 * for a few hours because both siblings had live sessions.
 *
 * ⚠ **These tests are the only thing that can EXERCISE this rule.** `pickFolder`
 * returns `null` when `hasTauri()` is false, so the folder chooser cannot be
 * opened in the browser preview at all, and `FileChooser` has no DOM in either
 * suite. Before this file the rule lived inline in the component, where nothing
 * in any of the three repos watched it — which is exactly how it lost the fix
 * the Editor had made.
 */

const file = (path: string): DirEntry =>
  ({ path, name: path.split("/").pop() ?? path, isDir: false, size: 10, modified: 0 }) as DirEntry;

const folder = (path: string): DirEntry =>
  ({ path, name: path.split("/").pop() ?? path, isDir: true, size: 0, modified: 0 }) as DirEntry;

describe("⚠⚠ folder mode may never answer with a file", () => {
  test("double-clicking a file does NOTHING", () => {
    // The defect: this used to fall through to `chooseFile`, which in a
    // non-save mode is `finish([path])` — so WORKFOLDER was set to the file,
    // unvalidated, and persisted.
    expect(activateAction({ mode: "folder", entry: file("/home/me/plan.amdr") })).toEqual({
      kind: "none",
    });
  });

  test("⚠ and it is the FILE that is refused, not the gesture", () => {
    // The same double-click on a DIRECTORY must still navigate, or folder mode
    // would have no way to reach any folder but the one it opened at.
    expect(activateAction({ mode: "folder", entry: folder("/home/me/Dev") })).toEqual({
      kind: "enter",
      path: "/home/me/Dev",
    });
  });
});

describe("the other two modes are unchanged", () => {
  test("open mode answers with the file", () => {
    expect(activateAction({ mode: "open", entry: file("/home/me/plan.amdr") })).toEqual({
      kind: "files",
      paths: ["/home/me/plan.amdr"],
    });
  });

  test("save mode takes the LEAF into the name field and does not answer", () => {
    // ⚠ `name`, not `path`: double-clicking an existing file in Save As means
    // "call it that", and the overwrite confirmation is a separate question.
    expect(activateAction({ mode: "save", entry: file("/home/me/plan.amdr") })).toEqual({
      kind: "name",
      name: "plan.amdr",
    });
  });

  test.each(["open", "save"] as const)("a directory is entered in %s mode too", (mode) => {
    expect(activateAction({ mode, entry: folder("/home/me/Dev") })).toEqual({
      kind: "enter",
      path: "/home/me/Dev",
    });
  });
});

describe("⚠ the directory test outranks the mode, in every mode", () => {
  // Guards the ORDER inside `activateAction`. If the folder-mode refusal were
  // written first it would swallow directories as well, and folder mode would
  // become a dialog you cannot navigate.
  test.each(["open", "save", "folder"] as const)("%s", (mode) => {
    expect(activateAction({ mode, entry: folder("/tmp/x") })).toEqual({
      kind: "enter",
      path: "/tmp/x",
    });
  });
});
