import { describe, expect, it } from "vitest";

/**
 * ⚠⚠ **A LAYOUT'S FIELDS ARE WRITTEN THROUGH THE HISTORY ENGINE, OR NOT AT ALL.**
 *
 * Three of them were found outside undo in a single day (2026-08-12):
 *
 * | field | written straight by | what U could not take back |
 * |---|---|---|
 * | `paper` | `PAGESETUP` | a sheet re-sized from ARCH-D to ARCH-A |
 * | `plotStyleTable` | `PLOTSTYLE` | every colour and weight on the paper |
 * | `pageSetup`, `settings` | the plot dialog | how a sheet issues |
 *
 * ⚠⚠ **The third was written by the session that fixed the first two**, which
 * is the whole argument for this file. `SetLayoutPaperCommand` had existed all
 * along, complete and unused; nothing sweeps for the call that was never made,
 * and a reviewer reading `layout.pageSetup = name` sees an assignment rather
 * than an absence. So the assignment itself is what is checked.
 *
 * ⚠ **A source scan is blunt and that is the point.** It cannot know whether a
 * write is legitimate, so every legitimate one is NAMED below with its reason —
 * which makes the list itself the record of where a layout may be written
 * without undo, and makes adding to that list a decision somebody takes on
 * purpose.
 */

/** Every source file, read through Vite rather than `node:fs`. */
const SOURCES: Record<string, string> = import.meta.glob(["./**/*.ts", "./**/*.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The fields a layout carries that an edit must be able to take back. */
const GUARDED = ["paper", "plotStyleTable", "pageSetup", "settings", "name"];

/**
 * Where a layout MAY be written directly, and why.
 *
 * ⚠ Each of these is a place where there is nothing to undo TO — a drawing
 * being built from a file, or being poured into a live instance. Undo starts
 * after the drawing exists.
 */
const ALLOWED: { file: string; because: string }[] = [
  { file: "engine/scene/drawing.ts", because: "the mutators themselves, and adoptFrom, which builds" },
  { file: "engine/commands/layoutCommands.ts", because: "the undoable commands" },
  { file: "io/amdr.ts", because: "reading a file — there is no earlier state to undo to" },
  { file: "commands/file/shippedTemplates.ts", because: "writing a template before anyone opens it" },
  /**
   * ⚠ A TEST FIXTURE, not product code: `populated()` builds the drawing every
   * OPEN and crash-RESTORE field test starts from. It lived inside
   * `openCarriesEveryField.test.ts`, where this sweep never looked; it moved to
   * `testing/` so the restore test (§13.3) measures with the same fixture, and
   * the sweep reads `testing/` because only `.test.` files are skipped.
   */
  { file: "testing/drawingFields.ts", because: "a test fixture building a drawing no drafter ever had" },
  /**
   * ⚠⚠ **A FALSE POSITIVE, AND LISTED RATHER THAN RENAMED AWAY.** The sweep
   * matches `l.name =` on a variable called `l`, and this file's `l` is a
   * **3DM** `Layer` being built for an openNURBS archive — not a Draft layout,
   * not in the drawing, and gone as soon as the bytes are written. There is no
   * history for it to route through because it never enters the document.
   *
   * ⚠ Renaming the variable would silence the guard without recording why, and
   * the next writer to use `l` would meet the same failure with no explanation
   * waiting for them. An entry here costs one line and answers the question.
   */
  { file: "io/threeDmExport.ts", because: "`l` is a 3DM layer bound for a file, not a Draft layout" },
  /**
   * ⚠ A MODEL-SPACE PLOT's `ModelSheet` (added 2026-10-06): a transient sheet
   * built for one plot and never added to the drawing — its settings are the
   * plot dialog's answers of the moment. There is no document state to undo.
   */
  { file: "engine/export/modelPlot.ts", because: "builds a transient ModelSheet that never enters the drawing" },
  { file: "bim/ui/BimSheetComposerModal.tsx", because: "writes BIM Sheet model records (not Draft Layouts) directly on the ElementModel" },
];

function sources(): [string, string][] {
  return Object.entries(SOURCES)
    .map(([path, text]) => [path.replace(/^\.\//, ""), text] as [string, string])
    .filter(([name]) => !name.includes(".test."));
}

describe("a layout's fields are written through undo", () => {
  it("⚠ the sweep is actually reading something", () => {
    // The vacuity guard every sweep in this repo needs: a glob that matched
    // nothing would make the test below pass by finding no files at all.
    const files = sources();
    expect(files.length, "no files scanned").toBeGreaterThan(100);
    expect(
      files.some(([n]) => n === "engine/scene/drawing.ts"),
      "the drawing itself was not scanned",
    ).toBe(true);
  });

  it("⚠ the allowed list names files that exist", () => {
    // An allowance for a file that has been renamed is an allowance covering
    // nothing, and it would hide the next write silently.
    const names = new Set(sources().map(([n]) => n));
    for (const { file } of ALLOWED) {
      expect(names.has(file), `${file} is allowed to write a layout, and does not exist`).toBe(true);
    }
  });

  it("⚠⚠ nothing else assigns one directly", () => {
    const pattern = new RegExp(`\\b(?:layout|sheet|made|l)\\.(${GUARDED.join("|")})\\s*=[^=]`, "g");
    const offenders: string[] = [];
    for (const [name, text] of sources()) {
      if (ALLOWED.some((a) => a.file === name)) continue;
      for (const hit of text.matchAll(pattern)) {
        // The line, so a failure names what to change rather than only where.
        const line = text.slice(0, hit.index).split("\n").length;
        offenders.push(`${name}:${line} — ${hit[0].trim()}`);
      }
    }
    expect(
      offenders,
      "a layout field is being written outside the history engine. Route it through a command in " +
        "`engine/commands/layoutCommands.ts` — or, if there is genuinely nothing to undo to, add the " +
        "file to ALLOWED above WITH ITS REASON",
    ).toEqual([]);
  });
});
