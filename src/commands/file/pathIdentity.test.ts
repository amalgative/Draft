import { describe, expect, it } from "vitest";
import { idHoldingPath, normalisePath, sameFile, samePath } from "./pathIdentity";

/**
 * ⚠⚠ **These exist because the enforcement cannot be tested.** `openDrawingAt`
 * is unreachable from `vitest` — `amdrRead` returns null without Tauri — which
 * is `ownsPath`'s stated reason for being a pure predicate too. The two-tab
 * data loss was invisible to 10,223 passing tests; this is the half of the fix
 * the suite can actually watch.
 */
describe("normalisePath", () => {
  it("collapses doubled slashes", () => {
    expect(normalisePath("/a//b///c")).toBe("/a/b/c");
  });

  it("drops `.` segments", () => {
    expect(normalisePath("/a/./b/./c")).toBe("/a/b/c");
    expect(normalisePath("./x.amdr")).toBe("x.amdr");
  });

  it("resolves `..` against the segment before it", () => {
    expect(normalisePath("/a/b/../c")).toBe("/a/c");
    expect(normalisePath("/a/b/c/../..")).toBe("/a");
  });

  it("clamps `..` at the root rather than climbing out", () => {
    expect(normalisePath("/..")).toBe("/");
    expect(normalisePath("/../../a")).toBe("/a");
  });

  it("keeps a leading `..` on a relative path, which is load-bearing", () => {
    expect(normalisePath("../a")).toBe("../a");
    expect(normalisePath("a/../../b")).toBe("../b");
  });

  it("strips a trailing slash but never empties the root", () => {
    expect(normalisePath("/a/b/")).toBe("/a/b");
    expect(normalisePath("/")).toBe("/");
  });

  /**
   * ⛔ The one this exists to stop. `toLowerCase()` would make matching easier
   * and would make two files into one tab: Linux is case-sensitive, so
   * `Plan.amdr` and `plan.amdr` are two drawings.
   */
  it("preserves case exactly", () => {
    expect(normalisePath("/Home/Me/Plan.amdr")).toBe("/Home/Me/Plan.amdr");
    expect(normalisePath("/a/Plan.amdr")).not.toBe(normalisePath("/a/plan.amdr"));
  });

  it("leaves an already-normal path alone", () => {
    expect(normalisePath("/home/me/plan.amdr")).toBe("/home/me/plan.amdr");
  });
});

describe("samePath", () => {
  it("matches a path against itself", () => {
    expect(samePath("/a/plan.amdr", "/a/plan.amdr")).toBe(true);
  });

  it("matches paths that differ only in spelling", () => {
    expect(samePath("/a/b/../plan.amdr", "/a/plan.amdr")).toBe(true);
    expect(samePath("/a//plan.amdr", "/a/./plan.amdr")).toBe(true);
  });

  it("separates two files that differ only in case", () => {
    expect(samePath("/a/Plan.amdr", "/a/plan.amdr")).toBe(false);
  });

  it("separates different files", () => {
    expect(samePath("/a/plan.amdr", "/a/other.amdr")).toBe(false);
  });

  /** ⚠ Two unsaved drawings both have no path and are not the same file. */
  it("never matches a null against anything, including another null", () => {
    expect(samePath(null, null)).toBe(false);
    expect(samePath(null, "/a/plan.amdr")).toBe(false);
    expect(samePath("/a/plan.amdr", null)).toBe(false);
    expect(samePath(undefined, undefined)).toBe(false);
  });

  /**
   * ⚠ Deciding this needs a working directory the renderer does not have, so it
   * answers false — which yields today's behaviour (two tabs) rather than
   * adopting a tab that holds a different file. Measured unreachable in a Tauri
   * build; see the note on `samePath` for the doors and the falsifiers.
   */
  it("does not compare a relative path against an absolute one", () => {
    expect(samePath("plan.amdr", "/a/plan.amdr")).toBe(false);
    expect(samePath("./plan.amdr", "/plan.amdr")).toBe(false);
    /**
     * ⛔ **The pair with teeth.** The two above are rejected by ordinary
     * lexical difference and pass even with absoluteness discarded — a mutation
     * proved it. **This** pair normalises to one string the moment the leading
     * slash stops being carried, so it is what actually holds
     * `normalisePath`'s absoluteness property in place.
     */
    expect(samePath("a/plan.amdr", "/a/plan.amdr")).toBe(false);
  });

  it("compares two relative paths lexically, which is what DEV_PATH needs", () => {
    expect(samePath("dev-preview.amdr", "./dev-preview.amdr")).toBe(true);
  });

  /**
   * ⛔⛔ **PINNED LIMITATION, NOT A PASSING FEATURE.** These two paths are the
   * same file through a symlink and this predicate answers FALSE, so that pair
   * still opens in two tabs and still loses the earlier tab's save.
   *
   * ⚠⚠ **If this test FAILS, the symlink gap has been closed** — most likely by
   * a `canonicalize` command reaching `samePath`. That is good news: delete this
   * test and add the positive one. It is asserted the wrong way round on purpose
   * so the limitation cannot quietly stop being true.
   */
  /**
   * ⚠ **STILL PINNED, BUT NO LONGER THE PRODUCT'S LIMIT.** `samePath` is the
   * LEXICAL predicate and it still cannot see through a link — that is correct
   * and is what the no-Tauri fallback relies on. The gap it used to describe was
   * closed on 2026-09-10 by `canonical_path`, and `sameFile` is where that lives.
   * Keep this asserting the lexical truth; do not "fix" it here.
   */
  it("PINNED: the LEXICAL predicate cannot see through a symlink — by design", () => {
    expect(samePath("/home/me/link-to-plans/x.amdr", "/home/me/actual/plans/x.amdr")).toBe(
      false,
    );
  });
});

describe("idHoldingPath", () => {
  const open = [
    { id: "doc-1", filePath: "/a/plan.amdr" },
    { id: "doc-2", filePath: null },
    { id: "doc-3", filePath: "/a/other.amdr" },
  ];

  it("names the document already holding the path", () => {
    expect(idHoldingPath("/a/plan.amdr", open, "doc-new")).toBe("doc-1");
    expect(idHoldingPath("/a/b/../other.amdr", open, "doc-new")).toBe("doc-3");
  });

  it("answers null when nothing holds it", () => {
    expect(idHoldingPath("/a/unopened.amdr", open, "doc-new")).toBe(null);
  });

  /**
   * ⛔ The exclusion is the whole reason `exceptId` is required. The caller has
   * already minted a blank document for the file it is about to read, so without
   * it a second OPEN of a file finds the tab it just made and adopts nothing.
   */
  it("excludes the document being filled, even when it already holds the path", () => {
    const filling = [{ id: "doc-1", filePath: "/a/plan.amdr" }];
    expect(idHoldingPath("/a/plan.amdr", filling, "doc-1")).toBe(null);
  });

  it("ignores unsaved documents rather than matching their null path", () => {
    expect(idHoldingPath("/a/plan.amdr", [{ id: "doc-2", filePath: null }], "x")).toBe(null);
  });

  it("answers null for an empty window", () => {
    expect(idHoldingPath("/a/plan.amdr", [], "doc-new")).toBe(null);
  });

  it("keeps two case-differing files in two documents", () => {
    expect(idHoldingPath("/a/Plan.amdr", open, "doc-new")).toBe(null);
  });
});


/**
 * ⛔⛔ **THE SYMLINK HALF, CLOSED 2026-09-10.** Two absolute paths reaching one
 * file through different links compared as two files, so the drawing opened
 * twice and the second tab's save destroyed the first one's work. Nothing in the
 * webview can resolve a link; `canonical_path` in `src-tauri` does it, and this
 * is the decision that consumes it.
 *
 * ⚠⚠ **Asserted in both directions, because the dangerous failure is silent.**
 * A resolution that is ignored reopens the defect; a failure that is read as
 * "different" creates it from an error.
 */
describe("⛔⛔ sameFile — resolved identity, with lexical as the fallback", () => {
  it("⛔ sees through a symlink: different spellings, same resolved file", () => {
    expect(
      sameFile("/home/me/link/x.amdr", "/real/plans/x.amdr", "/home/me/plans/x.amdr", "/real/plans/x.amdr"),
      "the symlink gap is open again — this pair opens two tabs and one save wins",
    ).toBe(true);
  });

  it("⛔ separates two files that merely LOOK alike once resolved", () => {
    expect(sameFile("/a/x.amdr", "/real/one/x.amdr", "/a/x.amdr", "/real/two/x.amdr")).toBe(false);
  });

  /**
   * ⛔⛔ **THE FAILURE RULE.** `null` is "I could not tell" — a broken link, a
   * permission error, a file that does not exist yet, or no Tauri at all. It
   * must fall back to the lexical answer. Reading it as "different" would turn
   * an error into the two-tab data loss.
   */
  it("⛔ a failed resolution falls back to lexical and never means 'different'", () => {
    expect(
      sameFile("/a/x.amdr", null, "/a/x.amdr", "/real/x.amdr"),
      "an unresolvable path was treated as a DIFFERENT file — that is the data-loss door",
    ).toBe(true);
    expect(sameFile("/a/x.amdr", "/real/x.amdr", "/a/x.amdr", null)).toBe(true);
    expect(sameFile("/a/x.amdr", null, "/a/b/../x.amdr", null)).toBe(true);
  });

  it("⚠ still separates genuinely different paths when neither resolves", () => {
    expect(sameFile("/a/x.amdr", null, "/a/y.amdr", null)).toBe(false);
  });

  it("⚠ keeps case-differing files apart, resolved or not", () => {
    expect(sameFile("/a/Plan.amdr", null, "/a/plan.amdr", null)).toBe(false);
    expect(sameFile("/a/Plan.amdr", "/r/Plan.amdr", "/a/plan.amdr", "/r/plan.amdr")).toBe(false);
  });

  it("⚠ an unsaved drawing has no path and matches nothing", () => {
    expect(sameFile(null, null, "/a/x.amdr", "/r/x.amdr")).toBe(false);
    expect(sameFile(null, "/r/x.amdr", null, "/r/x.amdr")).toBe(false);
  });

  it("⛔ idHoldingPath uses the resolution when both sides have one", () => {
    const open = [{ id: "doc-1", filePath: "/home/me/plans/x.amdr", canonical: "/real/x.amdr" }];
    expect(idHoldingPath("/home/me/link/x.amdr", open, "new", "/real/x.amdr")).toBe("doc-1");
    expect(idHoldingPath("/home/me/link/x.amdr", open, "new", "/real/other.amdr")).toBe(null);
  });

  it("⚠ idHoldingPath still works with no resolutions at all — the vitest path", () => {
    const open = [{ id: "doc-1", filePath: "/a/x.amdr" }];
    expect(idHoldingPath("/a/x.amdr", open, "new")).toBe("doc-1");
    expect(idHoldingPath("/a/y.amdr", open, "new")).toBe(null);
  });
});
