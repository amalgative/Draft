import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";

/**
 * ⚠⚠ **THE ECHO INVENTORY — the last category with no ratchet, and the largest.**
 *
 * `ctx.echo(...)` is what a command SAYS after it runs: 785 call sites in 132
 * files, of which 22 are keyed. Until now nothing counted them and nothing
 * stopped a new one landing in the old shape — and **the `"1 pixels"` defect
 * found on 2026-08-21 was an echo**, in a command that carried its own copy of a
 * message another command had already keyed.
 *
 * ## ⚠⚠ This detector ERRS TOWARD LISTING, deliberately
 *
 * A call is treated as unkeyed unless it opens with `t(` or `tPlural(`. So
 * `ctx.echo(summary)` — a variable that may already hold a keyed string — keeps
 * its file on the list.
 *
 * **That is the safe direction, and it is the opposite of the mistake the prompt
 * inventory made.** That one detected `prompt:` + a literal, which OMITS a
 * prompt written any other way: four shapes slipped past it in a single day and
 * nine files were counted as finished while still speaking English. An
 * over-inclusive list costs someone a second look; an under-inclusive one
 * reports work as done that is not.
 *
 * ⚠⚠ **But the two assertions are MECHANICAL, so "removal is a judgement" was a
 * contradiction** — assertion 2 refuses to let a file leave while the detector
 * still sees an unkeyed call, whatever a human thinks. `filletCommands` proved
 * it: every echo resolved through the catalogue and it could not be removed.
 *
 * So there is one narrow allowance instead of a judgement: **a call opening with
 * a `…Message(` helper counts as keyed**, because such a helper resolves the
 * catalogue itself (`filletMessage`, `chamferMessage`). ⚠ That is a NAMING
 * convention doing load-bearing work, which is weak — but it is checkable, and a
 * rule a human overrides by hand is not a ratchet at all.
 *
 * ⚠ A file whose echoes go through a plain variable still cannot leave. That is
 * the over-listing working, and the cost is a file that stays listed rather than
 * a file wrongly reported done.
 *
 * ## ⚠ What it cannot see
 *
 * - **`ctx.echo` only.** A command that reports through another channel — a
 *   dialog, a panel, a thrown message — is not counted.
 * - **Nothing about the STRING.** A keyed call with a bad key, or a `t()` whose
 *   key does not exist, passes here; `i18n.test.ts` owns that.
 * - ⚠⚠ **It is a FLOOR, like the prompt inventory.** Written down on the day it
 *   was built rather than after something slipped, which is the one lesson this
 *   file exists to apply.
 */
/**
 * ⚠⚠ **`commands/layout` left `UNMIGRATED_PROMPT_FILES` ENTIRELY on 2026-08-26
 * and could only half leave this one — and the asymmetry is the finding.**
 *
 * Every drafter-facing string in that directory is keyed. `ensureSheet.ts` (since
 * deleted, 2026-10-06) and `plotStyleCommand.ts` left. The four still listed below hold no English at
 * all; they are here because **this detector reads the CALL's first token**, and
 * theirs is not `t(`:
 *
 * | file | the call |
 * |---|---|
 * | `layoutCommands.ts` | `ctx.echo(setSpace(…))` — a function that ACTS and returns its own keyed message |
 * | `layoutCommands.ts` | `ctx.echo(said.join(" "))` — three keyed sentences joined |
 * | `pageSetupCommand.ts` | `for (const line of said) ctx.echo(line.text, line.kind)` |
 * | `plotCommand.ts`, `plotPreviewCommand.ts` | `for (const w of report.warnings) ctx.echo(w, "error")` |
 * | `publishCommand.ts` | `ctx.echo(result.message, …)` — `publish.ts`'s keyed summary, and its keyed per-sheet reasons and §13.2 notes (2026-10-06) |
 *
 * ⚠ **That is the over-listing working exactly as this file's header says**, and
 * the right response was NOT to contort the code into the shape the regex reads.
 * Renaming `setSpace` to `…Message` would lie about a function that mutates the
 * drawing; inlining a loop to satisfy a guard is a guard writing the code.
 *
 * ⚠⚠ **The one thing it DID hide was real, and only migrating found it.**
 * `plotCommand` echoes `report.warnings` from `engine/export/plotReport.ts` —
 * English produced OUTSIDE the directory, by a file on nobody's layout list. It
 * is keyed now. **A directory that echoes English made elsewhere is not done,
 * whatever its own files say**, and this list could never have said so.
 */
/**
 * ⚠ **`commands/session.ts` STAYS listed after its 2026-08-26 migration, and
 * that is correct.** All 25 of its own English strings are keyed; every
 * remaining `onEcho` hands over a VARIABLE — `err` from a validator,
 * `req.prompt` from the command that asked, `text` the drafter just typed,
 * `refusalMessage(...)`. **This file IS the echo channel**, so echoing what
 * somebody else produced is its whole job, and no call form it could use would
 * satisfy a detector that reads the first token. Same shape as
 * `curveEditCommands` and `trimCommands`, for the same reason.
 *
 * ⚠ It came OFF `UNMIGRATED_PROMPT_FILES` entirely, along with
 * `commands/pointFilter.ts`, whose two returned strings it echoes.
 */
/**
 * ⚠⚠ **THE SEVENTH BLIND SPOT — this detector could not see the COMMAND LINE,
 * which is the file that IMPLEMENTS the channel it measures.**
 *
 * Found 2026-08-26 while driving MOVE and TRIM in French for the
 * `commands/modify` slice: ARRAY answered a mistyped number with **"Requires a
 * numeric value."** and DRAWORDER with **"…is not a selection option. Type ALL,
 * Window or Crossing, or pick objects."** — English, in a French app, on the
 * two most-reached error paths in the program.
 *
 * `session.ts` calls `this.cb.onEcho(...)`. `ctx.echo` IS that callback. So the
 * regex, anchored on `ctx.echo`, was blind to the bottom of its own stack — and
 * the file was on `UNMIGRATED_PROMPT_FILES` the whole time, which made it look
 * accounted for. **22 of its 44 `onEcho` calls hold English**, including:
 *
 * | | |
 * |---|---|
 * | two TERNARY prompts | the exact shape `promptKeywordSweep` was widened for hours earlier the same day |
 * | `"Specify first fence point"` | a literal DUPLICATE of `trim.prompt.fenceFirst`, a key created in this very slice |
 * | `` `${added} found.` `` ×4 | an interpolated plural, four copies of it |
 * | `"Invalid point."` ×3 | three copies |
 *
 * ⚠ The regex is widened rather than the strings keyed: `session.ts` is not
 * `commands/modify`, and silently swallowing it would have been a slice
 * reporting work it did not do. **Widening listed exactly one file and no false
 * positives** — the gap is now VISIBLE and measured, which is what an inventory
 * is for. Keying the 22 is its own slice.
 *
 * ⚠⚠ The general lesson, and it is the one this file keeps relearning: **a
 * detector scoped to a CALL FORM cannot see the code that provides that form.**
 * Ask what a new guard cannot see, and write it down beside the guard.
 */
/**
 * ⚠⚠ **Nine of `commands/draw`'s eleven files came off on 2026-08-26.** The two
 * that stay — `tableCommands.ts` and `textCommands.ts` — hold no English; they
 * echo through a loop variable, which is what this detector reads and what its
 * over-inclusiveness is for.
 *
 * ⚠ The directory was ALREADY off `UNMIGRATED_PROMPT_FILES` before the slice, so
 * `commands/draw` is now the primitive drawing surface — LINE, CIRCLE, ARC,
 * ELLIPSE, SPLINE, POLYLINE, POLYGON, POINT, XLINE, DIVIDE, MEASURE — entirely
 * in the catalogue.
 */
const UNMIGRATED_ECHO_FILES = [
  "commands/annotate/annotativeCommands.ts",
  "commands/annotate/dimCommands.ts",
  "commands/annotate/dimOverrideCommand.ts",
  "commands/annotate/hatchCommand.ts",
  /**
   * ⚠ **Not a backlog item — the same limit `boundaryCommand.ts` records.**
   * §7.6a's MASK holds no English. Its one unkeyed call is
   * `ctx.echo(found.refusal, "error")`, and `regionAt` builds that refusal
   * through the catalogue itself — `hatchCommand.ts` above is listed for the
   * identical line. The detector reads the CALL's first token, and this one is
   * a property access.
   */
  "commands/annotate/maskCommand.ts",
  "commands/annotate/textMaskCommand.ts",
  "commands/availability.ts",
  /**
   * ⚠ Holds no English: `describeProfileCheck` builds every line through `t` /
   * `tPlural` and the command echoes them from a loop variable — the shape
   * `tableCommands.ts` is listed for. Kept a function returning LINES because
   * S2's export will report through the same words.
   */
  "commands/cam/profileCheckCommand.ts",
  /**
   * ⚠ Holds no English, for `profileCheckCommand.ts`'s reason: every line is
   * built by `describeProfileExport` or `refused` through `t` / `tPlural`, and
   * echoed from a loop variable — plus the DXF writer's own already-translated
   * loss notes, echoed exactly as `saveFormats.ts` echoes them.
   */
  "commands/cam/profileOutCommand.ts",
  "commands/block/blockCommands.ts",
  "commands/block/blockEditCommands.ts",
  /**
   * ⚠ **Not a backlog item — a limit of the shape above.** BOUNDARY's only echo
   * is `ctx.echo(found.refusal)`, and that refusal is §7.6's own KEYED string,
   * built by `t()` inside `boundaryAtPoint`. The detector matches a `t(` in the
   * call's first argument and cannot follow a variable, so a file that hands on
   * somebody else's translated sentence looks identical to one that hard-codes
   * English. `commands/draw3d/pressPullCommand.ts` is on this list for exactly
   * the same reason and is exactly as migrated.
   */
  "commands/draw/boundaryCommand.ts",
  /**
   * ⚠ **Not a backlog item — the third instance of the limit recorded above.**
   * §5.14's REGION holds no English. Its unkeyed calls are
   * `ctx.echo(refusal ?? t("region.refuse.notClosed"), "error")` and
   * `ctx.echo(refusal, "error")`, where `refusal` is a catalogue string the loop
   * above already resolved through `t`. The detector reads the CALL's first
   * token, and this one is an identifier.
   */
  "commands/draw/regionCommand.ts",
  "commands/draw/tableCommands.ts",
  "commands/draw3d/alignCommands.ts",
  "commands/draw3d/booleanCommands.ts",
  "commands/draw3d/loftCommand.ts",
  "commands/draw3d/pressPullCommand.ts",
  "commands/draw3d/revolveCommand.ts",
  "commands/draw3d/solidEditCommand.ts",
  "commands/draw3d/sourceEditCommands.ts",
  "commands/draw3d/subobjectEdit.ts",
  "commands/draw3d/sweepCommand.ts",
  "commands/edit/undo.ts",
  /**
   * ⚠ **Not a backlog item — the same limit `regionCommand.ts` records above.**
   * HELP holds no English: every line it echoes is built by `t` inside
   * `describeLines`, `unknownCommandLine` or `overviewLines`. Its calls are
   * `ctx.echo(line)` over an array and `ctx.echo(unknownCommandLine(name),
   * "error")`, and **the detector reads the CALL's first token**, which is an
   * identifier in both. *Listed because over-listing is the safe direction — the
   * cost is a file that stays listed, not one wrongly reported done.*
   */
  "commands/help/helpReference.ts",
  "commands/file/convertCommands.ts",
  "commands/file/fileCommands.ts",
  "commands/file/importFormats.ts",
  /**
   * ⚠ **A MOVE, not new debt.** `readDwg.ts` was cut out of `importFormats.ts`
   * so OPEN and DWGIN share one reader, and the `for (const line of
   * outcome.report) ctx.echo(line)` loops travelled with it. The number of
   * unkeyed echoes in the build is unchanged; only their address is.
   * ⚠⚠ Which is worth saying because this list is a FLOOR that only shrinks,
   * and a floor that grows by one file for a refactor reads as a regression to
   * anyone counting entries rather than reading them. `importFormats.ts` stays
   * listed on its own account -- `stepRefusal` and others are still unkeyed
   * there.
   */
  "commands/file/readDwg.ts",
  /**
   * ⚠ **Holds NO English — listed for the detector's reason, not the
   * catalogue's** (2026-10-02). SYSPROPS echoes `systemPropertyLines(def)`, a
   * list of `t(…)` sentences built in one place so its test can read them
   * without a command; the call's first token is `line`, not `t(`. The
   * `pageSetupCommand.ts` shape in the table above, and kept rather than
   * contorted for the same reason.
   */
  "commands/file/systemCommands.ts",
  "commands/file/meshCommands.ts",
  "commands/file/saveFormats.ts",
  "commands/file/tabCommands.ts",
  "commands/file/templateCommands.ts",
  "commands/help/helpCommands.ts",
  "commands/inquiry/inquiryCommands.ts",
  "commands/layout/layoutCommands.ts",
  "commands/layout/pageSetupCommand.ts",
  "commands/layout/plotCommand.ts",
  /**
   * ⚠ PLOT's MODEL route (2026-10-06) — `plotCommand.ts`'s shape exactly: it
   * echoes `plotReport`'s keyed warnings, `planModelPlot`'s keyed refusal and
   * `writePlot`'s keyed result, each already a sentence by the time it arrives.
   */
  "commands/layout/modelPlotCommand.ts",
  "commands/layout/plotPreviewCommand.ts",
  "commands/layout/publishCommand.ts",
  "commands/modify/curveEditCommands.ts",
  "commands/modify/trimCommands.ts",
  "commands/session.ts",
  "commands/settings/aliasCommand.ts",
  "commands/settings/historyCommands.ts",
  "commands/settings/keybindCommand.ts",
  "commands/settings/limitsCommand.ts",
  "commands/settings/ribbonToolsCommand.ts",
  "commands/settings/templatesFolderCommand.ts",
  "commands/settings/toggleCommands.ts",
  "commands/settings/viewTransitionCommand.ts",
  "commands/settings/workingFolderCommand.ts",
  "commands/settings/workspaceCommand.ts",
  "commands/updates/updateCommands.ts",
  "commands/version/shareCommands.ts",
  "commands/version/versionCommands.ts",
  "commands/view/ucsCommand.ts",
  "commands/view/viewPreset.ts",
  "commands/xref/xrefCommands.ts",
  /**
   * ⚠⚠ **`ui/` ARRIVES ON AN INVENTORY, 2026-08-27 — five files, and it was on
   * NONE until the regex above was widened to `session.echo`.**
   *
   * The handoff calls `ui/` "469 strings in 46 files, on NO inventory, never
   * measured properly" and treats it as the last large surface. Part of the
   * reason it looked unmeasurable is here: a panel does not hold a command
   * CONTEXT, so it speaks through a held `session`, and every inventory in
   * this repository was anchored on `ctx.echo`. **`ui/` did not look clean —
   * it looked silent.**
   *
   * ⚠ `commands/file/closeCommand.ts` came with them and is the same shape.
   * ⚠ `commands/file/tabCommands.ts` and `ui/panels/FilterPanel.tsx` also call
   * `session.echo` and are NOT here: theirs already open with `t(`. The
   * widening added six files and no false positives, which is the check that
   * makes a widening safe rather than decorative.
   */
  "commands/file/closeCommand.ts",
  "ui/App.tsx",
  "ui/panels/BlocksPanel.tsx",
  "ui/panels/ViewsPanel.tsx",
  "ui/panels/XrefsPanel.tsx",
  // BIM workspace adapters forwarding dynamic refusal strings from ported `src/bim/{element,views}/**`:
  "bim/commands/bimContext.ts",
  "bim/loader.ts",
] as const;

/**
 * ⚠ Unkeyed unless the call OPENS with `t(` or `tPlural(`. See the header.
 *
 * ⚠⚠ **The whitespace lives INSIDE the lookahead, and the first version had it
 * outside.** `ctx\.echo\s*\(\s*(?!t\()` lets `\s*` backtrack to zero, so the
 * lookahead is tested against the NEWLINE of any multi-line call and trivially
 * succeeds — every keyed echo written across two lines read as unkeyed, and
 * those files could never leave the list. Caught the first time a file was
 * finished: filletCommands was fully keyed and still reported four calls.
 */
/**
 * ⚠⚠ **FIVE call forms, enumerated — and three of them were invisible until
 * 2026-08-27.** Counted rather than guessed:
 * `ctx.echo` 821 · `this.cb.onEcho` 46 · `session.echo` 18 · `doc.session.echo`
 * 3 · `this.echo` 2.
 *
 * `session.echo` is the SAME callback reached through a held session object
 * rather than a command context, and six of its eight files are `ui/` panels —
 * `ViewsPanel` says `` `Deleted view "${v.name}".` `` and `DrawingView` says
 * *"PAPER — back to the sheet."*, both in English in a French app. **No
 * inventory listed either**, so `ui/` looked like a surface that echoes
 * nothing.
 *
 * ⚠ `doc.session.echo` needs no alternative of its own — `\bsession\.echo`
 * matches inside it, because the `.` before `session` is a word boundary.
 * `this.echo` is `session.ts` calling itself, already listed for `onEcho`.
 *
 * ⚠⚠ This is the THIRD time this file has been widened and the third time the
 * reason was the same: **a detector scoped to a CALL FORM cannot see the code
 * that provides that form.** Widening is the safe direction — it can only add
 * files — but it is still re-measured rather than assumed: it listed exactly
 * the files below and no false positives.
 */
const UNKEYED_ECHO =
  /\b(?:ctx\.echo|ctx\.refuse|session\.echo|this\.echo|this\.cb\.onEcho)\s*\((?!\s*t\s*\(|\s*tPlural\s*\(|\s*\w+Message\s*\()/;

const stripComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

const walk = (dir: URL, base = ""): { path: string; text: string }[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? walk(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
        : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
          ? [{ path: `${base}${e.name}`, text: readFileSync(new URL(e.name, dir), "utf8") as string }]
          : [],
  );

describe("⚠⚠ the echo inventory — a FLOOR, and it only shrinks", () => {
  const holdingOne = () =>
    walk(new URL("../", import.meta.url))
      .filter((f) => UNKEYED_ECHO.test(stripComments(f.text)))
      .map((f) => f.path)
      .sort();

  it("covers something, so neither case below is vacuous", () => {
    // ⚠ 80 → 60 on 2026-08-26: `commands/file` took six files off and the
    //   remainder is exactly 80. This floor proves the DETECTOR still sees
    //   echoes, so it must fall as the list does — otherwise finishing the work
    //   fails the guard that measures the work.
    // ⚠ 60 → 50 on 2026-08-27: `commands/settings` took twelve files off in two
    //   batches and the remainder is 58. Measured, not guessed — and lowered by
    //   hand for the same reason the ceiling above it is.
    expect(holdingOne().length).toBeGreaterThan(50);
    // ⚠ And the matcher really does discriminate — a guard whose regex is wrong
    // reads exactly like a clean codebase.
    expect(UNKEYED_ECHO.test('ctx.echo(`${n} objects`)')).toBe(true);
    expect(UNKEYED_ECHO.test('ctx.echo(t("x.y"))')).toBe(false);
    // ⚠ The multi-line form, which the first version of the regex got wrong.
    expect(UNKEYED_ECHO.test('ctx.echo(\n      t("x.y", { a: 1 }),\n    )')).toBe(false);
    expect(UNKEYED_ECHO.test('ctx.echo(tPlural("x.y", n))')).toBe(false);
    // ⚠ A `…Message(` helper resolves the catalogue itself — see the header.
    expect(UNKEYED_ECHO.test('ctx.echo(filletMessage(r), "error")')).toBe(false);
  });

  it("⚠⚠ every file with an unkeyed echo is listed — a NEW one fails here", () => {
    const listed = new Set<string>(UNMIGRATED_ECHO_FILES);
    expect(
      holdingOne().filter((f) => !listed.has(f)),
      "these hold an unkeyed ctx.echo and are not in the inventory — key them, or add them",
    ).toEqual([]);
  });

  it("⚠ and every listed file still has one, so the list cannot rot", () => {
    const actual = new Set(holdingOne());
    expect(
      UNMIGRATED_ECHO_FILES.filter((f) => !actual.has(f)),
      "these are done — delete them from the inventory",
    ).toEqual([]);
  });
});
