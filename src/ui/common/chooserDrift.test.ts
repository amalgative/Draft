import { describe, expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { readFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { createHash } from "node:crypto";
import { acceptAction, acceptEnabled } from "./fileDialogAccept";
import type { DirEntry } from "./fileDialogModel";
import { siblingPathOrCanonical } from "../../testing/siblingRepos";
import { HUB_REF, refProblem, showAtRef } from "../../testing/hubAtRef";
import { inFlightProblem, today, type InFlight } from "../../testing/inFlight";

/**
 * ⚠⚠ **THE CHOOSER'S ACCEPT RULES, BACK-PORTED FROM THE EDITOR — and one of
 * them was a LIVE DEFECT here.**
 *
 * The chooser went OUT of this repo into `amalgative_editor` and grew there.
 * `fileDialogAccept.ts` records four rules that were wrong in the built Editor
 * and that no gate could see, because `FileChooser` has no DOM in either suite.
 * Two need multi-select and cannot apply to Draft. **One did apply, and it was
 * live:**
 *
 * > **The Open BUTTON returned a FOLDER.** A single click on a directory row
 * > sets `selected`, and `accept()` ended `if (selected) await chooseFile(...)`
 * > with no `isDir` test. Double-click already entered a folder; the button
 * > never learned to.
 *
 * ⚠ **Driven on `:98` before the fix**, against the real Tauri backend rather
 * than reasoned about — the handoff had it flagged UNVERIFIED and it earned the
 * flag by turning out to be real:
 *
 * ```
 * Could not read /home/me/Documents: unable to open database file: /home/me/Documents
 * ```
 *
 * ⚠⚠ **And it left a stray empty tab behind**, because `OPEN` mints the document
 * before it reads the file — so the failure cost the drafter a tab to close as
 * well as an error to read.
 *
 * ## Why the file is copied VERBATIM rather than adapted
 *
 * Every rule takes `allowMultiple` as a parameter, so Draft passes `false` and
 * the FILE can stay byte-identical. Forking it to strip multi-select would have
 * made the next fix on either side a manual merge — which is exactly how the two
 * copies of this component came to differ in the first place.
 *
 * ⚠ `fileDialogModel.ts` is already byte-identical between the two repos and is
 * pinned from the Editor's side by its `chooserDrift.test.ts`. **This is the
 * mirror of that guard pointing back**, which `PLOT_SESSION_PROMPT.md` (removed 2026-10-27; in git history) asked for
 * and which the plot surface has had since the day it landed.
 */

const workspace = decodeURIComponent(new URL("../../../../", import.meta.url).pathname);
/**
 * ⚠⚠ **Resolved through the SHARED list, not a hardcoded name.** This line read
 * `${workspace}Amalgative Redline/...` until 2026-09-19 and was DARK on every host that
 * spells its checkouts with underscores — the gate skipped, and a skip reads as green.
 * `siblingRepoNames.test.ts` had predicted this exact failure for this exact rename.
 * ▶ `testing/siblingRepos.ts` owns the spellings; do not inline one here again.
 */
/**
 * ⚠ `AMDR_REDLINE_ROOT` names Redline's checkout directly, for a WORKTREE, as in
 * `plotDrift.test.ts`: a worktree under `.claude/worktrees/` has no sibling
 * beside it, so without this the comparison below skipped there. It only ever
 * ADDS a comparison; unset, nothing changes.
 */
// @ts-expect-error no @types/node: `process` is Node's
const redlineRoot = (process.env.AMDR_REDLINE_ROOT as string | undefined) ?? siblingPathOrCanonical(workspace, "redline");
const EDITOR = `${redlineRoot}/src/ui/common/`;
/**
 * ⛔⛔ **Redline is read at its `origin/main`, not from its CHECKOUT (2026-10-18)** — the
 * reason is in `plotDrift.test.ts`: the landing rule is about what Redline has PUSHED, and
 * a checkout is a peer's branch. The gate fetches the ref first, on the host.
 */
const atRedline = (name: string): string | null => showAtRef(redlineRoot, HUB_REF, `src/ui/common/${name}`);

/** ⚠ A Redline that IS checked out must answer for its ref — or the skip below would lie. */
test("⚠⚠ Redline, when checked out, can answer for its origin/main", () => {
  expect(refProblem(redlineRoot, HUB_REF)).toBeNull();
});

function read(path: string): string | null {
  try {
    return readFileSync(path, "utf8") as string;
  } catch {
    return null;
  }
}

/**
 * The chooser files that must stay byte-identical in both repos.
 *
 * ⚠⚠ **`FileChooser.tsx` IS NOT HERE, and that is deliberate.** ~~The Editor's
 * copy has multi-select and Draft's does not~~ — **Draft grew multi-select on
 * 2026-08-13, so that is no longer the reason.**
 *
 * ⚠⚠ **Nor is the FOOTER, and this comment said it was until 2026-08-20.** It
 * read *"what still separates the two components is the Editor's FOOTER LAYOUT
 * … and nobody has decided that"*. It WAS decided, on 2026-08-13, and
 * `FileChooser.tsx` records it seven lines above its own footer: *"TWO COLUMNS,
 * not one strip — the Editor's layout, adopted 2026-08-13."* The
 * code took it; two documents went on saying the question was open, which is
 * how a settled decision gets asked again.
 *
 * ⚠ **What keeps `FileChooser.tsx` off this list now is UNKNOWN, not the
 * footer.** The two copies still differ in length (1123 vs 1165 lines on
 * 2026-08-20) and nobody has diffed them since the footer landed. That is an
 * honest "not checked", and it is the only reason left standing. Everything below is a RULE or a SHELL with no
 * host in it, where there is no reason for the two to differ.
 *
 * ⚠ **Test files are NOT shared.** The Editor's `chooserZoom.test.ts` uses
 * `node:test`; this repo uses vitest. Only the sources port.
 */
const SHARED = [
  // The rules, pinned from the Editor's side too.
  "fileDialogModel.ts",
  // The accept rules, back-ported 2026-08-13 with a live defect in them.
  "fileDialogAccept.ts",
  // The async preview shell and its arithmetic, back-ported 2026-08-13.
  "ChooserThumbnail.tsx",
  "chooserZoom.ts",
  /**
   * ⚠⚠ **Added the day multi-select landed** — Draft's own rule, and the one
   * `plotDrift` was caught breaking. The request module was the LAST place the
   * two copies differed for a reason (`multiple?: boolean` and the plural
   * `requestFilePaths`), so taking the feature meant taking the file whole
   * rather than writing a second version of it. It is byte-identical now, which
   * is what the Editor's own guard asks for in as many words: *"re-sync the
   * chooser instead of maintaining two versions"*.
   */
  "fileDialogRequest.ts",
] as const;

/**
 * ⛔⛔ **IN FLIGHT — a divergence Draft has PUSHED and Redline has not yet ported.**
 * The rule that judges each entry is `testing/inFlight.ts` (shared with
 * `plotDrift.test.ts` and `printDrift.test.ts`); the record of WHICH chooser
 * files are in flight is here. Until 2026-10-10 this gate had no such record,
 * so the only honest states were "identical" and RED.
 *
 * ▶ **2026-10-10 — open-source prep.** COMMENTS ONLY in `fileDialogRequest.ts`:
 * another company's product name and a personal attribution were rewritten
 * out, keeping what each comment meant. No code. The `redline` hash is
 * Redline's copy as it stood, byte-identical to Draft's before the edit.
 * ⚠ Sequence pins this same file to Draft's `origin/main` and must re-copy it.
 * ✅ CLOSED 2026-10-13: Redline copied it across and the record asked to be
 * deleted.
 */
export const IN_FLIGHT: Readonly<Record<string, InFlight>> = {};


const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex") as string;

describe("⛔ the IN-FLIGHT record — a pushed chooser divergence awaiting Redline's port", () => {
  test("every entry names a file in SHARED", () => {
    const stray = Object.keys(IN_FLIGHT).filter((f) => !(SHARED as readonly string[]).includes(f));
    expect(stray, "IN-FLIGHT names files the drift guard does not share").toEqual([]);
  });

  test("⚠⚠ every entry holds today, with Draft's side and the clock — Redline's side when it is checked out", () => {
    const problems = Object.entries(IN_FLIGHT)
      .map(([file, entry]) => {
        const ours = read(decodeURIComponent(new URL(`./${file}`, import.meta.url).pathname)) ?? "";
        const there = atRedline(file);
        return inFlightProblem(file, entry, sha256(ours), there === null ? null : sha256(there), today());
      })
      .filter((p): p is string => p !== null);
    expect(problems).toEqual([]);
  });
});

const theirs = atRedline("fileDialogAccept.ts");
const describeIf = theirs === null ? describe.skip : describe;
const BLOCK =
  theirs === null
    ? `the Editor's copy of the chooser — NOT COMPARED, no checkout at ${EDITOR} (read at its ${HUB_REF})`
    : "the Editor's copy of the chooser";

/**
 * ⚠⚠⚠ **THE VENDOR BANNER IS TOLERATED, BECAUSE THESE FOUR FILES ARE ABOUT TO
 * BECOME A VENDORED MODULE AND THE TWO COPIES CANNOT GAIN IT AT THE SAME
 * INSTANT.**
 *
 * `amalgative-support/common/` takes `fileDialogAccept.ts`, `fileDialogModel.ts`
 * and `fileDialogRequest.ts` (Draft does NOT receive `FileChooser.tsx` — this
 * repo's copy is 630 lines ahead with the i18n migration, and the sync withholds
 * it). Each vendored copy gains a three-line banner. **Whichever repo syncs
 * first would otherwise turn the other red on a difference that is not drift.**
 *
 * ⚠ Measured before writing this: prepending the real banner to
 * `fileDialogModel.ts` took this file from **14 passed to 1 failed**. That is
 * the failure this tolerates, and nothing else.
 *
 * ⚠⚠ **ANCHORED ON THE MARKER, never "strip three leading comment lines".**
 * Three of the shared files open with their own `/**` block, and a strip that
 * counts lines would eat real content and report the two copies as agreeing
 * when they do not. Point taken from the Sequence session.
 *
 * ⚠⚠⚠ **AND THE SOURCE IS COMPARED, not just removed.** Stripping a banner from
 * both sides hides the case where they name DIFFERENT hubs — two copies
 * vendored from two places, agreeing on content and disagreeing on where the
 * content comes from, which is exactly the two-hubs incident this repository
 * has already paid for once. Point taken from the Redline session.
 */
const VENDOR_BANNER =
  /^\/\/ ⚠ VENDORED from (\S+) - DO NOT EDIT HERE\.\n\/\/ Fix it there and re-run: [^\n]*\n\/\/ Drift is caught by: [^\n]*\n/;

const unbanner = (src: string): { source: string | null; body: string } => {
  const m = VENDOR_BANNER.exec(src);
  return { source: m?.[1] ?? null, body: m ? src.slice(m[0].length) : src };
};

describeIf(BLOCK, () => {
  test.each(SHARED)("⚠ %s is byte-identical to the Editor's", (leaf) => {
    // ⚠ A file IN FLIGHT is judged by its record above, not by bytes — and
    // ONLY while that record holds; the record's own test is what fails.
    if (IN_FLIGHT[leaf]) return;
    const ours = read(decodeURIComponent(new URL(`./${leaf}`, import.meta.url).pathname));
    const other = atRedline(leaf);
    expect(ours, `our own copy of ${leaf} is missing`).not.toBeNull();
    expect(other, `the Editor has no ${leaf}`).not.toBeNull();
    const a = unbanner(ours!);
    const b = unbanner(other!);
    // ⚠ Both bannered and naming different hubs is a REAL finding, and comparing
    // bodies alone would call it agreement.
    if (a.source !== null && b.source !== null) {
      expect(
        a.source,
        `${leaf} is vendored from "${a.source}" here and "${b.source}" there — two copies of one ` +
          "file with two sources of truth. Do NOT re-sync to reconcile them; find which hub is " +
          "live and retire the other.",
      ).toBe(b.source);
    }
    // ⚠ A skip is not a pass — the block NAME says which happened, the same
    // distinction `plotDrift.test.ts` had to be taught.
    expect(a.body).toBe(b.body);
  });
});

// --- the rules themselves, which run with or without the sibling ------------

const dirEntry = (path: string): DirEntry =>
  ({ path, name: path.split("/").pop() ?? path, isDir: true, size: 0, modified: 0 }) as DirEntry;
void dirEntry;

const NO_MARKS: ReadonlySet<string> = new Set();

/** Draft's chooser, which is single-select. */
const draft = (over: Partial<Parameters<typeof acceptAction>[0]>) =>
  acceptAction({
    mode: "open",
    dir: "/home/me",
    selected: null,
    selectedIsDir: false,
    marked: NO_MARKS,
    allowMultiple: false,
    ...over,
  });

describe("⚠⚠ the Open button never answers with a folder", () => {
  test("a selected DIRECTORY is entered, not returned", () => {
    // The live defect, in one assertion. Before the back-port this handed
    // `/home/me/Documents` to `amdrRead`.
    expect(draft({ selected: "/home/me/Documents", selectedIsDir: true })).toEqual({
      kind: "enter",
      path: "/home/me/Documents",
    });
  });

  test("a selected FILE is returned, which is the ordinary case", () => {
    expect(draft({ selected: "/home/me/plan.amdr", selectedIsDir: false })).toEqual({
      kind: "files",
      paths: ["/home/me/plan.amdr"],
    });
  });

  test("nothing selected is nothing to do", () => {
    expect(draft({ selected: null })).toEqual({ kind: "none" });
  });
});

describe("folder mode answers WHERE YOU ARE", () => {
  test("even with a file selected", () => {
    // Otherwise choosing a working folder would require selecting a file in it.
    expect(
      draft({ mode: "folder", selected: "/home/me/plan.amdr", selectedIsDir: false }),
    ).toEqual({ kind: "folder", dir: "/home/me" });
  });

  test("⚠ and with a DIRECTORY selected it still answers the browsed dir", () => {
    // Not the selected one: the caret is where the pointer last landed, and
    // folder mode's contract is the folder the dialog is showing.
    expect(draft({ mode: "folder", selected: "/home/me/Dev", selectedIsDir: true })).toEqual({
      kind: "folder",
      dir: "/home/me",
    });
  });
});

describe("save mode is unchanged by any of this", () => {
  test("defers the leaf name to the caller, which owns the extension rule", () => {
    expect(draft({ mode: "save", selected: null })).toEqual({ kind: "save" });
  });
});

describe("⚠ the button's enabled state comes from the same module", () => {
  const enabled = (over: Partial<Parameters<typeof acceptEnabled>[0]>) =>
    acceptEnabled({
      mode: "open",
      name: "",
      selected: null,
      selectedIsDir: false,
      marked: NO_MARKS,
      allowMultiple: false,
      ...over,
    });

  test("open needs something selected", () => {
    expect(enabled({ selected: null })).toBe(false);
    expect(enabled({ selected: "/x/plan.amdr" })).toBe(true);
  });

  test("⚠⚠ a selected FOLDER keeps the button live, because it can be entered", () => {
    // The pair that matters: `acceptAction` says "enter" here, so a disabled
    // button would make double-click the only way into a folder — which is the
    // asymmetry that caused the defect in the first place, moved rather than
    // fixed.
    expect(enabled({ selected: "/home/me/Dev", selectedIsDir: true })).toBe(true);
  });

  test("save needs a name, folder mode needs nothing", () => {
    expect(enabled({ mode: "save", name: "   " })).toBe(false);
    expect(enabled({ mode: "save", name: "plan" })).toBe(true);
    expect(enabled({ mode: "folder" })).toBe(true);
  });
});
