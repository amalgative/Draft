import { spliceRuns, type TextField, type TextFieldKind, type TextRun } from "./textRuns";

/**
 * §8.2's FIELDS, evaluated — the values, and nothing that stores or draws them.
 *
 * ⚠⚠ **A FIELD'S TEXT IS PART OF THE DRAWING, so it must not depend on the
 * machine that opens it.** A date rendered through `toLocaleDateString` reads
 * `07/09/2026` for the drafter and `09/07/2026` for the recipient — *the same
 * drawing saying two different dates*, and the printed sheets disagree with no
 * edit between them. **Draft renders `YYYY-MM-DD` for everyone.**
 *
 * ⚠ That is a CONVENTION and it is stated as one: the reference application's own
 * date field carries a format argument, which Draft does not model in this slice. **A
 * drafter who wants `7 September 2026` cannot have it yet**, and saying so here
 * is what stops the next reader assuming the format was considered and rejected.
 *
 * ⚠ Contrast `licensing/core/text.ts`, which DOES use `toLocaleDateString` with
 * an explicit locale — correctly, because a licence notice is read by the person
 * at the keyboard and never travels.
 */

/**
 * What a field resolves against.
 *
 * ⚠⚠ **Everything is passed in, including the clock.** `versionLog.ts` takes
 * `now = Date.now()` as a defaulted parameter for the same reason: a function
 * that reads the wall clock cannot be tested for what it renders on a Tuesday.
 */
export interface FieldContext {
  /** The moment the field is evaluated. */
  readonly now: Date;
  /** The file the drawing was read from or last written to, or null if unsaved. */
  readonly filePath: string | null;
  /** The sheet the field is on, or null in model space. */
  readonly sheetName: string | null;
  /** The sheet's position among the layouts, 1-based, or null in model space. */
  readonly sheetNumber: number | null;
}

/**
 * ⚠⚠ **WHAT AN UNRESOLVABLE FIELD SHOWS, and blank is the wrong answer.**
 *
 * A field on a drawing that has never been saved has no filename; one in model
 * space has no sheet number. **Rendering nothing makes the text silently
 * shorter and gives the drafter no way to tell a field from a typo** — and on a
 * title block it reads as a blank a plotter would print.
 *
 * ⚠ A visible marker is the conventional answer and it is the right shape whatever
 * the exact characters are: *a field that cannot answer says so where it stands.*
 * **Provenance: the conventional CAD format, NOT verified against the reference
 * application** — the same labelling §8.1's scientific format carries, and one
 * character to correct.
 */
export const UNRESOLVED = "####";

/**
 * A field's text, right now.
 *
 * ⚠ Exhaustive over `TextFieldKind` with no `default:`, so a new kind is a
 * compile error here rather than a silent `UNRESOLVED`. **A default clause would
 * make an unimplemented field indistinguishable from an unresolvable one**, and
 * those want opposite responses: one is a bug, the other is a drawing.
 */
export function evaluateField(kind: TextFieldKind, ctx: FieldContext): string {
  switch (kind) {
    case "date":
      // ⚠ Padded by hand rather than sliced off `toISOString`, which converts to
      // UTC first: a drafter in New Zealand saving at 09:00 would get
      // yesterday's date on their own title block.
      return `${ctx.now.getFullYear()}-${pad(ctx.now.getMonth() + 1)}-${pad(ctx.now.getDate())}`;

    case "filename": {
      if (ctx.filePath === null) return UNRESOLVED;
      // ⚠ The basename, and BOTH separators: a drawing saved on Windows and
      // opened here carries backslashes, and splitting on the platform's
      // separator alone would render the whole path as a filename.
      const base = ctx.filePath.split(/[/\\]/).pop() ?? "";
      return base === "" ? UNRESOLVED : base;
    }

    case "sheetName":
      // ⚠ An empty name is not a missing one — a drafter may have cleared it —
      // but it renders as nothing, which is what UNRESOLVED exists to prevent.
      return ctx.sheetName === null || ctx.sheetName === "" ? UNRESOLVED : ctx.sheetName;

    case "sheetNumber":
      return ctx.sheetNumber === null ? UNRESOLVED : String(ctx.sheetNumber);
  }
}

const pad = (n: number): string => String(n).padStart(2, "0");

/**
 * ⚠⚠ **WHICH FIELDS UPDATE WITHOUT BEING ASKED — and DATE is not one of them.**
 *
 * The rule (decided 2026-09-07, relayed by the PM): **on OPEN and on explicit
 * `UPDATEFIELD`, and nothing else.** Not on save, not on plot, not on package.
 *
 * ⚠⚠ **The reason is that a drawing must not change between being checked and
 * being printed.** *If PLOT re-evaluated and the screen did not, that divergence
 * would be guaranteed rather than possible* — the drafter approves one drawing
 * and sends another. **Nothing auto-updating in between means what a drafter
 * SEES is what PRINTS, always.**
 *
 * ⚠ It also closes the packaging seam without a hook: **a stale field cannot be
 * packaged if nothing has gone stale since the drafter last looked.** *A
 * `PACKAGE` hook that silently re-evaluated would put a value in the archive
 * that the drafter never saw on screen — the same defect, exported.*
 *
 * ⚠⚠ **DATE is excluded, and the reference application excludes it too**: `FIELDEVAL`
 * drives the other kinds and the date field is updated only by `UPDATEFIELD`. **The most
 * obvious field of the set is the one they exempt, which says they met this
 * hazard and answered it the same way.**
 *
 * ⛔ **THE COST, stated because somebody will read it as a bug:** a date placed
 * today still says today next month, until `UPDATEFIELD`. *That is what a title
 * block's "drawn on" date actually wants* — a sheet that silently re-dates
 * itself every time it is opened is telling the recipient something false about
 * when the work was done.
 */
export const AUTOMATIC_KINDS: ReadonlySet<TextFieldKind> = new Set<TextFieldKind>([
  "filename",
  "sheetName",
  "sheetNumber",
]);

/**
 * Re-evaluate every field on a text entity, and carry its formatting across.
 *
 * ⚠⚠ **THE SPLICE IS `spliceRuns`, NOT `editText`, and that is the whole reason
 * `spliceRuns` exists.** A re-evaluation knows exactly which span changed and
 * what it became; `editText` derives the span from common prefix and suffix
 * because a human edit arrives with no record of what changed. **Routing this
 * through it would let incidental character overlap decide the formatting, and
 * would fire its `dropped` warning on a change the drafter did not make and
 * cannot see** — which is the warning that teaches a drafter to ignore all the
 * others.
 *
 * ⚠ **Fields are spliced from the END backwards.** Each splice shifts every
 * offset after it, so working forwards would invalidate the ranges of the fields
 * not yet visited — *the classic, and the reason is worth stating rather than
 * discovering.*
 *
 * ⚠ Returns the SAME object when nothing changed, so a caller can skip an undo
 * step without comparing strings. **A field re-evaluating to what it already
 * said must not mark a drawing modified**, or opening a file would dirty it.
 */
export function refreshFields<T extends TextEntityLike>(
  e: T,
  ctx: FieldContext,
  only?: ReadonlySet<TextFieldKind>,
): T {
  if (!e.fields || e.fields.length === 0) return e;

  let content = e.content;
  let runs = e.runs;
  let fields = e.fields;
  let changed = false;

  // ⚠ A copy sorted by position, because the caller's order is not ours to
  // assume and the backwards walk depends on it.
  const order = [...e.fields].sort((a, b) => b.from - a.from);
  for (const f of order) {
    // ⚠ A field outside `only` is left exactly as it is — its cached text stays
    // in `content` and its range does not move, so an automatic pass over a
    // drawing full of dates changes nothing at all.
    if (only && !only.has(f.kind)) continue;
    const value = evaluateField(f.kind, ctx);
    const was = content.slice(f.from, f.to);
    if (was === value) continue;

    /**
     * ⚠⚠ **`f`'s own range, and the backwards walk is what makes that safe.**
     * This looked the field up in the live array first, on the reasoning that an
     * earlier splice may have moved it — **and a mutant replacing that lookup
     * with `f` survived every test, because it is dead code.** Splices run from
     * the highest offset down, so when a field is reached no splice has touched
     * a position below it. *The lookup could not have returned anything else.*
     *
     * ⚠ Removed rather than kept as belt-and-braces: unfalsifiable code is what
     * the surviving mutant was telling me about, and the ordering above is what
     * actually guarantees this.
     */
    content = content.slice(0, f.from) + value + content.slice(f.to);
    const spliced = spliceRuns(runs, fields, f.from, f.to - f.from, value.length, content.length);
    runs = spliced.runs;
    fields = spliced.fields;
    changed = true;
  }

  return changed ? { ...e, content, runs, fields } : e;
}

/**
 * ⚠ The shape `refreshFields` needs, rather than `TextEntity` itself — this
 * module knows about text and nothing about entities, and importing the entity
 * union here would make `entity.ts` and this file import each other.
 */
export interface TextEntityLike {
  readonly content: string;
  readonly runs?: TextRun[];
  readonly fields?: TextField[];
}
