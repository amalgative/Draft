import { describe, expect, test } from "vitest";
/**
 * ⚠⚠ **`node:fs` needs a directive because this repo has NO `@types/node`.**
 * `tsconfig.json` is a DOM app config over `include: ["src"]`, so `npm run build`'s
 * `tsc` typechecks this file and cannot resolve `node:fs`. `versionDrift.test.ts`
 * argues the case at length and reaches for the same escape hatch; installing the
 * types would put Node's globals over 4900 tests to serve two.
 *
 * ⚠ `@ts-expect-error` rather than `@ts-ignore`: the day somebody does add
 * `@types/node`, this becomes an unused-directive ERROR and gets removed.
 */
// @ts-expect-error no @types/node in this app tsconfig; see the note above
import { readFileSync, readdirSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig; see the note above
import { createHash } from "node:crypto";
import { siblingPathOrCanonical } from "../../testing/siblingRepos";
import { HUB_REF, listAtRef, refProblem, showAtRef } from "../../testing/hubAtRef";
import { PENDING_PUSH, inFlightProblem, today, type InFlight } from "../../testing/inFlight";

/**
 * The plot surface is SHARED with `amalgative_editor`, and copies drift.
 *
 * ⚠⚠ **Added the day the component landed, not after.** `chooserDrift.test.ts`
 * over there exists because the file chooser was ported first and guarded
 * later, and the gap is the whole risk: **a copy with no guard looks exactly
 * like a copy with one**, right up until the first divergence nobody is told
 * about. `PLOT_SESSION_PROMPT.md` (removed 2026-10-27; in git history) asked for this on day one for that reason.
 *
 * ⚠⚠ **The model is the file that must not drift.** It holds the OUTPUT scale —
 * the number a drafter measures a print against — the fit rule, the refusals and
 * the page ranges. There is no host-specific reason for any of it to differ, so
 * a difference is either a fix one side has and the other does not, or a
 * divergence nobody decided on. Both are worth stopping for.
 *
 * ⚠ **It SKIPS when the Editor is not checked out beside this repo**, so a bare
 * clone and the CI gate stay green — and that is the known hole rather than a
 * comfort: a skipping drift test is green in precisely the case it exists to
 * catch. The block NAME carries the path it looked for, so the two outcomes
 * read differently in the output. **A skip is not a pass.**
 */

/**
 * The workspace, four levels up from `src/ui/common/`.
 *
 * ⚠⚠ **THE `%20` CLAIM THAT USED TO BE HERE WAS WRONG, measured 2026-08-12.**
 * It said these checkouts live in `~/Dev/Amalgative Draft` — with a SPACE —
 * which `import.meta.url` renders as `%20`, so a path carrying it never opens,
 * so the read fails, so the guard reports green while comparing nothing; and
 * that `versionDrift.test.ts` had the same bug. Every step is plausible and the
 * conclusion is false. Measured:
 *
 *   import.meta.url   file:///var/home/me/Dev/Amalgative%20Draft/src/ui/common/…
 *   ../../../../      file:///var/home/me/Dev/
 *   .pathname         /var/home/me/Dev/
 *
 * The resolution lands ABOVE the directory with the space, so no `%20` ever
 * reaches the path. The sibling's name is appended below as a literal string,
 * where a space is just a space. **`decodeURIComponent` here does nothing** —
 * it is kept only because it stays correct if the workspace root ever does
 * contain one, which is the case the original note imagined.
 *
 * ⚠ It travelled into three handoffs as a real defect. What made that possible
 * is that a broken path and an absent sibling both end as a green SKIP —
 * `versionDrift.test.ts` now asserts its own path resolves, so the two are
 * finally distinguishable there.
 */
const workspace = decodeURIComponent(new URL("../../../../", import.meta.url).pathname);

/** ⚠ THIS repo, resolved from HERE — see the note in `ipc/printDrift.test.ts`. */
const ownRepo = decodeURIComponent(new URL("../../../", import.meta.url).pathname);
/**
 * ⚠⚠ **Resolved through the SHARED list, not a hardcoded name.** This line read
 * `${workspace}Amalgative Redline/...` until 2026-09-19 and was DARK on every host that
 * spells its checkouts with underscores — the gate skipped, and a skip reads as green.
 * `siblingRepoNames.test.ts` had predicted this exact failure for this exact rename.
 * ▶ `testing/siblingRepos.ts` owns the spellings; do not inline one here again.
 */
/**
 * ⚠ `AMDR_REDLINE_ROOT` names Redline's checkout directly, for a WORKTREE: one
 * lives under `.claude/worktrees/`, so the sibling resolution above lands beside
 * the worktree rather than beside Draft, and this whole comparison skipped there.
 * It only ever ADDS a comparison; unset, nothing changes.
 */
// @ts-expect-error no @types/node: `process` is Node's
const redlineRoot = (process.env.AMDR_REDLINE_ROOT as string | undefined) ?? siblingPathOrCanonical(workspace, "redline");
const EDITOR = `${redlineRoot}/src/ui/common/`;
/**
 * ⛔⛔ **Redline is read at its `origin/main`, not from its CHECKOUT (2026-10-18).**
 * This read Redline's working tree, which is whatever branch a peer last checked out
 * and whatever it has not pushed. The landing rule below is about what Redline has
 * PUSHED — Redline ports against a pushed Draft SHA, and Draft judges the port by
 * what reached Redline's `main` — so the ref is the more correct reading, not merely
 * the safer one. The gate fetches it first (`tools/siblingFetch.mjs`), on the host,
 * and refuses when it cannot; `testing/hubAtRef.ts` has the history.
 */
const EDITOR_REL = "src/ui/common/";
const atRedline = (name: string): string | null => showAtRef(redlineRoot, HUB_REF, `${EDITOR_REL}${name}`);

function read(path: string): string | null {
  try {
    return readFileSync(path, "utf8") as string;
  } catch {
    return null;
  }
}

/** The portable plot files, and whether a difference is allowed to be taste. */
const SHARED = [
  "plotDialogModel.ts",
  "plotCamera.ts",
  "plotHost.ts",
  "Fieldset.tsx",
  "PlotScaleControls.tsx",
  // ⚠ Added the day it landed, which is this guard's own rule — a copy with no
  // guard looks exactly like a copy that agrees.
  "PlotOffsetControls.tsx",
  "PlotAreaControls.tsx",
  "PlotSetupControls.tsx",
  "PlotPrintControls.tsx",
  "PlotSheetsControl.tsx",
  "PlotInkControls.tsx",
  "PlotPreviewSurface.tsx",
  /**
   * ⚠ **Added the day it landed, by this guard telling me to.** The rail is the
   * plot dialog's table of contents (added 2026-08-13), and it is portable for
   * the same reason everything else here is: it takes a list of section names
   * and a callback, and never learns what a plot is.
   *
   * ⚠ This entry exists because the test above FAILED on it — "sits in ui/common/
   * but is not in SHARED" — which is the honour-system half of this file working
   * as designed. A rule a comment cannot enforce is a rule that rots.
   */
  "PlotSectionRail.tsx",
  /**
   * ⚠ **Added the day it landed, by this guard telling me to — the SECOND time
   * that has happened**, which is the entry above's whole argument holding up.
   *
   * §13.1a's plot stamp (added 2026-08-14). Portable because what a stamp says
   * and where it sits are the same questions in every application that plots;
   * what is NOT portable is the values, which the host formats and passes in.
   * The PDF writer and the preview both read `stampText` and `stampPlacement`,
   * so the picture and the file cannot say different things.
   */
  "plotStamp.ts",
  /** The stamp's own group in the panel — a third catch by the same guard. */
  "PlotStampControls.tsx",
] as const;

/**
 * ⚠⚠ **The list above was an honour system, and it had already been wrong
 * somewhere else.** "Added the day it landed" is a rule a comment cannot
 * enforce: a new portable plot file that nobody adds to `SHARED` is copied to
 * the Editor unguarded, and **an unguarded copy looks exactly like a copy that
 * agrees** — which is this file's own opening argument, applied to its own
 * inventory.
 *
 * ⚠ It is not hypothetical. `PLOT_SESSION_PROMPT.md` (removed 2026-10-27; in git history) named FIVE files while
 * `SHARED` had grown to twelve, and that sentence is the one read out to the
 * Editor session. Nothing swept for the seven that were missing, because
 * nothing sweeps for the entry that was never made. The handoff now points at
 * `SHARED` instead of copying it, and `SHARED` answers to the disk.
 *
 * ⚠ Everything named `plot*`/`Plot*` here is portable by construction — the
 * directory's whole rule is that it may not import the host. `Fieldset.tsx` and
 * anything else shared for a different reason may be in `SHARED` as well; this
 * only insists that no plot file is left OUT.
 */
test("⚠⚠ every portable plot file on disk is in the guarded list", () => {
  const here = decodeURIComponent(new URL("./", import.meta.url).pathname);
  const onDisk = (readdirSync(here) as string[])
    .filter((f) => /^plot/i.test(f) && !f.includes(".test."))
    .sort();
  expect(onDisk.length, "no plot files found — has this directory moved?").toBeGreaterThan(5);
  const missing = onDisk.filter((f) => !(SHARED as readonly string[]).includes(f));
  expect(
    missing,
    `${missing.join(", ")} sits in ui/common/ but is not in SHARED, so it would be ` +
      `copied to the Editor with nothing watching it for drift`,
  ).toEqual([]);
});

/**
 * ⚠ **The same assertion `versionDrift.test.ts` carries, and for the reason this
 * file's own header gives**: a BROKEN PATH and an ABSENT SIBLING both end as a
 * green skip, and that confusion travelled into three handoffs as a real defect.
 * This one can fail, so the skip below means what it says.
 */
test("⚠ the workspace path builder actually resolves", () => {
  expect(
    read(`${ownRepo}package.json`),
    "the workspace path does not resolve — a skip below would mean a broken path, not an absent sibling",
  ).not.toBeNull();
});

/** ⚠ A Redline that IS checked out must answer for its ref — or the skip below would lie. */
test("⚠⚠ Redline, when checked out, can answer for its origin/main", () => {
  expect(refProblem(redlineRoot, HUB_REF)).toBeNull();
});

/** The Editor's `ui/common/` at its `origin/main`, or null when that repo is not checked out beside this one. */
const editorDir = listAtRef(redlineRoot, HUB_REF, EDITOR_REL);

const theirs = atRedline("plotDialogModel.ts");

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex") as string;
const ownFile = (name: string): string =>
  readFileSync(decodeURIComponent(new URL(`./${name}`, import.meta.url).pathname), "utf8") as string;

/**
 * ⛔⛔ **IN FLIGHT — a divergence Draft has PUSHED and Redline has not yet ported.**
 * The rule that judges each entry is `testing/inFlight.ts` (shared with
 * `printDrift.test.ts`); the record of WHICH plot files are in flight is here.
 */
/**
 * The 2026-10-06 plot-presets landing CLOSED: Draft pushed its half as c9f044ad;
 * Redline landed its half byte-identical as b2c18127 ("LANDING (Redline's half):
 * plot presets"), and the record failed as designed, asking to be deleted.
 *
 * ▶ **2026-10-10 — open-source prep.** COMMENTS ONLY, in fourteen of the fifteen
 * shared plot files (`PlotSheetsControl.tsx` had nothing to change): other
 * companies' product names and personal references were rewritten out of them,
 * keeping what each comment meant. No code, no rendered string. Each `redline`
 * hash is Redline's copy as it stood, byte-identical to Draft's before the edit;
 * Redline ports by copying Draft's files across whole. ✅ CLOSED 2026-10-13:
 * Redline copied all fourteen across, and the record failed as designed,
 * asking to be deleted.
 *
 * ▶ **2026-10-20 — an engine's exception is not a message (fix/085).**
 * `renderFailure` in `plotHost.ts` gives the language's own error classes
 * (`TypeError`, `RangeError`, `SyntaxError`, `ReferenceError`, `EvalError`,
 * `URIError`) the host's `fallback` sentence and logs the raw error, instead of
 * putting the engine's message on the canvas. No signature change: Redline's
 * host already passes `previewCouldNotBeDrawn`, so copying the file across
 * whole is the whole port. The `redline` hash is Redline's `origin/main` copy
 * as it stood (`eff333bd`), byte-identical to Draft's before the edit.
 * ✅ CLOSED 2026-10-20: Redline copied it across in `ab79e4aa` (its copy is
 * `059bfaf6…`, Draft's), and the record failed as designed, asking to be deleted.
 */
export const IN_FLIGHT: Readonly<Record<string, InFlight>> = {};

/** A template for the RULE's own tests below; not a live record. */
const RULE_FIXTURE: Omit<InFlight, "draft" | "redline"> = {
  reason: "test fixture",
  recorded: "2026-10-06",
  expires: "2026-10-20",
  draftSha: "c9f044ad3ce86acc09ed7446e69978f7c107007f",
};


describe("⛔ the IN-FLIGHT record — a pushed divergence awaiting Redline's port", () => {
  test("every entry names a file in SHARED", () => {
    const stray = Object.keys(IN_FLIGHT).filter((f) => !(SHARED as readonly string[]).includes(f));
    expect(stray, "IN-FLIGHT names files the drift guard does not share").toEqual([]);
  });

  test("⚠⚠ every entry holds today, with Draft's side and the clock — Redline's side when it is checked out", () => {
    const problems = Object.entries(IN_FLIGHT)
      .map(([file, entry]) => {
        const there = atRedline(file);
        return inFlightProblem(file, entry, sha256(ownFile(file)), there === null ? null : sha256(there), today());
      })
      .filter((p): p is string => p !== null);
    expect(problems).toEqual([]);
  });

  describe("the rule, with an injected clock and injected hashes", () => {
    const entry: InFlight = { ...RULE_FIXTURE, draft: "d1", redline: "r1", draftSha: "abc1234" };
    test("passes while both hashes match and the clock is inside the window", () => {
      expect(inFlightProblem("f.ts", entry, "d1", "r1", "2026-10-07")).toBeNull();
      expect(inFlightProblem("f.ts", entry, "d1", null, "2026-10-20")).toBeNull();
    });
    test("fails when Redline's hash changes — ported, or moved elsewhere", () => {
      expect(inFlightProblem("f.ts", entry, "d1", "d1", "2026-10-07")).toBe(
        "Redline has ported f.ts: delete its IN-FLIGHT entry",
      );
      expect(inFlightProblem("f.ts", entry, "d1", "r2", "2026-10-07")).toMatch(
        /Redline owes the port of f\.ts against Draft abc1234/,
      );
    });
    test("fails when Draft's own file changes without the record", () => {
      expect(inFlightProblem("f.ts", entry, "d2", "r1", "2026-10-07")).toMatch(/Draft's f\.ts changed/);
    });
    test("fails after expiry WHATEVER the hashes, naming who owes what", () => {
      expect(inFlightProblem("f.ts", entry, "d1", "r1", "2026-10-21")).toMatch(
        /STALLED.*Redline owes the port of f\.ts against Draft abc1234/,
      );
      expect(inFlightProblem("f.ts", entry, "d1", null, "2026-10-21")).toMatch(/STALLED/);
    });
    test("refuses an empty or malformed draftSha at once; honours PENDING-PUSH only for its grace", () => {
      expect(inFlightProblem("f.ts", { ...entry, draftSha: "" }, "d1", "r1", "2026-10-06")).toMatch(/not a commit SHA/);
      expect(inFlightProblem("f.ts", { ...entry, draftSha: "TBD" }, "d1", "r1", "2026-10-06")).toMatch(/not a commit SHA/);
      const pending = { ...entry, draftSha: PENDING_PUSH };
      expect(inFlightProblem("f.ts", pending, "d1", "r1", "2026-10-08")).toBeNull();
      expect(inFlightProblem("f.ts", pending, "d1", "r1", "2026-10-09")).toMatch(/still PENDING-PUSH/);
    });
  });
});
const describeIf = theirs === null ? describe.skip : describe;

/**
 * ⚠⚠ **A SKIP MUST SAY WHICH NOTHING IT IS**, and this one used to say the wrong
 * one. It reported *"no checkout at …"* whenever `plotDialogModel.ts` could not be
 * read — but the Editor IS checked out beside this repo, and `chooserDrift.test.ts`
 * compares four files there in the same run. What is absent is the PORT, not the
 * clone, and the two send the next reader to different places: one to `git clone`,
 * the other to the Editor session that has to be told.
 *
 * ⚠ Measured 2026-08-13: that directory holds **0 of the 12** files in `SHARED`.
 *
 * ⚠ **It is the `unsupported` split again** — this repo's own `undefined` versus
 * `null`, "Draft cannot represent this type" against "this record is broken".
 * One message for two facts is how the DXF map mis-attributed four entity types
 * in a day. **The gating is unchanged**: turning a half-ported surface RED is a
 * decision about somebody else's repo, and this only stops the report lying.
 */
const ported = editorDir === null ? 0 : SHARED.filter((f) => editorDir.includes(f)).length;
const BLOCK =
  theirs !== null
    ? "the Editor's copy of the plot surface"
    : editorDir === null
      ? `the Editor's copy of the plot surface — NOT COMPARED, no checkout at ${EDITOR} (read at its ${HUB_REF})`
      : `the Editor's copy of the plot surface — NOT COMPARED. ⚠ THE EDITOR *IS* CHECKED ` +
        `OUT and holds ${ported} of the ${SHARED.length} files in SHARED: what is missing is ` +
        `the PORT, not the clone. ${ported > 0 ? "⚠⚠ Those that ARE there are unguarded, " +
        "because this block gates on plotDialogModel.ts. " : ""}Only the Editor session can ` +
        `close this, and it must read the list out of SHARED — a handoff said FIVE while the ` +
        `array held twelve`;

describeIf(BLOCK, () => {
  test("⚠⚠ every portable plot file is BYTE-IDENTICAL to the Editor's", () => {
    const drifted: string[] = [];
    const missing: string[] = [];
    for (const name of SHARED) {
      // ⚠ A file IN FLIGHT is judged by its record above, not by bytes — and
      // ONLY while that record holds; the record's own test is what fails.
      if (IN_FLIGHT[name]) continue;
      const other = atRedline(name);
      if (other === null) {
        missing.push(name);
        continue;
      }
      const own = readFileSync(
        decodeURIComponent(new URL(`./${name}`, import.meta.url).pathname),
        "utf8",
      ) as string;
      if (own !== other) drifted.push(name);
    }
    /**
     * ⚠ Missing is reported, not tolerated silently. A file that has not been
     * ported yet is a fact worth seeing; a file that has been ported and then
     * deleted looks identical from here, and both mean the surface is only
     * half shared.
     */
    expect(
      missing,
      "the Editor has the plot model but not these — port them, or say here why not",
    ).toEqual([]);
    expect(
      drifted,
      "a shared plot file has drifted. ⚠ THIS FAILING IS NEWS, NOT A BUG: port the " +
        "difference in whichever direction it belongs, or record a deliberate divergence " +
        "here the way `chooserDrift.test.ts` records the chooser's three",
    ).toEqual([]);
  });
});
