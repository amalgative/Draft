/**
 * §8.2's INLINE PER-RUN TEXT FORMATTING — the model, and nothing that draws.
 *
 * ⚠⚠ **A RUN IS A RANGE, NOT A COPY OF THE TEXT.** `content` stays the
 * characters and the single source of truth; a run names `[from, to)` within it
 * and carries only formatting. **A run holding its own text could disagree with
 * `content` about what the drawing SAYS; a range can only disagree about where a
 * format starts** — so the worst failure is plain text where bold was meant,
 * rather than wrong words.
 *
 * ⚠ **Absent `runs` is EXACTLY today's behaviour.** A consumer that never asks
 * reads the same plain string it reads now, so widening the type cannot silently
 * change the meaning of a line that ignores it. That is the property that makes
 * this safe by construction rather than by audit.
 *
 * ## ⚠⚠ WHY THIS EXISTS, MEASURED RATHER THAN ASSUMED
 *
 * Over the corpus's 356 MTEXTs, `fileImport.echo.mtextFormatting` reported 97 losing
 * their formatting. **13 of those lose runs**; 84 carried only `\A1;`, which
 * aligns content within a line and is a no-op when nothing on the line differs
 * in vertical extent (`mtextFormattingCount.test.ts`). The 13 are the title
 * blocks and the NOT FOR CONSTRUCTION stamp — **3.7% of the text and close to
 * all of what anyone looks at.**
 *
 * The two codes that appear are exactly the two modelled here:
 * ```
 * \fCentury Gothic|b1|i0|c0|p34;   font, bold, italic
 * \H0.66667x;                      height RELATIVE to the entity's own
 * ```
 *
 * ## ⚠ THE CONSUMER CENSUS — read, not counted
 *
 * A grep for `.content` named 17 files and was **wrong in both directions**. The
 * union of three censuses — the type, the field, and `case "text"` — names 42,
 * most of which branch on the type for geometry and never touch the text. These
 * are the ones that must change, each verified by reading it:
 *
 * ```
 * textRenderer      draws a line in one fillText; must draw SEGMENTS and wrap
 *                   by measuring each run's own font
 * plotText          the same problem on the plot backend
 * plotGeometry      ⚠ CARRIES content into the plot primitive -- a field-name
 *                   grep classified this as unaffected; it is the doorway
 * plotPdf           needs a font resource per weight and slant
 * entity.ts         the headless bounds estimate; a height factor changes the box
 * textEdit          the in-place editor's box geometry, same reason
 * dxfImport         must PARSE where it currently strips
 * dxf export        must emit the codes, or owe a dxfExport.degraded.* sentence
 * InPlaceTextEditor must not silently drop runs across an edit
 * ```
 *
 * ⚠ And two the field grep got wrong the other way: `clipboard.ts`'s `content`
 * is the clipboard PAYLOAD and has nothing to do with text, and `textCommands`
 * measures the literal `"Abc123"` for a ghost preview.
 */

/**
 * One formatted range of a text entity's content.
 *
 * ⚠ Every field is a DELTA over the entity's resolved `TextStyle`, which already
 * carries `font`, `bold` and `italic` and already feeds `cssFont`. **So a run
 * introduces no new rendering concept** — the renderer's change is that it draws
 * a line in segments rather than in one call.
 */
export interface TextRun {
  /** First character of the run, inclusive. */
  readonly from: number;
  /** One past the last character, exclusive. */
  readonly to: number;
  readonly font?: string;
  readonly bold?: boolean;
  readonly italic?: boolean;
  /**
   * ⚠⚠ **This is also where a PER-ENTITY underline lives** — as a run spanning
   * `0..content.length`, not as a field on `TextEntity`.
   *
   * Ruled 2026-09-11: the properties bar has no text cursor and no character
   * selection, so the only range it can ever supply is the whole entity. An
   * entity-level field would be a **second representation of one fact**, and
   * would invent a precedence question — entity `underline: true` against a run
   * saying `false` over half the string — that runs already answer.
   *
   * ⚠ `normaliseRuns` merges per KEY rather than per run, so applying underline
   * over an imported italic keeps the italic; and `false` is a defined value, so
   * `isEmptyFormat` does not drop it and the toggle turns OFF as well as on.
   */
  readonly underline?: boolean;
  /**
   * Height as a MULTIPLE of the entity's own height, never an absolute.
   *
   * ⚠ Because that is what the file carries — `\H0.66667x` — and because an
   * absolute would stop tracking the entity when a drafter changes its height,
   * or when §8.8's annotation scale resizes it. **A factor survives both.**
   */
  readonly heightFactor?: number;
}

/** The formatting in force over one stretch of characters. */
export type RunFormat = Omit<TextRun, "from" | "to">;

/**
 * §8.2's FIELD — a span of `content` whose characters are GENERATED.
 *
 * ⚠⚠ **A field is PROVENANCE; a run is FORMATTING, and they are stored apart
 * for a reason that is not tidiness.** `normaliseRuns` merges adjacent runs with
 * equal formatting — **and two adjacent fields with identical formatting must
 * never merge into one field.** The run model's central operation is actively
 * wrong for fields, so a field in the run array would be corrupted by the very
 * function that keeps runs correct. *(Established with `ea`, 2026-09-07.)*
 *
 * ⚠⚠ **`content` holds the LAST EVALUATED text and stays the single source of
 * truth.** A field does not own its characters — it names a range and the
 * expression that produced them. **So the invariant survives: a field can
 * disagree with `content` only about WHEN it was last evaluated, never about
 * what the drawing SAYS**, and that disagreement is repaired by re-evaluating.
 *
 * ⚠ **The cache is the FORMAT's, not ours.** DXF stores the last evaluated text
 * beside the field code, and a design that made the expression authoritative
 * could not draw a file it cannot evaluate — a field naming a sheet-set
 * property Draft does not model would render as nothing rather than as what it
 * last said.
 */
export interface TextField {
  /** First character of the field, inclusive. */
  readonly from: number;
  /** One past the last character, exclusive. */
  readonly to: number;
  /**
   * What produces the text.
   *
   * ⚠ A closed union rather than a string, so a field kind Draft does not
   * understand is a compile error at every reader rather than a silent blank.
   */
  readonly kind: TextFieldKind;
}

/**
 * ⚠ The kinds, and the reason this is a union: §8.1's five length formats
 * shipped one door short because a `Record<string, T>` typed the half that
 * cannot be wrong. A union makes every consumer's switch exhaustive.
 */
export type TextFieldKind = "date" | "filename" | "sheetNumber" | "sheetName";

/**
 * Move runs and fields across a change to the text they describe.
 *
 * ⚠⚠ **THIS IS NOT `editText`, AND THE DIFFERENCE IS THE WHOLE POINT.**
 * `editText` maps runs by common prefix and suffix because a human edit arrives
 * with no record of what changed — it *derives* the span from string overlap.
 * **A caller who KNOWS the span must not use it**: routing a field
 * re-evaluation through that heuristic throws away exact knowledge and lets
 * incidental character overlap decide the answer. A sheet number going `9 -> 10`
 * shares no useful prefix or suffix, so run boundaries would be decided by
 * coincidence and `editText`'s `dropped` flag would fire **on a change the
 * drafter did not make and cannot see** — and a warning that fires on nothing
 * they did is one they learn to dismiss, which is how it stops being there for
 * the edit that really did lose their bold.
 *
 * ⚠ **ONE function owns BOTH arrays.** Two shift functions is how they drift,
 * and the drift is invisible: a field and its bold both look right until an edit
 * lands between them.
 *
 * ⚠ **The boundary rule is `editText`'s**, deliberately — a run starting at or
 * after the splice moves by the delta, and a run ending after it extends over
 * the new text. *Two different answers to "does this run cover the new
 * characters" is a bug a drafter will see and never be able to describe.*
 *
 * ⚠ **A spliced field needs no special case**, which was measured rather than
 * assumed — see the note at `outFields`. The rule produces the exact range for
 * the replaced field, for every splice, so there is nothing to pass.
 */
export function spliceRuns(
  runs: readonly TextRun[] | undefined,
  fields: readonly TextField[] | undefined,
  at: number,
  removed: number,
  inserted: number,
  newLength: number,
): { runs: TextRun[]; fields: TextField[] } {
  const delta = inserted - removed;
  const end = at + removed;
  /**
   * ⚠⚠ **TWO RULES, NOT ONE, AND THE ASYMMETRY IS `editText`'S.** It moves a run
   * with `from >= p ? from + delta : from` and `to > p ? to + delta : to` —
   * **`>=` for the start and `>` for the end** — so text inserted at a boundary
   * belongs to NEITHER the run that ends there nor the run that starts there.
   *
   * ⛔ This was ONE symmetric rule until a mutant flipping `<=` to `<` survived.
   * It looked equivalent and is not: for a pure INSERTION at a run's first
   * character, the symmetric form left `from` where it was, so **the run
   * swallowed the inserted text here and did not in `editText`.** That is
   * exactly the failure `ea` named — *two different answers to "does this run
   * cover the new characters", the same text formatted differently depending on
   * whether a human typed or a field re-evaluated.*
   *
   * ⚠ A survivor that looks equivalent is worth one more minute: this one was
   * a real disagreement wearing a no-op's clothes.
   */
  const moveFrom = (i: number): number =>
    i >= end ? i + delta : i <= at ? i : at;
  const moveTo = (i: number): number =>
    i <= at ? i : i >= end ? i + delta : at;

  const shifted = (runs ?? []).map((r) => ({
    ...r,
    from: moveFrom(r.from),
    to: moveTo(r.to),
  }));

  /**
   * ⚠⚠ **THE REPLACED FIELD NEEDS NO SPECIAL CASE, AND FINDING THAT OUT COST A
   * SURVIVING MUTANT.** `ea` asked for its new range to be EXACT rather than
   * rule-governed, and that was written — then a mutant replacing the exact
   * branch with the ordinary rule survived every test. **It is not a fixture
   * gap: the two are provably identical.** The replaced field's `from` IS `at`,
   * so `move` returns `at`; its `to` IS `end`, so `move` returns
   * `end + delta = at + inserted`. *The rule already produces the exact answer,
   * for every splice.* The branch is gone and the equivalence is pinned below.
   */
  const outFields = (fields ?? []).map((f) => ({
    ...f,
    from: moveFrom(f.from),
    to: moveTo(f.to),
  }));

  /**
   * ⚠⚠ **Clamped to the new length, because a splice must not be able to
   * produce `to > content.length`.** `isNormalised` REJECTS such a run and
   * `segmentsIn` CLIPS it silently — so the defect would survive the predicate
   * and vanish at the renderer, which is the worst combination available: no
   * test fails and the drawing is quietly wrong. *(ea, 2026-09-07.)*
   */
  return {
    runs: normaliseRuns(shifted, newLength),
    fields: outFields
      .map((f) => ({ ...f, from: Math.max(0, f.from), to: Math.min(newLength, f.to) }))
      // ⚠⚠ **ONE filter, not two.** An earlier version dropped empty fields
      // here AND inside the map above — and a mutant removing either survived,
      // because the other did the job. *Two guards with one purpose are a guard
      // that cannot be tested*, and the mutation is what said so.
      // ⚠ A field collapsed to nothing is GONE rather than empty: an empty field
      // renders nothing and cannot be re-evaluated back into existence, so
      // keeping it would be a silent deletion wearing a field's clothes.
      .filter((f) => f.to > f.from),
  };
}

/** A stretch of text and the formatting over it — what a renderer draws. */
export interface TextSegment {
  readonly text: string;
  readonly format: RunFormat;
}

const FORMAT_KEYS = ["font", "bold", "italic", "underline", "heightFactor"] as const;

/**
 * ⚠⚠⚠ **This list and `RunFormat` are two lists of the same length, and on
 * 2026-09-11 they stopped being.**
 *
 * `underline` was added to `TextRun` and the type compiled everywhere. This
 * array did not know about it, so `isEmptyFormat` called every underline-only
 * run EMPTY and `normaliseRuns` dropped them — the parser produced correct runs
 * and the store silently discarded them. **Nothing failed. The field simply did
 * not exist below this line.**
 *
 * The line below makes that a compile error instead: if a key of `RunFormat` is
 * missing from `FORMAT_KEYS`, `Exclude` is not `never` and this assignment does
 * not typecheck. **A hand-maintained list beside a type is a drift waiting to
 * happen; a hand-maintained list the compiler checks is not.**
 */
type UncoveredFormatKey = Exclude<keyof RunFormat, (typeof FORMAT_KEYS)[number]>;
const _everyFormatKeyIsCovered: UncoveredFormatKey extends never ? true : never = true;
void _everyFormatKeyIsCovered;

/** Does this run say anything? A run with no fields is not formatting. */
export function isEmptyFormat(f: RunFormat): boolean {
  return FORMAT_KEYS.every((k) => f[k] === undefined);
}

const sameFormat = (a: RunFormat, b: RunFormat): boolean =>
  FORMAT_KEYS.every((k) => a[k] === b[k]);

const formatOf = (r: TextRun): RunFormat => {
  const out: { -readonly [K in keyof RunFormat]: RunFormat[K] } = {};
  for (const k of FORMAT_KEYS) if (r[k] !== undefined) (out[k] as unknown) = r[k];
  return out;
};

/**
 * Put a list of runs into the one shape every consumer may assume:
 * **in order, non-overlapping, inside the text, and none of them empty.**
 *
 * ⚠⚠ **A LATER RUN WINS ON OVERLAP**, rather than the overlap being refused or
 * merged. A file can carry nested groups, an editor can apply bold over a range
 * that is already italic, and "the last thing said about this character" is the
 * rule both of those already follow. **Refusing would mean rejecting a drawing
 * the reference application opens; merging would invent a format nobody asked for.**
 *
 * ⚠ Runs outside the text are DROPPED rather than clamped to its end. A range
 * that no longer overlaps any character is not a formatting instruction about
 * this text; clamping it would paint the last character for reasons a drafter
 * could not see.
 */
export function normaliseRuns(runs: readonly TextRun[], length: number): TextRun[] {
  if (length <= 0) return [];
  // Later wins, so paint them in order into a per-character format.
  const at: (RunFormat | null)[] = new Array<RunFormat | null>(length).fill(null);
  for (const r of runs) {
    const f = formatOf(r);
    if (isEmptyFormat(f)) continue;
    const from = Math.max(0, Math.floor(r.from));
    const to = Math.min(length, Math.floor(r.to));
    for (let i = from; i < to; i++) at[i] = { ...(at[i] ?? {}), ...f };
  }
  // Then read back the maximal stretches, which merges adjacent equals for free.
  const out: TextRun[] = [];
  let i = 0;
  while (i < length) {
    const f = at[i];
    if (f === null) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < length && at[j] !== null && sameFormat(at[j] as RunFormat, f)) j++;
    out.push({ from: i, to: j, ...f });
    i = j;
  }
  return out;
}

/**
 * Are these runs already in the shape `normaliseRuns` produces?
 *
 * ⚠⚠ **O(runs), and it exists for the FRAME PATH.** `segmentsIn` is called once
 * per LINE by every renderer, and normalising paints per character — so a
 * hundred-line text would re-paint its whole length a hundred times, every
 * frame. Checking is linear in the number of runs and skips all of it.
 *
 * ⚠ The robust path is kept rather than replaced by an assumption: runs arrive
 * from FILES, and a renderer that trusted them would draw a drawing wrong
 * because a third-party writer emitted an overlap. **Cheap when they are clean,
 * correct when they are not.**
 *
 * ⚠ Recorded honestly: the `r.to > length` clause's mutant SURVIVES, because
 * `segmentsIn` clips every segment to the content length regardless, so an
 * overhanging run cannot change an answer through the only caller today. It is
 * kept because this predicate claims to mean *"already in the shape
 * `normaliseRuns` produces"*, and an overhanging run is not — **a future caller
 * trusting the name would be trusting something the code no longer checked.**
 */
function isNormalised(runs: readonly TextRun[], length: number): boolean {
  let last = 0;
  for (const r of runs) {
    if (!Number.isInteger(r.from) || !Number.isInteger(r.to)) return false;
    if (r.from < last || r.to <= r.from || r.to > length) return false;
    if (isEmptyFormat(r)) return false;
    last = r.to;
  }
  return true;
}

/**
 * The characters in `[from, to)` split into segments by their formatting.
 *
 * ⚠ Covers the range EXACTLY and in order, including the unformatted gaps, so a
 * renderer can walk the result and advance its pen without also consulting
 * `content` — **two ways of deciding what to draw is how a segment gets drawn
 * twice or skipped.**
 *
 * ⚠⚠ Takes a range because renderers work a LINE at a time: they split on `\n`
 * first, then ask what formatting covers that line. Handing them the whole text
 * would make every one of them do the clipping, differently.
 */
export function segmentsIn(
  content: string,
  runs: readonly TextRun[] | undefined,
  from = 0,
  to = content.length,
): TextSegment[] {
  const lo = Math.max(0, Math.min(from, content.length));
  const hi = Math.max(lo, Math.min(to, content.length));
  if (hi === lo) return [];
  const all = runs ?? [];
  const clean = isNormalised(all, content.length)
    ? (all as TextRun[])
    : normaliseRuns(all, content.length);
  const ordered = clean.filter((r) => r.to > lo && r.from < hi);
  if (!ordered.length) return [{ text: content.slice(lo, hi), format: {} }];

  const out: TextSegment[] = [];
  let cursor = lo;
  for (const r of ordered) {
    const start = Math.max(r.from, lo);
    const end = Math.min(r.to, hi);
    if (start > cursor) out.push({ text: content.slice(cursor, start), format: {} });
    out.push({ text: content.slice(start, end), format: formatOf(r) });
    cursor = end;
  }
  if (cursor < hi) out.push({ text: content.slice(cursor, hi), format: {} });
  return out;
}

/** Does this text carry any formatting at all? */
export const hasRuns = (runs: readonly TextRun[] | undefined): boolean =>
  runs !== undefined && runs.length > 0;
