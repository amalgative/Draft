import { makePolyline, makeText, type Entity, type EntityId } from "../engine/scene/entity";
import type { Point } from "../engine/geometry/vec";
import type { Bounds } from "../engine/viewport/camera";

/**
 * PDF import — geometry (spec.md §13.2).
 *
 * ⚠⚠ **A LINE IN A CONTENT STREAM IS PAINT, NOT AN OBJECT**, and that governs
 * everything here. A PDF arrives complete and as the wrong KIND of thing: every
 * stroke lands in the right place and none of them is an entity anyone can edit
 * as what it was. No layers, no blocks, no entity identity, no dimensions, no
 * named linetypes. §13.2 carries the full account; this module implements it.
 *
 * ## Scoped from the real sets, not from the format
 *
 * Two real construction sets were counted, every path opcode in every page,
 * through the decoder below rather than by grepping the raw streams:
 *
 *                              pages    moveTo     lineTo   closePath   curveTo
 *     sample architectural set    21  1,088,500  4,658,292     46,847       311
 *     Sample_Bid_Set_Drawings     86  1,664,473  4,386,723    179,162    36,349
 *
 * **`m`, `l`, `h` and the paint operators are 99.99% and 99.4% of the two.**
 * ⚠⚠ TWO figures in an earlier raw-stream census by this module's author were
 * wrong and are corrected here: the architectural set was recorded as carrying ZERO
 * curves and carries **311**, and the bid set was recorded as **168 pages** and has
 * **86**. Both conclusions survive — curves barely exist, the bid set is the big set —
 * but two errors from one grep is the argument itself: **only the decoder
 * counting its own input is worth quoting**, and a raw-stream census is a guess
 * with a number attached.
 *
 * That is the opposite of the DWG answer, where a fit-point-only spline path
 * would have approximated 10,178 curves of 10,194.
 *
 * ## ⚠⚠ CLIPPING IS HANDLED FROM THE FIRST VERSION, AND THE REASON IS NOT COVERAGE
 *
 * Every other operator here is geometry that SHOULD arrive. A clip path is
 * different: it is geometry the file contains and the drawing **does not show**.
 * A reader that ignores `W`/`W*` therefore imports **more than the drawing has**
 * — phantom linework the drafter never saw, in a file they will trust because it
 * came from their own bid set.
 *
 * ⚠ §13.2's first three channels have nowhere to put that. `unsupported`,
 * `skipped` and `approximated` all describe something that did NOT arrive; this
 * is something arriving that should not have. **It is `overdrawn`, §13.2's
 * fourth channel — which exists because this reader and `svgImport.ts` both
 * needed it**, and which this module reported as two bare counts of its own
 * until the channel was written.
 *
 * **Measured through this reader: 6,840 clips in the sample bid set and 6 in
 * the architectural set.** ⚠ An earlier raw-stream census said 6,615 for the bid set — the
 * third figure from that census to be wrong, after `c` ZERO against 311 and 168
 * pages against 86. The count still understates the effect: one `W` governs
 * everything drawn until its matching `Q`, so a handful can hide a viewport's
 * worth.
 *
 * ## ⚠⚠ TEXT ARRIVES AS TEXT — AND IN FOUR OF THE SIX REAL PDFs THERE IS NONE
 *
 * A string rendered as outlined glyphs is not text. It cannot be searched,
 * edited, restyled or read aloud, and a drafter who imports a title block wants
 * the sheet number as a string rather than as several hundred line segments that
 * happen to look like one. So `getTextContent` is asked first and its strings
 * become `TEXT` entities; outlines are what is left when that returns nothing.
 *
 * ⚠⚠ **AND THAT IS THE MAJORITY CASE HERE.** Every PDF in the real set was counted:
 *
 *     sample architectural set   21 pp        0 strings   fully outlined
 *     BB_dashes / BB_test / BB_tools  4 pp each   0 strings   fully outlined
 *     Sample_Bid_Set_Drawings    86 pp   46,404 strings  (15,227 of them blank)
 *     sample.pdf                 10 pp       53 strings
 *
 * **Four of six carry no recoverable text at all.** Their lettering was outlined
 * by whatever wrote the file, and nothing downstream can undo that — the glyphs
 * are linework and there is no record they were ever anything else.
 *
 * ⚠ So `outlinedPages` counts PAGES, not strings, and that is not a rounding:
 * **a string that was outlined leaves nothing to count.** The number says "this
 * page's lettering is gone", which is the honest limit of what can be known.
 * ⚠⚠ §13.2 has no channel for it — the text did not fail to arrive, it arrived
 * as the wrong KIND of thing, and the source did paint those glyphs, so it is
 * not `overdrawn` either. **`/Rotate` is in the same position**: 21 sheets
 * imported on their side is neither a loss nor something extra.
 *
 * ⚠ Of the four gaps this reader found, one became a channel and two did not.
 * That is worth leaving written down: `overdrawn` was added because TWO readers
 * needed it, and a gap one reader hits is a defect rather than a vocabulary
 * problem.
 *
 * ## ⚠⚠ `/Rotate` IS APPLIED, AND EVERY PAGE OF THE REAL SET NEEDS IT
 *
 * All 21 pages of the `sample architectural set` carry `/Rotate 270`, and their
 * MediaBox is **portrait 1728×2592** — the sheets are landscape only because the
 * viewer turns them. A reader that took raw user space would import the whole
 * set **on its side**, at the right size, with every line in a plausible place.
 * Nothing would look broken; it would just be wrong by ninety degrees.
 *
 * ⚠ That is the same shape as clipping: not a loss, not an approximation, no
 * channel to report it in — the drawing arrives complete and not as what the
 * drafter was looking at. So the page's rotation is composed into the CTM before
 * anything else, and `pdfPageRotation` in `pdfImport.test.ts` checks the result
 * against **pdf.js's own viewport transform**, which is derived independently.
 *
 * ## ⚠ The coordinate system does NOT flip
 *
 * PDF user space is y-up with the origin at the bottom left, and §1.1's is y-up
 * too — so unlike `svgImport.ts`, which mirrors the whole document about its
 * viewBox, **there is no flip here.** The page's own `cm` transforms are honoured
 * and nothing else is applied. Stated because the SVG importer's y-flip is the
 * first thing a reader of that file remembers, and applying it here would put
 * every drawing upside down.
 */

/** A 2×3 affine, PDF's `cm` order: [a b c d e f]. */
type Mat = readonly [number, number, number, number, number, number];

/** `m` then `n` — `n` applied after `m`, which is PDF's `cm` composition. */
function compose(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

const apply = (m: Mat, x: number, y: number): Point => ({
  x: m[0] * x + m[2] * y + m[4],
  y: m[1] * x + m[3] * y + m[5],
});

/**
 * The causes this reader can report in `overdrawn`, in the words a drafter reads.
 *
 * ⚠ Exported so a test can pin them.
 *
 * ⛔⛔ **THIS BLOCK USED TO CLAIM THE VOCABULARY WAS SHARED WITH `svgImport.ts`,
 * AND THAT RENAMING ONE WOULD SPLIT IT. The two sets share no word.** PDF says
 * `clip`; the SVG side says `clip-path (unresolved)`, `clip-path (shape)` and so
 * on, and `mask` was a bare literal in no constant at all. **The split the note
 * guarded against had already happened, and both tests passed — because they
 * pinned two vocabularies that were meant to be one.**
 *
 * ⚠ What is true now is narrower and checkable: `overdrawnVocabulary.test.ts`
 * holds the whole vocabulary across every reader in one place, and **fails if
 * any of them reports a cause through a word outside it.** The words still
 * differ where the causes differ — that is deliberate, `clip` and `clip-path
 * (shape)` are not the same thing — but none of them can drift unseen.
 */
export const PDF_OVERDRAWN_CAUSES = ["clip", "not painted"] as const;

export interface PdfImportResult {
  entities: Entity[];
  /** Page count read, so a caller can say what it took. */
  pages: number;
  /** §13.2's first channel: what Draft cannot represent, by name. */
  unsupported: Map<string, number>;
  /** §13.2's second channel: a record that could not be read. */
  skipped: Map<string, number>;
  /** §13.2's third channel: geometry that arrived approximated. */
  approximated: number;
  /**
   * ⚠⚠ **§13.2's FOURTH CHANNEL: Draft drew what the source does not show.**
   *
   * The other three describe something that failed to arrive; this is the
   * opposite, and it is the harder one for a drafter to notice — a missing
   * entity is an absence someone eventually looks for, while **extra geometry
   * looks like the drawing**: plausible linework, in a plausible place, on a
   * sheet nobody has seen the original of.
   *
   * ⚠ This module carried the same information as two bare counts named
   * `clipped` and `notPainted`, invented before §13.2 had the channel. **A
   * vocabulary that differs by importer is a vocabulary the drafter learns
   * twice**, so both now report here and `svgImport.ts` reports to a field of
   * the same name.
   *
   * ⚠ **Keyed by CAUSE, which is what keeps the old distinction.** The two are
   * the same error running the same way and they are not the same problem:
   *
   * - `clip` — a `W`/`W*` the reader does not apply, so geometry the page cut
   *   away arrives whole. **6,840 in the sample bid set.**
   * - `not painted` — a path painted with `n`, which paints nothing at all.
   *   Construction geometry the page never showed.
   *
   * A drafter told "3 overdrawn" can do nothing; told "3 clips ignored" they can
   * go and look at the three places.
   */
  overdrawn: Map<string, number>;
  /** Strings that arrived as `TEXT` entities rather than as linework. */
  textEntities: number;
  /**
   * ⚠ Pages that drew geometry and yielded **no text at all** — their lettering
   * was outlined before the file was written.
   *
   * Counted per page because an outlined string leaves nothing to count: it is
   * indistinguishable from the linework beside it, and this module cannot claim
   * otherwise. Four of the six real PDFs are wholly in this state.
   */
  outlinedPages: number;
}

/**
 * ⚠⚠ **pdf.js's PACKED PATH ENCODING, WHICH IS INTERNAL AND UNEXPORTED.**
 *
 * `constructPath` carries its path as a flat run of `[opcode, ...coords]`, and
 * the opcodes come from a `DrawOPS` constant that **is not in the published
 * types** — `pdfjs-dist/types` does not name it. So these five numbers are read
 * off the shipped build and could change in any release without a type error.
 *
 * ⚠ `pdfImport.test.ts` exists for exactly that: it builds PDFs with `pdf-lib`
 * — a different implementation by different authors — from coordinates written
 * literally in that file, and fails if the decode stops recovering them.
 * **Without it a renumbering would turn every `moveTo` into a `lineTo` and the
 * import would still succeed**, producing a drawing joined to itself; the test
 * named *two `m`s in one path are TWO polylines* is that exact case.
 */
const DRAW_MOVE_TO = 0;
const DRAW_LINE_TO = 1;
const DRAW_CURVE_TO = 2;
const DRAW_QUADRATIC_TO = 3;
const DRAW_CLOSE_PATH = 4;

/** How many coordinates follow each opcode. */
const ARITY: Record<number, number> = {
  [DRAW_MOVE_TO]: 2,
  [DRAW_LINE_TO]: 2,
  [DRAW_CURVE_TO]: 6,
  [DRAW_QUADRATIC_TO]: 4,
  [DRAW_CLOSE_PATH]: 0,
};

/** One subpath in PDF user space, before the CTM is applied. */
interface SubPath {
  points: Point[];
  closed: boolean;
  /** Set when a curve was flattened into this run. */
  approximated: boolean;
}

/**
 * Decode one `constructPath` payload into subpaths.
 *
 * ⚠ Curves are FLATTENED, and counted. §5.8 could hold a bézier exactly — the
 * SVG importer preserves them — but a PDF curve arrives as paint with no
 * identity, and the census says it is 0.57% of one set and 0.005% of the other.
 * Flattening a rounding is honest; **flattening 41% of a drawing would not have
 * been**, which is why the DWG reader takes the opposite decision.
 */
function decodePath(packed: ArrayLike<number>, segments: number): SubPath[] {
  const out: SubPath[] = [];
  let run: SubPath | undefined;
  let cx = 0;
  let cy = 0;
  const start = (x: number, y: number) => {
    run = { points: [{ x, y }], closed: false, approximated: false };
    out.push(run);
    cx = x;
    cy = y;
  };
  for (let i = 0; i < packed.length; ) {
    const op = packed[i]!;
    const arity = ARITY[op];
    if (arity === undefined) break; // an opcode this build does not use
    const a = Array.from({ length: arity }, (_, k) => packed[i + 1 + k]!);
    i += 1 + arity;
    switch (op) {
      case DRAW_MOVE_TO:
        start(a[0]!, a[1]!);
        break;
      case DRAW_LINE_TO:
        if (!run) start(cx, cy);
        run!.points.push({ x: a[0]!, y: a[1]! });
        cx = a[0]!;
        cy = a[1]!;
        break;
      case DRAW_CURVE_TO:
      case DRAW_QUADRATIC_TO: {
        if (!run) start(cx, cy);
        const cubic =
          op === DRAW_CURVE_TO
            ? ([a[0]!, a[1]!, a[2]!, a[3]!, a[4]!, a[5]!] as const)
            : // A quadratic IS a cubic, controls two thirds of the way out.
              ([
                cx + (2 / 3) * (a[0]! - cx),
                cy + (2 / 3) * (a[1]! - cy),
                a[2]! + (2 / 3) * (a[0]! - a[2]!),
                a[3]! + (2 / 3) * (a[1]! - a[3]!),
                a[2]!,
                a[3]!,
              ] as const);
        for (let s = 1; s <= segments; s++) {
          const t = s / segments;
          const u = 1 - t;
          run!.points.push({
            x: u * u * u * cx + 3 * u * u * t * cubic[0] + 3 * u * t * t * cubic[2] + t * t * t * cubic[4],
            y: u * u * u * cy + 3 * u * u * t * cubic[1] + 3 * u * t * t * cubic[3] + t * t * t * cubic[5],
          });
        }
        run!.approximated = true;
        cx = cubic[4];
        cy = cubic[5];
        break;
      }
      case DRAW_CLOSE_PATH:
        if (run !== undefined) run.closed = true;
        break;
    }
  }
  return out.filter((s) => s.points.length >= 2);
}

/**
 * The page's own frame: `/Rotate` applied clockwise, MediaBox origin moved to 0,0.
 *
 * ⚠ Y-UP THROUGHOUT. `getViewport().transform` does the same job but lands in
 * device space with y pointing down, which is the browser's convention and not
 * §1.1's. The test compares the two by flipping one, rather than by trusting
 * either.
 */
function pageFrame(view: readonly number[], rotate: number): Mat {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = view;
  const w = x1 - x0;
  const h = y1 - y0;
  // `/Rotate` may be any multiple of 90, signed. Normalise before switching.
  switch ((((rotate / 90) | 0) % 4 + 4) % 4) {
    case 1: // 90° clockwise: (x,y) → (y, w−x)
      return [0, -1, 1, 0, -y0, w + x0];
    case 2:
      return [-1, 0, 0, -1, w + x0, h + y0];
    case 3: // 270° clockwise: (x,y) → (h−y, x)
      return [0, 1, -1, 0, h + y0, -x0];
    default:
      return [1, 0, 0, 1, -x0, -y0];
  }
}

/** One string as `getTextContent` reports it, in PDF user space. */
interface TextItem {
  str: string;
  /** Text matrix with the font size folded in: `[a, b, c, d, e, f]`. */
  transform: number[];
  dir?: string;
  fontName?: string;
}

const isTextItem = (v: unknown): v is TextItem =>
  typeof v === "object" && v !== null && typeof (v as TextItem).str === "string" &&
  Array.isArray((v as TextItem).transform) && (v as TextItem).transform.length >= 6;

/**
 * Turn one reported string into a `TEXT` entity in the page's frame.
 *
 * ⚠ The item's transform ALREADY carries the CTM and the font size, so it is
 * composed with the page frame and read back — rather than the position being
 * transformed and the angle and height taken separately, which would drop any
 * skew or mirroring the sheet applied and place rotated title-block text
 * horizontally.
 */
function textEntityFrom(item: TextItem, base: Mat, id: EntityId, layer: string): Entity | null {
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = item.transform;
  const m = compose([a, b, c, d, e, f], base);
  const height = Math.hypot(m[2], m[3]);
  // A zero-height string cannot be drawn and cannot be selected back out.
  if (!(height > 0) || !Number.isFinite(m[4]) || !Number.isFinite(m[5])) return null;
  return makeText(id, { x: m[4], y: m[5] }, item.str, height, layer, {
    rotation: Math.atan2(m[1], m[0]),
    /**
     * ⚠ PDF's text origin is the START OF THE BASELINE, which is exactly what
     * `left`/`baseline` means here — so this is a real correspondence rather
     * than a default. Any other pairing shifts every string by its own height.
     */
    hAlign: "left",
    vAlign: "baseline",
  });
}

/**
 * What one page's paint is reported as. See `walkPage`.
 *
 * ⚠ `poly` receives points ALREADY IN DRAWING SPACE — the CTM and the page frame
 * are applied inside the walk, so no consumer can forget one. `text` receives the
 * item unchanged, because its matrix must be composed rather than its origin
 * transformed; `textEntityFrom` is the only place that decision lives.
 */
interface SheetVisitor {
  poly(points: Point[], closed: boolean, approximated: boolean): void;
  text(item: TextItem): void;
  note(channel: "unsupported" | "skipped", what: string): void;
  clipped(): void;
  notPainted(): void;
  /**
   * ⚠⚠ **OPTIONAL, and the reason is that only ONE of the three consumers wants
   * it.** A PDF's optional-content sections (`/OC` marked content) are the only
   * place a page says *which named group* it is painting into, and for a PDF
   * that is nothing a drafter asked about — the underlay's `countIn` and
   * `extractIn` have no use for it and neither implements this.
   *
   * ⚠ `aiImport.ts` is what needs it: an `.ai`'s artwork layers ARE those
   * groups, and without this hook every entity in a three-layer file lands on
   * one layer with the names sitting unread in the file. Measured on
   * `banner.ai`: the page opens exactly three `/OC` sections, named `Layer 2`,
   * `Layer 1` and `Layer 3`.
   *
   * `ocg` is pdf.js's own reference string for the group (`"265R"`), or null
   * for a marked-content section that names no group — which is still reported,
   * so the caller's stack stays balanced against `endMarkedContent`.
   */
  marked?(ocg: string | null): void;
  /** A marked-content section closed. Paired with `marked`, same optionality. */
  unmarked?(): void;
  /**
   * A text-showing operator was reached, while the section stack says where.
   *
   * ⚠⚠ **This exists because `getTextContent` throws that context away.** The
   * strings are read in a SECOND pass, after the walk, and arrive with no
   * marked-content around them at all — so the only record that a string was
   * painted inside a named group is made here, as the operator goes past.
   */
  showing?(): void;
}

export interface PdfImportOptions {
  /** Segments per bézier. Curves are 0.17% of a real set, so this is cheap. */
  curveSegments?: number;
  /** Read only this page, 1-based. Absent means every page. */
  page?: number;
  /**
   * Read text. Default on.
   *
   * ⚠ Off is for callers that want geometry alone — it does NOT make the import
   * cheaper in any interesting way, and it does not remove the outlined glyphs,
   * which are geometry and arrive either way.
   */
  text?: boolean;
  /**
   * Which layer an entity lands on, from the optional-content group painting it.
   *
   * ⚠ Absent — the ordinary PDF case — means every entity takes the `layer`
   * argument, which is what this reader did and still does. A PDF's `/OC`
   * groups are a viewer's show/hide control and not a drafter's layer table;
   * only `aiImport.ts` knows that in an `.ai` they are the artwork's own
   * layers, so only it supplies this.
   *
   * `ocg` is pdf.js's reference string for the innermost open group, or null
   * where the paint is outside any of them.
   */
  layerFor?: (ocg: string | null) => string;
}

/**
 * Read a PDF's geometry.
 *
 * ## ⚠⚠ THIS IS NOW CALLED, AND THE NOTE THAT SAID OTHERWISE WAS RIGHT WHEN
 * WRITTEN
 *
 * Until 2026-09-19 this block read **"NO COMMAND CALLS THIS"**, and went on to
 * say that a fix tested only through this function was *"guarding a door nobody
 * opens"* — which is how the `[null]` path crash came to be fixed and still
 * unreachable by any test. **Every word of that was true on 2026-09-10 and is
 * not true now**, because `IMPORT_FORMATS`' `.ai` row reaches it: a modern
 * AI file is a PDF, so `aiImport.ts` routes straight here.
 *
 * ⚠ **A measured absence decays silently.** *"Nobody calls this"* is
 * load-bearing on nobody having looked since, and the correction has to be made
 * where the claim is — a reader who trusted it would conclude, wrongly, that
 * nothing they break here can reach a drafter.
 *
 * ⚠ **It is still true for `.pdf` ITSELF**, which is the narrower statement
 * worth keeping: a PDF reaches the app only as an UNDERLAY, and geometry comes
 * out of it through `PdfSheet.extractIn`. Both routes share `walkPage`, so a
 * defect here is usually a defect there. See `pdfRealFiles.test.ts`.
 *
 * ⚠ `pdfjs` is asked for the OPERATOR LIST rather than a rendering. That is the
 * whole reason the dependency earns its place: it does the xref table, the
 * object graph, the stream filters and the page tree — the parts that are
 * tedious rather than interesting — and hands back the content stream as
 * operators. Draft's job starts there.
 */
export async function importPdf(
  bytes: Uint8Array,
  nextId: () => EntityId,
  layer: string,
  pdfjs: PdfjsLike,
  options: PdfImportOptions = {},
): Promise<PdfImportResult> {
  const segments = options.curveSegments ?? 8;
  const result: PdfImportResult = {
    entities: [],
    pages: 0,
    unsupported: new Map(),
    skipped: new Map(),
    approximated: 0,
    overdrawn: new Map(),
    textEntities: 0,
    outlinedPages: 0,
  };
  const note = (m: Map<string, number>, what: string) => m.set(what, (m.get(what) ?? 0) + 1);

  /**
   * ⚠⚠ **A COPY, BECAUSE pdf.js DETACHES WHAT IT IS GIVEN.**
   *
   * `getDocument` transfers the buffer to its worker, and the caller's array
   * comes back **length zero** — measured: 26,256,838 bytes in, 0 after. Nothing
   * throws and nothing reports it, so a caller that read the file once and used
   * the bytes twice — imported it and then kept them beside the drawing, which
   * is what a "keep the original" feature would do — would silently store an
   * empty file.
   *
   * ⚠ Every caller is a `readFile` away from this, so it is fixed HERE rather
   * than documented as a contract for each of them to remember. The copy costs
   * one allocation against a parse that takes seconds.
   */
  const owned = bytes.slice();
  const doc = await pdfjs.getDocument({ data: owned, isEvalSupported: false, useSystemFonts: false }).promise;
  const first = options.page ?? 1;
  const last = options.page ?? doc.numPages;

  for (let p = first; p <= last; p++) {
    const page = await doc.getPage(p);
    result.pages++;
    const base = pageFrame(page.view ?? [0, 0, 0, 0], page.rotate ?? 0);
    const geometryBefore = result.entities.length;

    /**
     * ⚠ The group stack, and the only state `layerFor` needs. Marked content
     * NESTS, so a name has to be restored when the inner section closes rather
     * than cleared — a file that closes a group and goes on painting would
     * otherwise drop the rest of the page onto the default layer.
     */
    const groups: (string | null)[] = [];
    const openGroup = (): string | null => (groups.length ? groups[groups.length - 1]! : null);
    const layerNow = (): string => (options.layerFor ? options.layerFor(openGroup()) : layer);
    /**
     * ⚠⚠ **EVERY group the page showed text inside, which is a SET and not the
     * last one.** The strings arrive after the walk with no context of their
     * own, so the only sound thing to say about their layer is: *if every
     * text-showing operator on this page was inside one group, the strings
     * belong to that group.* Anything else — pairing the Nth string to the Nth
     * operator — is a guess dressed as an answer, and pdf.js does not emit one
     * item per operator.
     *
     * ⚠ Measured on `banner.ai`: two operators, both inside `266R`, two
     * strings. The set has one member and the strings land on `Layer 1`,
     * beside the six paths that were painted in the same section.
     */
    const textGroups = new Set<string | null>();

    const strings = await walkPage(page, pdfjs, base, segments, options.text !== false, {
      poly: (points, closed, approximated) => {
        if (approximated) result.approximated++;
        result.entities.push(makePolyline(nextId(), points.map((q) => ({ ...q, bulge: 0 })), closed, layerNow()));
      },
      text: (item) => {
        /**
         * ⚠ `layerNow()` is NOT asked here, and the reason is that by the time
         * a string arrives the walk has finished and the stack is empty — it
         * would answer with the last group to close, which is a
         * plausible-looking wrong answer rather than an unknown one.
         */
        const only = textGroups.size === 1 ? [...textGroups][0]! : undefined;
        const on = options.layerFor && only !== undefined ? options.layerFor(only) : layer;
        const entity = textEntityFrom(item, base, nextId(), on);
        if (entity) result.entities.push(entity);
        else note(result.skipped, "text");
      },
      /**
       * ⚠⚠ **ASKED WHEN THE GROUP OPENS, not only when something is painted in
       * it, and that is the difference between "one layer" and "one of three".**
       * `banner.ai` opens three sections and paints in one. A `layerFor` called
       * only from `poly` would never hear about the other two, and the caller
       * could not tell a file with one layer from a file with three where two
       * are empty — which is a question a drafter looking at their own artwork
       * will certainly ask.
       *
       * ⚠ The answer is DISCARDED here. `layerFor` is a pure lookup, and what
       * it does with being told is the caller's business.
       */
      marked: (ocg) => {
        groups.push(ocg);
        if (ocg !== null) options.layerFor?.(ocg);
      },
      // ⚠ Block bodies, not `void` — `pop()` and `add()` are synchronous, and the
      // discard idiom reads as a floating promise to any scanner looking for one.
      // `nativeMenu.ts` records the same choice for `delete`.
      unmarked: () => {
        groups.pop();
      },
      showing: () => {
        textGroups.add(openGroup());
      },
      note: (channel, what) => note(channel === "unsupported" ? result.unsupported : result.skipped, what),
      // ⚠ The visitor keeps the two callbacks apart even though both land in
      // one map: the walk knows WHICH it saw, and collapsing that at the call
      // site would throw away the only place the distinction is free.
      clipped: () => note(result.overdrawn, PDF_OVERDRAWN_CAUSES[0]),
      notPainted: () => note(result.overdrawn, PDF_OVERDRAWN_CAUSES[1]),
    });

    result.textEntities += strings;
    /**
     * ⚠ Both halves are required. A page with no text and no geometry is blank,
     * not outlined, and saying otherwise would report every empty separator
     * sheet as a loss.
     */
    if (options.text !== false && strings === 0 && result.entities.length > geometryBefore) {
      result.outlinedPages++;
    }
  }
  return result;
}

/**
 * ⚠⚠ **ONE WALK, THREE CONSUMERS — and that is the property, not the tidiness.**
 *
 * `importPdf` builds entities from it, `PdfSheet.countIn` counts what it would
 * build, and `PdfSheet.extractIn` builds a rectangle's worth. §7.5b's cap is only
 * honest if the count and the extraction **decide the same things**, and the one
 * way to guarantee that is for neither to own a copy of the decisions.
 *
 * ⚠ A second implementation of "which subpaths does this page paint" would agree
 * on the day it was written. The failure it prevents is the cap refusing an area
 * that would have extracted fine, or admitting one that would not.
 */
async function walkPage(
  page: PdfPageLike,
  pdfjs: PdfjsLike,
  base: Mat,
  segments: number,
  wantText: boolean,
  v: SheetVisitor,
): Promise<number> {
  const ops = await page.getOperatorList();
  let ctm: Mat = base;
  const stack: Mat[] = [];
  /**
   * ⚠⚠ **pdf.js emits `clip` BEFORE the path it clips with, not after.**
   *
   * The content stream reads `… h W n`, so a reader following the PDF spec
   * expects the boundary first and the `W` after it. pdf.js reorders: the
   * operator list is `clip`, then a `constructPath` whose paint code is
   * `endPath`. Reading it the spec's way — which this module did until the
   * hermetic test caught it — imports **every clip boundary as drawn
   * linework**, which is the exact defect the header warns about, produced by
   * the code written to prevent it.
   */
  let clipPending = false;

  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i]!;
    const args = ops.argsArray[i] as unknown[];
    /**
     * ⚠⚠ **BEFORE the switch, and NOT as three more `case` labels, because two
     * of these three opcodes are absent from the hand-written `OPS` stubs the
     * tests inject.** `case pdfjs.OPS.beginMarkedContent:` on a stub is
     * `case undefined:`, twice over in one switch — legal, silent, and a trap
     * for whoever adds the next optional opcode. An explicit `!== undefined`
     * says what is actually being asked.
     *
     * ⚠ Skipped entirely when the visitor does not want it, so the ordinary
     * PDF path costs one property test per operator and nothing else.
     */
    if (v.marked !== undefined) {
      const { beginMarkedContent: mcBegin, beginMarkedContentProps: mcProps, endMarkedContent: mcEnd } =
        pdfjs.OPS;
      if (mcProps !== undefined && fn === mcProps) {
        // `["OC", {type: "OCG", id: "265R"}]` is the form the AI authoring
        // application writes. Anything else — a `/Span`, an accessibility tag — is
        // a section that names no group, and is pushed as null so the stack stays
        // balanced.
        const props = args[1] as { type?: string; id?: string } | undefined;
        v.marked(args[0] === "OC" && props?.type === "OCG" && props.id ? props.id : null);
        continue;
      }
      if (mcBegin !== undefined && fn === mcBegin) {
        v.marked(null);
        continue;
      }
      if (mcEnd !== undefined && fn === mcEnd) {
        v.unmarked?.();
        continue;
      }
    }
    switch (fn) {
      case pdfjs.OPS.save:
        stack.push(ctm);
        break;
      case pdfjs.OPS.restore:
        ctm = stack.pop() ?? base;
        break;
      case pdfjs.OPS.transform:
        ctm = compose(args as unknown as Mat, ctm);
        break;
      case pdfjs.OPS.clip:
      case pdfjs.OPS.eoClip:
        // ⚠ See the header: this is the one that makes the import WRONG rather
        // than incomplete, and it runs the opposite way from a loss.
        v.clipped();
        clipPending = true;
        break;
      case pdfjs.OPS.constructPath: {
        const paint = args[0] as number;
        const packed = (args[1] as ArrayLike<number>[] | ArrayLike<number>) ?? [];
        /**
         * pdf.js has shipped both a bare run and a single-element wrapper.
         *
         * ⛔⛔ **`packed[0]` MUST be tested for null before it is tested for
         * being an object, because `typeof null === "object"`.** A real export
         * from a PDF markup application emits `constructPath` with
         * `args[1] === [null]` — ONCE in 91 paths, on page 2 of four — and
         * unwrapping it handed `decodePath` a null, which threw
         * `Cannot read properties of null` and **lost the whole document over one
         * unreadable path**. Falling through to the wrapper leaves a run whose
         * first opcode is null: `ARITY` has no entry, `decodePath` stops, and the
         * record is COUNTED as a skipped path, which is §13.2's second channel and
         * what it is for. See `pdfRealFiles.test.ts`.
         */
        const flat: ArrayLike<number> =
          Array.isArray(packed) &&
          packed.length &&
          packed[0] !== null &&
          typeof (packed[0] as unknown) === "object"
            ? (packed[0] as ArrayLike<number>)
            : (packed as ArrayLike<number>);
        const subs = decodePath(flat, segments);
        if (!subs.length) {
          if (flat.length) v.note("skipped", "path");
          clipPending = false;
          break;
        }
        /**
         * ⚠ `endPath` is `n`, which paints nothing — so this path is either the
         * boundary the pending `clip` consumes or invisible construction
         * geometry. Neither is linework the page showed, and neither becomes an
         * entity. The two are counted apart because the causes differ.
         */
        if (paint === pdfjs.OPS.endPath) {
          if (!clipPending) v.notPainted();
          clipPending = false;
          break;
        }
        clipPending = false;
        for (const sub of subs) {
          v.poly(sub.points.map((q) => apply(ctm, q.x, q.y)), sub.closed, sub.approximated);
        }
        break;
      }
      case pdfjs.OPS.paintImageXObject:
      case pdfjs.OPS.paintInlineImageXObject:
        v.note("unsupported", "image");
        break;
      case pdfjs.OPS.showText:
      case pdfjs.OPS.showSpacedText:
        /**
         * ⚠⚠ **NOT `unsupported` — text is read, and counting it here said
         * otherwise while the strings were arriving.** Sample bid set page 1 reported
         * `unsupported: {text: 91}` beside 88 `TEXT` entities from the same
         * page: a report contradicting the import it describes.
         *
         * ⚠ It also could not have been right even when text was unsupported.
         * These are SHOW operators, not strings — one can carry a word or a
         * line — so 91 was never the number of anything a drafter lost.
         *
         * ⚠ `showing` is the one thing taken from them, and it is deliberately
         * not a count: it lets a caller ask WHERE the page was showing text,
         * which is a question the operator list can answer and the second,
         * string-level read cannot.
         */
        v.showing?.();
        break;
      default:
        break;
    }
  }

  if (!wantText) return 0;
  /**
   * ⚠⚠ **GUARDED, because text can fail where geometry succeeded.**
   *
   * `getTextContent` needs font data that `getOperatorList` does not, and the sample bid set
   * already raises `standardFontDataUrl` on this machine. A drafter importing a
   * bid set should not lose 1.6 million lines because a font file was missing,
   * so a failure here costs the strings and nothing else.
   */
  let strings = 0;
  try {
    const content = await page.getTextContent();
    for (const raw of content.items) {
      if (!isTextItem(raw)) continue;
      // ⚠ A THIRD of the sample bid set's items are whitespace — pdf.js reports the gaps
      // between runs as items. They are spacing, not content, and become
      // nothing: an empty TEXT entity is a thing a drafter can select and
      // cannot see.
      if (!raw.str.trim()) continue;
      strings++;
      v.text(raw);
    }
  } catch {
    v.note("skipped", "text");
  }
  return strings;
}

/** The slice of a `pdfjs-dist` page this module uses. */
export interface PdfPageLike {
  /** MediaBox as `[x0, y0, x1, y1]` in user space. */
  view?: readonly number[];
  /** `/Rotate`, in clockwise degrees. */
  rotate?: number;
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>;
  getTextContent(): Promise<{ items: unknown[] }>;
  /**
   * ⚠ Device space, y DOWN — pdf.js's own viewport, used as-is for rastering.
   *
   * This is the one place the module wants pdf.js's convention rather than
   * §1.1's: a canvas is y-down, so `getViewport` is exactly right for `render`
   * and exactly wrong for entities, which is why `pageFrame` exists beside it
   * rather than instead of it.
   */
  getViewport(opts: { scale: number }): { width: number; height: number };
  render(opts: { canvasContext: unknown; viewport: unknown }): { promise: Promise<void> };
}

/** The slice of `pdfjs-dist` this module uses, so a caller can inject it. */
export interface PdfjsLike {
  getDocument(src: { data: Uint8Array; isEvalSupported: boolean; useSystemFonts: boolean }): {
    promise: Promise<{ numPages: number; getPage(n: number): Promise<PdfPageLike> }>;
  };
  OPS: Record<string, number>;
}

// --- §7.5b: the underlay's feed ---------------------------------------------

/**
 * ⚠⚠ **THE EXTRACTION CAP, AND IT COMES FROM A MEASUREMENT.**
 *
 * Draft holds ~7,000 entities on screen at 30 fps and ~3,400 at 60 (§7.5b). A cap
 * of 5,000 is the largest extraction that stays inside the interactive ceiling
 * with room for the drafter's own geometry beside it.
 *
 * ⚠ It is a count of ENTITIES, not of area: a rectangle over an empty part of a
 * sheet is free and the same rectangle over a wall assembly is not, which is what
 * a drafter's intuition already expects.
 *
 * ## ⛔⛔ RAISING THIS BRINGS BACK A LIMIT IT CURRENTLY HIDES — read before tuning
 *
 * This cap was chosen for INTERACTIVE responsiveness, and it is also **the only
 * reason a second, unrelated ceiling is out of reach.**
 *
 * `amdr.ts` can only write a drawing that fits in one string, which V8 caps at
 * 512 MB — about **1,320,000 entities** (`AMDR_ENTITY_CEILING`). Importing an
 * 86-page bid set through `importPdf` produces **1,681,513**, which is over it:
 * that drawing imports, displays, and **can never be saved**. It is unreachable
 * today only because no command calls `importPdf`, and because extraction — the
 * door that IS reachable — stops at 5,000 an operation, so a drafter would need
 * **264 separate extractions** to get there.
 *
 * ⚠ For scale, the largest real drawing to hand is a 29.8 MB DXF holding 14,329
 * entities: **92× under the write ceiling.** The limit is real but remote.
 *
 * ⛔ **So a later session raising this for a perfectly good reason would restore
 * a save-failure they have never heard of, and nothing else in the codebase
 * connects the two numbers.** `amdrJson` still refuses in words rather than
 * throwing, so the failure would be honest — but it would be a drawing the
 * drafter cannot save, and the cause would be this line.
 */
import { DEFAULT_EXTRACT_CAP } from "./pdfExtractCap";

export { DEFAULT_EXTRACT_CAP };

export type PdfExtraction =
  | {
      refused: true;
      /** What it would have produced. §7.5b: the refusal NAMES this. */
      count: number;
      cap: number;
      entities?: undefined;
    }
  | {
      refused: false;
      count: number;
      cap: number;
      entities: Entity[];
      /** Of `entities`, how many are text rather than linework. */
      textEntities: number;
      /** Subpaths that contained a flattened curve. */
      approximated: number;
    };

/**
 * An open PDF page, held so the underlay can ask it things repeatedly.
 *
 * ⚠ The document is parsed ONCE. A sheet that reopened 26 MB of bytes per zoom
 * step would make the scale cache pointless, and the scale cache is the whole
 * mechanism §7.5b describes.
 */
export interface PdfSheet {
  /** 1-based page this sheet reads. */
  readonly page: number;
  /** Sheet size in drawing units, after `/Rotate`. */
  readonly width: number;
  readonly height: number;
  /**
   * Paint the whole sheet into a canvas at `scale`.
   *
   * ⚠⚠ **The caller owns and sizes the canvas** — `width * scale` by
   * `height * scale` — because the underlay's cache is the caller's and this
   * module must not decide when it is invalidated. §7.5b keys that cache on
   * scale; this call is what it fills.
   *
   * ⚠ It rasterises. It does not return a display list, and the reason is in
   * §7.5b: replaying 771,350 canvas calls costs 354 ms whether they sit in one
   * entity or in 177,015.
   */
  render(canvasContext: unknown, scale: number): Promise<void>;
  /**
   * How many entities `extractIn` would produce for `rect`.
   *
   * ⚠⚠ **This exists so the cap does not have to build what it refuses.** A
   * count obtained by materialising 177,015 entities in order to say "that is
   * too many" performs exactly the harm it is refusing.
   */
  countIn(rect: Bounds): Promise<number>;
  /**
   * Extract `rect` as real entities, or refuse past `cap` and name the count.
   *
   * ⚠ The refusal is made HERE rather than left to the caller: a consumer that
   * forgot to consult `countIn` first would restore the defect the two calls
   * exist to prevent.
   */
  extractIn(
    rect: Bounds,
    nextId: () => EntityId,
    layer: string,
    options?: { cap?: number },
  ): Promise<PdfExtraction>;
}

/** A candidate before it becomes an entity — points, and nothing an entity costs. */
type Candidate =
  | { kind: "poly"; points: Point[]; closed: boolean; approximated: boolean }
  | { kind: "text"; item: TextItem };

/**
 * ⚠⚠ **FULLY ENCLOSED, matching §3.1's window rule.**
 *
 * A drafter rubber-banding an area to trace expects the same thing they get when
 * rubber-banding to select, and §3.1 settled that: enclosed, not crossing. ⚠ The
 * consequence is worth stating rather than discovering — **a wall line running
 * off the edge of the rectangle is not extracted**, and the answer is a bigger
 * rectangle rather than a different rule here.
 */
const enclosed = (points: readonly Point[], r: Bounds): boolean =>
  points.every((p) => p.x >= r.minX && p.x <= r.maxX && p.y >= r.minY && p.y <= r.maxY);

/**
 * Why a sheet could not be opened, when it could not.
 *
 * ⚠⚠ **`null` FOR TWO CAUSES IS A MESSAGE THAT NAMES NEITHER.** A drafter who
 * asks for page 50 of a twelve-page set was told *"could not read page 50"* —
 * which reads as "your file may be broken" when the file is fine and the number
 * is not. **The two need different words because the drafter does different
 * things**: fix the number, or go and look at the file.
 *
 * ⚠ Distinguishing them costs NOTHING. `numPages` arrives with the document
 * open that `openPdfSheet` already performs — 154 ms for the 26 MB set, with
 * `getPage` a further 1 ms on top. There was no cheap-versus-honest trade here
 * to make.
 */
export type PdfSheetOpen =
  | { ok: true; sheet: PdfSheet }
  /** Not a PDF, or a PDF this build cannot parse. */
  | { ok: false; reason: "unreadable" }
  /** The file is fine and has this many pages, which is not enough. */
  | { ok: false; reason: "no-such-page"; pages: number }
  /**
   * ⚠⚠ **THE ONE CAUSE THIS MODULE NEVER PRODUCES, AND IT LIVES HERE ANYWAY.**
   *
   * `importPdf` and `openPdfSheet` are handed a pdf.js, so they cannot meet
   * "this build has no reader" — the app shell can, and so can any other caller
   * that resolves a library. **The alternative was each layer declaring its own
   * near-identical union**, and a vocabulary that differs by layer is the thing
   * `overdrawn` was created to stop, one floor down.
   *
   * ⚠ It is also the only place `underlayCommands.ts` can reach it from:
   * `underlayHost.ts` imports that file for `setUnderlaySheetReader`, so the
   * commands cannot import the host back without closing a cycle. **This module
   * imports nothing of theirs and is already on their import list.**
   *
   * ⚠ It is NOT a failure. A build without pdf.js still attaches, moves, clips,
   * fades and detaches an underlay; §7.5b's placeholder is the correct picture.
   */
  | { ok: false; reason: "no-reader" };

/**
 * Open a page, or say why not.
 *
 * ⚠ The page range is checked HERE rather than by catching what `getPage`
 * throws. pdf.js answers an out-of-range page with a plain
 * `Error("Invalid page request.")` — no code, no field, nothing but the
 * sentence — and a reader that matched on that sentence would start reporting
 * "unreadable" the first time it was reworded.
 */
export async function openPdfSheetOrReason(
  bytes: Uint8Array,
  pdfjs: PdfjsLike,
  pageNumber: number,
  options: PdfImportOptions = {},
): Promise<PdfSheetOpen> {
  let doc: Awaited<ReturnType<PdfjsLike["getDocument"]>["promise"]>;
  try {
    // ⚠ A copy, for the reason on `importPdf`: pdf.js DETACHES what it is
    // given — 26,256,838 bytes in, 0 after, with nothing thrown.
    doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, useSystemFonts: false })
      .promise;
  } catch {
    return { ok: false, reason: "unreadable" };
  }
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > doc.numPages) {
    return { ok: false, reason: "no-such-page", pages: doc.numPages };
  }
  try {
    return { ok: true, sheet: await sheetOf(doc, pdfjs, pageNumber, options) };
  } catch {
    // ⚠ A page inside the range that will not load is the FILE's problem, not
    // the number's: the drafter is sent to look at the file, which is right.
    return { ok: false, reason: "unreadable" };
  }
}

/**
 * Open a page, throwing if it cannot be opened.
 *
 * ⚠ Kept beside `openPdfSheetOrReason` rather than replaced by it: a caller that
 * has already established the page exists should not have to unwrap a result,
 * and the tests here read better for it.
 */
export async function openPdfSheet(
  bytes: Uint8Array,
  pdfjs: PdfjsLike,
  pageNumber: number,
  options: PdfImportOptions = {},
): Promise<PdfSheet> {
  const opened = await openPdfSheetOrReason(bytes, pdfjs, pageNumber, options);
  if (!opened.ok) {
    throw new Error(
      opened.reason === "no-such-page"
        ? `page ${pageNumber} of a document with ${opened.pages}`
        : "the document could not be read",
    );
  }
  return opened.sheet;
}

/** The sheet itself, from a document that is already open and in range. */
async function sheetOf(
  doc: Awaited<ReturnType<PdfjsLike["getDocument"]>["promise"]>,
  pdfjs: PdfjsLike,
  pageNumber: number,
  options: PdfImportOptions,
): Promise<PdfSheet> {
  const segments = options.curveSegments ?? 8;
  const wantText = options.text !== false;
  const page = await doc.getPage(pageNumber);
  const base = pageFrame(page.view ?? [0, 0, 0, 0], page.rotate ?? 0);
  const size = page.getViewport({ scale: 1 });

  /**
   * One walk, counting everything in `rect` and retaining only what is still
   * under `keepUnder`.
   *
   * ⚠⚠ **The retention limit is the point.** Counting is unbounded because the
   * refusal must name a real number; RETAINING is bounded, so a drafter who
   * rubber-bands a whole sheet is told "177,015" without 177,015 of anything
   * being held. Passing `keepUnder = 0` counts and keeps nothing, which is what
   * `countIn` does.
   */
  async function collect(rect: Bounds, keepUnder: number): Promise<{ count: number; kept: Candidate[] }> {
    let count = 0;
    const kept: Candidate[] = [];
    const take = (c: Candidate) => {
      count++;
      if (count <= keepUnder) kept.push(c);
    };
    await walkPage(page, pdfjs, base, segments, wantText, {
      poly: (points, closed, approximated) => {
        if (enclosed(points, rect)) take({ kind: "poly", points, closed, approximated });
      },
      text: (item) => {
        /**
         * ⚠ A string is taken on its INSERTION POINT, not its extent, and that
         * is a limit rather than an approximation: this module does not know how
         * wide a string is. Measuring it needs the substituted font's metrics —
         * the licence question §7.5b's sibling note is waiting on a decision for — so
         * a long string whose origin is inside the rectangle comes whole.
         */
        const [a = 0, b = 0, , , e = 0, f = 0] = item.transform;
        void a;
        void b;
        const at = apply(base, e, f);
        if (at.x >= rect.minX && at.x <= rect.maxX && at.y >= rect.minY && at.y <= rect.maxY) {
          take({ kind: "text", item });
        }
      },
      // ⚠ The channels belong to an IMPORT. An extraction reports a count and a
      // refusal, and inventing a second place that tallies degradations is how
      // the two stop agreeing.
      note: () => {},
      clipped: () => {},
      notPainted: () => {},
    });
    return { count, kept };
  }

  return {
    page: pageNumber,
    width: size.width,
    height: size.height,
    async render(canvasContext, scale) {
      await page.render({ canvasContext, viewport: page.getViewport({ scale }) }).promise;
    },
    async countIn(rect) {
      return (await collect(rect, 0)).count;
    },
    async extractIn(rect, nextId, layer, opts = {}) {
      const cap = opts.cap ?? DEFAULT_EXTRACT_CAP;
      const { count, kept } = await collect(rect, cap);
      if (count > cap) return { refused: true, count, cap };
      const entities: Entity[] = [];
      let textEntities = 0;
      let approximated = 0;
      for (const c of kept) {
        if (c.kind === "poly") {
          if (c.approximated) approximated++;
          entities.push(
            makePolyline(nextId(), c.points.map((q) => ({ ...q, bulge: 0 })), c.closed, layer),
          );
        } else {
          const entity = textEntityFrom(c.item, base, nextId(), layer);
          if (entity) {
            entities.push(entity);
            textEntities++;
          }
        }
      }
      return { refused: false, count, cap, entities, textEntities, approximated };
    },
  };
}
