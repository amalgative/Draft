import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  StandardFonts,
  clip,
  closePath,
  concatTransformationMatrix,
  endPath,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  type PDFContext,
  type PDFFont,
  type PDFRef,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import {
  plotSheet,
  plotPageRect,
  strokeWidthPoints,
  POINTS_PER_INCH,
  inkOptions,
  type PaperRect,
  type PlotSink,
} from "./plotSheet";
export { POINTS_PER_INCH };
import { CENTERED, sheetOriginOnPage, type PlotPlacement } from "../../ui/common/plotCamera";
import {
  stampPlacement,
  stampText,
  type PlotStamp,
  type PlotStampValues,
} from "../../ui/common/plotStamp";
import { faceOf, plotTextLayout, plotTextTransform, type ResolvedFace } from "./plotText";
import { underlineMetrics } from "../scene/textStyle";
import type { RunFormat } from "../scene/textRuns";
import { plotSafeText, substitutionNote } from "./plotGlyphs";
import { facesNeeded, fontSubstitutionNote, standardFaceFor } from "./plotFont";
import { primaryFamily } from "./fontFamily";
import { embeddingOf } from "./fontEmbedding";
import type { PlotContext, PlotPrimitive, PlotRaster, PlotText } from "./plotGeometry";
import type { PlotInk, PlotMargins } from "../../ui/common/plotDialogModel";
import { placedCorners } from "../scene/underlay";
import type { Drawing } from "../scene/drawing";
import { allPaperSizes, paperSizeIn, type Layout, type PaperSize } from "../scene/layout";
import type { BaseUnit } from "../units/units";
import {
  gradientColorAt,
  gradientGeometry,
  loopsBounds,
  type HatchGradient,
} from "../scene/hatch";
import type { Point } from "../geometry/vec";
import { t, tPlural } from "../../i18n/t";

/**
 * Writing a plotted sheet to PDF (plan.md Phase 3.2).
 *
 * The unit chain is the whole of it. A layout is drawn at 1:1 in PAPER units,
 * and a PDF page is measured in POINTS at 72 to the inch — so the page transform
 * is one scale factor, and a viewport composes a second one for the model
 * geometry showing through it. Getting that chain right is what makes a plotted
 * sheet measure correctly with a scale rule, which is the only thing a plot is
 * actually for.
 *
 * ⚠ **Which entities reach the paper is NOT decided here.** That is
 * `plotSheet.ts`, so that §14 gap 4's preview canvas can be a second consumer of
 * the same decisions rather than a second set of them. This file is a SINK: it
 * knows points, pdf-lib operators and font metrics, and nothing about layers,
 * plot styles or viewports.
 */

/**
 * A font FILE for a family — how the plot embeds the lettering the SCREEN shows.
 *
 * ⚠⚠ **INJECTED, because `engine/` may not reach into `ipc/`.** Finding a font
 * on this machine is a host job (Tauri: fontconfig on Linux, the OS's installed
 * fonts on macOS and Windows); deciding what to do
 * with it is a plot job. Nothing in `engine/` imports the IPC layer and this
 * would have been the first — so the two callers in `commands/layout/` supply
 * it, and every test and the browser preview simply do not.
 *
 * ⚠ **Absent means the standard fourteen**, which is exactly what this sink did
 * before fonts could be embedded — so a caller that passes nothing gets the old
 * behaviour rather than a broken one.
 *
 * ⚠ `matched` may differ from the family asked for and that is NOT a failure:
 * `Arial` resolves to `Liberation Sans`, which is metric-compatible and is what
 * the canvas draws too. The difference is REPORTED, not refused.
 */
export type FontLoader = (
  family: string,
  bold: boolean,
  italic: boolean,
) => Promise<{ matched: string; bytes: Uint8Array } | null>;

/**
 * Is this an OpenType face with CFF outlines, rather than TrueType?
 *
 * The sfnt version tag in the first four bytes: `OTTO` means CFF. TrueType is
 * `0x00010000` or the tag `true`. It decides only whether the face may be
 * subsetted — see the embed site.
 */
function isCffFont(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x4f && // O
    bytes[1] === 0x54 && // T
    bytes[2] === 0x54 && // T
    bytes[3] === 0x4f //   O
  );
}

/**
 * ⚠⚠ **Declare a WHOLE CFF/OpenType face as what it is: `/CIDFontType0` over
 * `/FontFile3 /Subtype /OpenType`** (PDF 1.6+, ISO 32000 §9.9).
 *
 * pdf-lib decides the declaration with `isCFF()`, which reads `font.cff` — and
 * `@pdf-lib/fontkit` never sets `.cff` on a parsed font, even when the `CFF `
 * table is there (it lives at `font.directory.tables["CFF "]`). So a whole CFF
 * face went in declared as TrueType, `/CIDFontType2` over `/FontFile2`, and
 * poppler said *"Mismatch between font type and embedded font file"* on every
 * plot whose style resolved to one — every default plot on Fedora, where the
 * `Standard` style finds Nimbus Sans. Measured with `pdffonts` (2026-10-02).
 *
 * ⚠ **Both halves, not only `isCFF`.** Turning `isCFF` on alone writes the
 * stream as `/CIDFontType0C`, which means a BARE CFF table — and these bytes are
 * the whole OpenType file. `/OpenType` is the subtype that says so.
 *
 * ⚠ The subset path is NOT touched: its `isCFF` reads the subset, and CFF is
 * never subset here anyway — see the embed site. TrueType keeps pdf-lib's
 * `/FontFile2`, which is right for it.
 *
 * ⚠ It reaches the embedder pdf-lib keeps private, in this one place, rather
 * than forking the library. `plotFontEmbed.test.ts` reads the finished font
 * dictionary, so a pdf-lib upgrade that moves these members fails there.
 */
function declareWholeOpenTypeCff(font: PDFFont): void {
  const embedder = (
    font as unknown as {
      embedder: {
        isCFF(): boolean;
        serializeFont(): Promise<Uint8Array>;
        embedFontStream(context: PDFContext): Promise<PDFRef>;
      };
    }
  ).embedder;
  embedder.isCFF = () => true;
  embedder.embedFontStream = async (context) =>
    context.register(context.flateStream(await embedder.serializeFont(), { Subtype: "OpenType" }));
}

/** Cache key for an embedded face: one per family and weight/slant pair. */
function realKey(family: string, bold: boolean, italic: boolean): string {
  return `${family.toLowerCase()}|${bold ? "b" : ""}${italic ? "i" : ""}`;
}

export interface PlotOptions {
  /**
   * Where a real font file comes from. Absent means the standard PDF faces —
   * see `FontLoader`.
   */
  loadFont?: FontLoader;
  /**
   * How many POINTS one paper unit is.
   *
   * Defaults to 72, i.e. paper units are inches. A metric drawing whose sheet is
   * 297 units wide would pass 72/25.4 instead — the layout does not record which
   * it is, because §8.1 keeps units a display concern and the sheet is just
   * numbers.
   */
  pointsPerPaperUnit?: number;
  /**
   * §13.1b's INK — COLOUR, GREY or MONO (added 2026-10-06). Absent is COLOUR.
   * ⚠ Decided in `plotSheet`, so the preview and this file cannot differ.
   */
  ink?: PlotInk;
  /**
   * Plot lineweights at all. Absent is TRUE; FALSE plots every line at the
   * hairline and IGNORES `scaleLineweights` (decided 2026-10-06).
   */
  lineweights?: boolean;
  /** The sheet's non-printing border, CLIPPED — see `PlotSheetOptions.margins`. */
  margins?: PlotMargins;
  /**
   * Plot a WINDOW of the sheet rather than the whole of it (spec.md §13.1a).
   *
   * ⚠ **The PAGE becomes the window.** Nothing is re-scaled and nothing is
   * fitted: the drawing inside is at the scale it always was, on a smaller piece
   * of paper. A window that fitted its contents to the original sheet size would
   * be the un-measurable approximation §13.1a refuses.
   */
  window?: PaperRect;
  /**
   * The PAPER to plot onto, in the sheet's own units, when it differs from the
   * sheet (added 2026-08-12).
   *
   * ⚠⚠ **This is the option that lets a plot be dimensionally wrong for the
   * first time.** Until it existed the page WAS the sheet, so Draft could not
   * rescale; `plotActualSize.test.ts` measures that and is the gate this must
   * not break. Absent means the page is the sheet, which stays the default all
   * the way up to the dialog.
   */
  paper?: { width: number; height: number };
  /**
   * Output units per sheet unit. 1 is actual size and is the DEFAULT.
   *
   * ⚠ Named for the OUTPUT, like `plotDialogModel`'s `outputScale`: a sheet also
   * has a drawing scale (`1/4" = 1'-0"`) and the two are both numbers.
   */
  outputScale?: number;
  /** Where on the paper the plot sits. Absent is CENTRED, as it always was. */
  placement?: PlotPlacement;
  /**
   * Scale lineweights with the plot scale (added 2026-08-12 — the conventional
   * option).
   *
   * ⚠⚠ **FALSE by default, and that is the safety-critical half.** A lineweight
   * is the one quantity on a drawing that means something absolute: 0.25 mm is a
   * property line and 0.50 mm is a wall, and a set someone measures weights off
   * is a set where scaling them destroys the only thing they mean. Other CAD
   * programs scale them, so the option exists; Draft does not unless asked.
   *
   * ⚠ Only ever multiplies `outputScale`. At actual size it is a no-op whatever
   * it is set to, so a 1:1 plot cannot be affected by forgetting it.
   */
  scaleLineweights?: boolean;
  /**
   * §13.1a's PLOT STAMP — what the sheet says about itself (added 2026-08-14).
   *
   * ⚠⚠ **It is laid ON the finished page and contributes NOTHING to the
   * composition.** Not the page size, not the output scale, not the origin. A
   * stamp that made room for itself would rescale the sheet, and the print
   * would still look right — which is the failure this whole surface exists to
   * refuse. `plotStampGeometry.test.ts` asserts it against a plot of the same
   * sheet with no stamp.
   *
   * ⚠ Absent means no stamp, so every existing caller plots what it always did.
   */
  stamp?: PlotStamp;
  /** The strings the stamp prints. The host formats them; see `PlotStampValues`. */
  stampValues?: PlotStampValues;
}

/** A colour string reduced to what pdf-lib takes. */
function toRgb(color: string): ReturnType<typeof rgb> {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1];
    return rgb(
      parseInt(h.slice(0, 2), 16) / 255,
      parseInt(h.slice(2, 4), 16) / 255,
      parseInt(h.slice(4, 6), 16) / 255,
    );
  }
  // Anything else — a named colour, an rgba() — plots BLACK rather than being
  // dropped. A missing line on a plot is far worse than one in the wrong colour,
  // and black is what most named CAD colours plot as anyway.
  return rgb(0, 0, 0);
}

/** Twice the signed area — positive when the ring runs counter-clockwise. */
function signedArea(points: readonly Point[]): number {
  // ⚠⚠ About the loop's own first point. Raw shoelace multiplies two absolute
  // coordinates together, so past about 1e9 the products swamp the shape and this
  // returns exactly 0 -- losing the SIGN, which is the only thing it is used for.
  // See `layout.ts:loopArea` for the measurements; six accumulators in this
  // repository shared the defect.
  if (points.length < 3) return 0;
  const o = points[0];
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y);
  }
  return sum;
}

/**
 * The PDF sink: paper units in, page operators out.
 *
 * ⚠ It receives colours that are already final — `plotSheet` applies §13.1b's
 * monochrome — so there is no ink decision left here.
 */
/**
 * ⚠ Exported for its TESTS, not for a caller — `plotLayoutsToPdf` is the door.
 *
 * The alternative was leaving where a raster page LANDS unwatched: proving it
 * through a whole plot means a Drawing, a layout, a viewport and a real PDF to
 * read back, and the one thing that would catch a sign error is the matrix this
 * sink concatenates. **An exported class or an untested placement**, and a page
 * that plots upside down is the defect this codebase produces most reliably.
 */
export class PdfSink implements PlotSink {
  /**
   * Characters this sheet could not carry as themselves (§13.1a).
   *
   * ⚠ Collected on the SINK because the sink is the only thing that knows what
   * was actually drawn — a report re-deriving it would be re-deriving which
   * entities reach the paper, which is `plotSheet`'s decision and not a rule to
   * have a second copy of.
   */
  readonly replaced: { from: string; to: string }[] = [];
  private readonly seen = new Set<string>();


  constructor(
    private readonly page: PDFPage,
    /**
     * The face for one string.
     *
     * ⚠⚠ **A resolver rather than one embedded font**, which is the whole fix:
     * `StandardFonts.Helvetica` was embedded once and every string drawn with
     * it, so a bold heading plotted regular — bold on screen, bold in the
     * PREVIEW, and regular in the file that got issued — and since a bold face
     * is wider, every centred heading moved as well.
     *
     * ⚠ Synchronous, because `plotSheet` walks synchronously and `embedFont`
     * does not. The faces are embedded before the walk starts.
     */
    private readonly faceFor: (want: ResolvedFace) => PDFFont,
    /** Page points per paper unit. */
    private readonly unit: number,
    /** The paper point the page's bottom-left corner sits at (§13.1a's window). */
    private readonly origin: Point = { x: 0, y: 0 },
    /**
     * What every lineweight is multiplied by.
     *
     * ⚠ ONE for a plot that does not scale its weights, which is the default —
     * so the arithmetic below is unchanged for every plot anyone has made.
     */
    private readonly weightScale: number = 1,
    /**
     * The embedded image for a raster primitive.
     *
     * ⚠ A resolver for `faceFor`'s reason, and the same constraint forces it:
     * `embedPng`/`embedJpg` are async and `draw` is not, so every page is
     * embedded before the walk and looked up during it. Absent, a raster draws
     * nothing — a caller that prepared none, not a pipeline that cannot carry
     * one.
     */
    private readonly imageFor?: (r: PlotRaster) => PDFImage | null,
  ) {}

  /** Paper units → page points. The page origin is already bottom-left. */
  private toPage = (p: Point): Point => ({
    x: (p.x - this.origin.x) * this.unit,
    y: (p.y - this.origin.y) * this.unit,
  });

  private length = (n: number): number => n * this.unit;

  /**
   * A page point in the frame `drawSvgPath` actually draws in.
   *
   * ⚠⚠ **`drawSvgPath` measures Y DOWN from its anchor, and anchoring at the top
   * of the page does NOT cancel that — it is what performs the flip.** pdf-lib
   * emits `1 0 0 1 0 H cm` then `1 0 0 -1 0 0 cm`, so a coordinate `y` lands at
   * `H - y` on the page. Handing it a Y-UP page coordinate therefore MIRRORED
   * every stroke and every fill about the middle of the sheet.
   *
   * It shipped that way. Measured on a 10 × 10 in sheet carrying one line at
   * y = 8: the stream held the right number, 576, and the line came out 144 pt
   * from the bottom instead of 576 — while the PREVIEW put it 141.6 px from the
   * top of a 600 px canvas, i.e. the right way up. **The picture and the file
   * disagreed about which way up the drawing goes.**
   *
   * ⚠ Text was never affected: `drawText` concatenates its own matrix in the
   * page's Y-UP space. So a plotted sheet came out with its geometry mirrored
   * and its notes the right way up, each at the other end of the paper from the
   * thing it labelled. Nor was `pushClip`, which pushes raw operators — so a
   * viewport clipped the MIRROR of the region its contents were drawn in.
   *
   * ⚠ Y-up is the convention everything else here already uses, so this
   * converts at the one place that needs the other one rather than moving four
   * things to meet it.
   */
  private toSvg = (p: Point): Point => {
    const q = this.toPage(p);
    return { x: q.x, y: this.page.getHeight() - q.y };
  };

  /**
   * §7.1's TRANSPARENCY as the ALPHA pdf-lib wants — 0 opaque becomes 1.
   *
   * ⚠⚠ **Passed per call rather than pushed once around the dispatch, which is
   * the opposite of `plotCanvas`'s answer to the same problem, and the formats
   * are why.** A canvas alpha is a state that composes with what is already
   * set; a PDF `ExtGState` REPLACES `ca`/`CA` outright. So a state pushed
   * around `drawRaster` would be silently overwritten by the `opacity` that
   * call already passes for §7.5b's fade — the underlay would plot at its fade
   * and at no transparency at all, on one primitive out of four, which is
   * exactly the kind of gap that gets found from a plot rather than from a
   * test. Multiplying at that one site is visible in the source.
   *
   * ⚠⚠ **`undefined` for an OPAQUE primitive, not 1** — and the difference is
   * every plot Draft has ever produced. pdf-lib mints an `ExtGState` for any
   * opacity it is GIVEN, including 1, so returning a number here put a
   * transparency resource and a `gs` operator into the stream of every sheet
   * in the application. A drawing that uses no transparency must produce the
   * file it always did.
   */
  private static alpha = (p: { transparency?: number }): number | undefined => {
    // ⚠ NOT `t` — this file imports the translator and says so at `drawText`.
    const own = p.transparency ?? 0;
    return own === 0 ? undefined : 1 - own;
  };

  draw(primitive: PlotPrimitive): void {
    if (primitive.kind === "stroke") {
      const pts = primitive.points.map(this.toSvg);
      if (pts.length < 2) return;
      const width = strokeWidthPoints(primitive.lineweight) * this.weightScale;
      const dashes = primitive.dashes.map(this.length).filter((d) => d > 0);
      /**
       * ⚠⚠ **ONE path, not one `drawLine` per segment** — and the difference is
       * §7.2's PLINEGEN. A dash phase restarts at the start of every path, so
       * issuing a line per segment restarted the pattern at every vertex no
       * matter what the drawing said, while the preview canvas stroked the whole
       * run as a single path and never restarted. **The preview and the PDF
       * could not both be right**, which is the one thing this module's header
       * says a preview must never do.
       *
       * The walk decides the behaviour now — with PLINEGEN off it hands down one
       * stroke per span, so a single path per primitive is correct either way.
       *
       * ⚠ The points come through `toSvg`, not `toPage`: this call draws in a
       * Y-DOWN frame anchored at the top of the page. The comment that used to
       * sit here said the anchor "cancels" the flip and so the coordinates
       * could stay raw — it does not, and they could not. See `toSvg`.
       */
      const d = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
      this.page.drawSvgPath(d, {
        borderColor: toRgb(primitive.color),
        borderOpacity: PdfSink.alpha(primitive),
        borderWidth: width,
        ...(dashes.length ? { borderDashArray: dashes } : {}),
        x: 0,
        y: this.page.getHeight(),
      });
      return;
    }

    if (primitive.kind === "fill") {
      if (primitive.gradient) {
        const bounds = loopsBounds(primitive.loops);
        if (bounds) {
          this.drawGradientFill(primitive.loops, bounds, primitive.gradient, PdfSink.alpha(primitive));
          return;
        }
      }
      // ONE path with every loop as a subpath, not one path per loop.
      //
      // Filling each loop separately paints the islands solid instead of leaving
      // them as holes — a hatched wall with an opening in it comes out as a solid
      // block, which reads as a completely different drawing.
      //
      // PDF's default fill is NONZERO winding, so a hole only appears when its
      // subpath winds OPPOSITE to the outer one. The clipper deliberately does not
      // care which way a boundary was drawn (§7.6), so the winding is imposed here.
      const subpaths: string[] = [];
      primitive.loops.forEach((loop, index) => {
        // ⚠ `toSvg`, for the same reason the stroke above uses it.
        const pts = loop.map(this.toSvg);
        if (pts.length < 3) return;
        const outer = signedArea(pts) >= 0;
        // The outer loop counter-clockwise, every island clockwise.
        const wound = index === 0 ? (outer ? pts : [...pts].reverse()) : outer ? [...pts].reverse() : pts;
        subpaths.push(
          `M ${wound[0].x} ${wound[0].y} ` +
            wound.slice(1).map((p) => `L ${p.x} ${p.y}`).join(" ") +
            " Z",
        );
      });
      if (!subpaths.length) return;

      this.page.drawSvgPath(subpaths.join(" "), {
        color: toRgb(primitive.color),
        opacity: PdfSink.alpha(primitive),
        borderWidth: 0,
        // drawSvgPath treats its coordinates as Y-DOWN from the anchor, so the
        // anchor is placed at the page's top edge to cancel the flip.
        x: 0,
        y: this.page.getHeight(),
      });
      return;
    }

    if (primitive.kind === "raster") {
      this.drawRaster(primitive);
      return;
    }
    if (primitive.kind === "text") {
      this.drawText(primitive);
      return;
    }
    // ⚠⚠ **THE TAIL USED TO ASSUME TEXT.** Every sink here is a chain of `if`s,
    // and whatever fell past them went to the text path unchecked.
    //
    // ⚠ **This sink was in fact already safe, and it is worth saying WHY rather
    // than leaving the guard looking redundant.** Measured 2026-09-06 by adding
    // a fourth member and reverting: the tail hands the whole primitive to a
    // function typed `PlotText`, and `PlotText | PlotRaster` is not assignable
    // to `PlotText` — the `kind` discriminant alone settles it, whatever fields
    // the new member has. **The protection is the parameter type, not the
    // property reads.** A tail that used the fields inline, or one typed loosely
    // enough to take either, would have had none.
    //
    // ⚠⚠ `plotSheet`'s transform had NONE, and that is the case this rule
    // exists for: it spreads the primitive into an object literal, so a
    // text-shaped member compiled clean there while failing in all three sinks.
    //
    // ⚠ Compile-time only, and deliberately not a throw: `PlotPrimitive` is
    // closed, so this is unreachable at runtime, and a sink that crashes mid
    // sheet is worse than one that omits a shape. The value is that adding a
    // member fails HERE, by name, in every sink at once.
    const never: never = primitive;
    void never;
  }

  /**
   * A raster page (§7.5b's underlay).
   *
   * ⚠⚠ **A CONCATENATED MATRIX, not `drawImage`'s x/y/width/height/rotate.**
   * Those cannot express a MIRROR — there is no flip option — and a page carries
   * one. Mapping the unit square onto the four placed corners handles rotation
   * and reflection together, because a reflection is just a negative
   * determinant, and it is the same corner maths `plotExtents` measures with:
   * the paper and the sheet's own extent cannot disagree.
   *
   * ⚠ The image resolves through a lookup prepared BEFORE the walk. `embedPng`
   * is async and this method is not — the same reason `faceFor` exists.
   */
  private drawRaster(r: PlotRaster): void {
    const image = this.imageFor?.(r);
    if (!image) return;
    const [c0, c1, , c3] = placedCorners(r).map(this.toPage);
    this.page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(c1.x - c0.x, c1.y - c0.y, c3.x - c0.x, c3.y - c0.y, c0.x, c0.y),
    );
    // ⚠ The UNIT SQUARE: a PDF image occupies [0,1]² and the matrix above places
    // it, so the size lives in one place rather than two that can disagree.
    // ⚠ MULTIPLIED: `fade` and §7.1's transparency are two quantities, and a
    // PDF `ca` replaces rather than composes — see `alpha`. The screen does the
    // same multiplication in `entityRenderer.drawUnderlay`.
    this.page.drawImage(image, {
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      opacity: r.fade * (1 - (r.transparency ?? 0)),
    });
    this.page.pushOperators(popGraphicsState());
  }

  pushClip(loop: readonly Point[]): void {
    const corners = loop.map(this.toPage);
    if (corners.length < 3) {
      // Still a state to pop: `plotSheet` pairs every push with a pop, and a
      // sink that skipped one would unbalance the stack for everything after it.
      this.page.pushOperators(pushGraphicsState());
      return;
    }
    this.page.pushOperators(
      pushGraphicsState(),
      moveTo(corners[0].x, corners[0].y),
      ...corners.slice(1).map((c) => lineTo(c.x, c.y)),
      closePath(),
      clip(),
      // The path was built only to define the clip; `endPath` discards it so it
      // is not also stroked.
      endPath(),
    );
  }

  popClip(): void {
    this.page.pushOperators(popGraphicsState());
  }

  private drawGradientFill(
    loops: readonly (readonly Point[])[],
    bounds: { minX: number; minY: number; maxX: number; maxY: number },
    gradient: HatchGradient,
    opacity: number | undefined,
  ): void {
    const clipOps = [pushGraphicsState()];
    let hasLoop = false;
    loops.forEach((loop, index) => {
      const pts = loop.map(this.toPage);
      if (pts.length < 3) return;
      hasLoop = true;
      const ccw = signedArea(pts) >= 0;
      const wound = index === 0 ? (ccw ? pts : [...pts].reverse()) : ccw ? [...pts].reverse() : pts;
      clipOps.push(moveTo(wound[0].x, wound[0].y));
      for (let i = 1; i < wound.length; i++) clipOps.push(lineTo(wound[i].x, wound[i].y));
      clipOps.push(closePath());
    });
    if (!hasLoop) return;
    clipOps.push(clip(), endPath());
    this.page.pushOperators(...clipOps);

    const geom = gradientGeometry(bounds, gradient);
    const steps = 24;
    const minP = this.toSvg({ x: bounds.minX, y: bounds.maxY });
    const maxP = this.toSvg({ x: bounds.maxX, y: bounds.minY });
    const boxW = Math.max(1, Math.abs(maxP.x - minP.x));
    const boxH = Math.max(1, Math.abs(maxP.y - minP.y));

    if (geom.radial) {
      const c0 = this.toPage(geom.p0);
      const cCenter = this.toPage(geom.center);
      const cEdge = this.toPage(geom.p1);
      const rMax = Math.max(1, Math.hypot(cEdge.x - cCenter.x, cEdge.y - cCenter.y));
      const pad = 4;
      this.page.drawRectangle({
        x: Math.min(cCenter.x - rMax, c0.x - rMax, minP.x, maxP.x) - pad,
        y: Math.min(cCenter.y - rMax, c0.y - rMax) - pad,
        width: Math.max(boxW, rMax * 2) + Math.abs(cCenter.x - c0.x) + pad * 2,
        height: Math.max(boxH, rMax * 2) + pad * 2,
        color: toRgb(gradientColorAt(gradient, 1)),
        ...(opacity !== undefined ? { opacity } : {}),
        borderWidth: 0,
      });
      for (let i = steps - 1; i >= 0; i--) {
        const u = i / steps;
        const r = Math.max(0.5, rMax * ((i + 1) / steps));
        const cx = c0.x + (cCenter.x - c0.x) * u;
        const cy = c0.y + (cCenter.y - c0.y) * u;
        this.page.drawCircle({
          x: cx,
          y: cy,
          size: r,
          color: toRgb(gradientColorAt(gradient, u)),
          ...(opacity !== undefined ? { opacity } : {}),
          borderWidth: 0,
        });
      }
    } else {
      const a = this.toSvg(geom.p0);
      const b = this.toSvg(geom.p1);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.max(1e-3, Math.hypot(dx, dy));
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      const halfPerp = Math.hypot(boxW, boxH) + 8;
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps - 0.002;
        const t1 = (i + 1) / steps + 0.002;
        const s0 = { x: a.x + dx * t0, y: a.y + dy * t0 };
        const s1 = { x: a.x + dx * t1, y: a.y + dy * t1 };
        const q = [
          { x: s0.x - nx * halfPerp, y: s0.y - ny * halfPerp },
          { x: s1.x - nx * halfPerp, y: s1.y - ny * halfPerp },
          { x: s1.x + nx * halfPerp, y: s1.y + ny * halfPerp },
          { x: s0.x + nx * halfPerp, y: s0.y + ny * halfPerp },
        ];
        const path = `M ${q[0].x} ${q[0].y} L ${q[1].x} ${q[1].y} L ${q[2].x} ${q[2].y} L ${q[3].x} ${q[3].y} Z`;
        this.page.drawSvgPath(path, {
          color: toRgb(gradientColorAt(gradient, (i + 0.5) / steps)),
          ...(opacity !== undefined ? { opacity } : {}),
          borderWidth: 0,
          x: 0,
          y: this.page.getHeight(),
        });
      }
    }
    this.page.pushOperators(popGraphicsState());
  }

  /** ⚠ `txt`, not `t` — this file imports the translator; see `mesh.ts`. */
  private drawText(txt: PlotText): void {
    // No size floor here: `plotSheet` drops text too small to plot, on the
    // PAPER, so that the preview canvas drops exactly the same glyphs.
    const size = this.length(txt.height);
    const at = this.toPage(txt.at);
    const color = toRgb(txt.color);
    // ⚠ **Made plottable BEFORE measuring**, not after: `widthOfTextAtSize`
    // encodes too, so a character the font cannot take throws in the measurement
    // rather than in the drawing, and a mask sized from the original string
    // would not match the line that gets painted.
    const safe = plotSafeText(txt.content);
    for (const r of safe.replaced) {
      if (this.seen.has(r.from)) continue;
      this.seen.add(r.from);
      this.replaced.push(r);
    }
    const plotted: PlotText = safe.text === txt.content ? txt : { ...txt, content: safe.text };

    /**
     * ⚠⚠ **Resolved BEFORE measuring.** A bold face is wider than a regular
     * one, so measuring with Helvetica and drawing in Helvetica-Bold would
     * centre every heading off its own centre and size every mask too small —
     * the second half of this defect, and the half that survives "the text
     * looks bold now".
     */
    /**
     * ⚠ One resolver for every segment, including the empty format — which is
     * the whole string on a text with no runs, and the gaps between runs on one
     * that has them. **The note above is now per RUN rather than per style**,
     * and it is the same argument at a finer grain.
     */
    const faceOfSegment = (format: RunFormat): PDFFont =>
      this.faceFor(faceOf(plotted, format));
    /*
     * ⚠⚠ Which families plotted in a LOOK-ALIKE is recorded by `faceFor` in
     * `composePage`, not here. This used to push every text whose family the
     * standard fourteen do not name — whether or not the pre-pass had EMBEDDED
     * the real face — so a Linux plot that carried Liberation Sans said it had
     * plotted "in place of" Liberation Sans (measured 2026-09-30). `faceFor` is
     * the one place that knows which face a string was actually drawn in, and it
     * runs only for text that is drawn, so it is still "what reached the paper".
     */

    /**
     * ⚠⚠ Measured in the SEGMENT'S OWN face, which is the note four lines above
     * this one applied per run rather than per style. Measuring a bold word in
     * the regular face centres the line off its own centre and sizes the mask
     * too small — and it also advances the pen wrongly, so every segment after
     * the bold one lands in the wrong place.
     */
    const layout = plotTextLayout(plotted, size, (line, s, format) =>
      faceOfSegment(format ?? {}).widthOfTextAtSize(line, s),
    );

    /**
     * §8.2's background mask, in PAPER white.
     *
     * The colour is the SHEET rather than a stored value, which is the same rule
     * the screen follows — §8.2 says the fill matches the background, and on a
     * plot the background is the paper. Drawn before every line so a multi-line
     * block masks as one region rather than striping.
     *
     * ⚠ MONOCHROME does not change it. A plot style that renders everything black
     * (§13.1b) is about the INK; the paper is still paper, and masking with black
     * would replace the readability problem with a solid bar.
     */
    /**
     * ⚠⚠ **The text's own frame as a MATRIX, rather than each offset rotated by
     * hand.** The previous form placed every line with a `place(dx, dy)` helper
     * and passed `rotate` to pdf-lib per call, which can move an anchor and
     * cannot reshape a glyph — so §8.2's width factor and oblique angle had
     * nowhere to go, and a condensed style plotted 25% wider than it drew.
     *
     * A concatenated matrix is what the canvas sink has always had, and having
     * both sinks establish the frame the same way is the point: the numbers
     * come from one shared `plotTextTransform`, and what differs between them
     * is only how a frame is spelled.
     *
     * ⚠ **Rotation is CCW here and the page is Y-UP**, the same convention as
     * world space — so unlike the canvas there is no flip to undo, and the
     * layout's offsets go in unchanged.
     */
    const shape = plotTextTransform(txt);
    const cos = Math.cos(txt.rotation);
    const sin = Math.sin(txt.rotation);
    this.page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(cos, sin, -sin, cos, at.x, at.y),
    );
    if (shape.active) {
      this.page.pushOperators(concatTransformationMatrix(shape.scaleX, 0, shape.shear, 1, 0, 0));
    }

    if (layout.mask) {
      this.page.drawRectangle({
        x: layout.mask.x,
        y: layout.mask.y,
        width: layout.mask.width,
        height: layout.mask.height,
        color: rgb(1, 1, 1),
        // ⚠ The MASK takes the transparency too. §8.2's mask exists to keep
        // geometry behind the text readable, so an opaque white box under
        // half-transparent glyphs would hide more than the glyphs show — and
        // it would be the one part of the object that ignored the property.
        opacity: PdfSink.alpha(txt),
      });
    }

    for (const line of layout.lines) {
      for (const seg of line.segments) {
        const face = faceOf(plotted, seg.format);
        const pdfFont = faceOfSegment(seg.format);
        const x = line.dx + seg.dx;
        this.page.drawText(seg.text, {
          x,
          y: line.dy,
          // ⚠ `seg.size` rather than `size`: a run's `heightFactor` is already
          // folded in by the layout, and re-applying it here would square it.
          size: seg.size,
          font: pdfFont,
          color,
          opacity: PdfSink.alpha(txt),
        });
        /**
         * §8.2's underline. ⚠ **The page is Y-UP**, so "below the baseline"
         * SUBTRACTS the offset — the canvas sink adds it, because its text frame
         * is flipped. `underlineMetrics` returns an unsigned distance precisely
         * so neither sink inherits the other's convention.
         *
         * ⚠ Width from the SAME font object that drew the glyphs, not from a
         * re-resolved one: a bold run is wider than the plain face, and
         * measuring with the wrong one is the defect `plotText`'s docblock
         * describes for masks and centring.
         */
        if (face.underline) {
          const { offset, weight } = underlineMetrics(seg.size);
          this.page.drawRectangle({
            x,
            y: line.dy - offset,
            width: pdfFont.widthOfTextAtSize(seg.text, seg.size),
            height: weight,
            color,
            opacity: PdfSink.alpha(txt),
          });
        }
      }
    }
    this.page.pushOperators(popGraphicsState());
  }
}

/**
 * Plot one layout to PDF bytes.
 *
 * Paper-space entities go straight onto the page at 1:1. Each viewport's model
 * geometry is transformed by the viewport's own matrix and CLIPPED to its
 * window, because model geometry spilling across the sheet is the one way a
 * plot can be catastrophically wrong while looking almost right.
 */
export interface PlotPdfResult {
  bytes: Uint8Array;
  /**
   * What the sheet could not carry exactly, one line per kind — `exportDxf`'s
   * `degraded`, and the same rule (§13.2): a loss is reported, never silent and
   * never fatal. Empty for a sheet that plotted as drawn.
   */
  degraded: string[];
}

/**
 * One SHEET onto one PAGE of a document that may hold several.
 *
 * ⚠⚠ **Extracted so a set and a single sheet cannot come out differently.**
 * Printing a set was the moment this file grew a second caller, and a second
 * composer beside it would be the screen-vs-plot seam again in a third place —
 * both halves internally correct and nothing comparing them. `plotLayoutToPdf`
 * is now one call to this, so a one-sheet plot is a one-page set by
 * construction.
 *
 * ⚠ The FACES are the document's, not the page's: the same map is passed for
 * every sheet, so a forty-sheet set embeds Helvetica once rather than forty
 * times.
 */
async function composePage(
  doc: PDFDocument,
  faces: Map<StandardFonts, PDFFont>,
  /**
   * Real embedded faces, keyed family+bold+italic.
   *
   * ⚠ Shared across a SET for the same reason `faces` is: a forty-sheet issue
   * must embed each face once, not forty times. Subsetting makes each copy
   * small, not free.
   */
  real: Map<string, PDFFont>,
  /**
   * Faces the host resolved to something else, by `realKey`, as the note's
   * `[asked, got]`. ⚠ Recorded at EMBEDDING, reported only if `used.real` has
   * the key — see `FacesUsed`.
   */
  substitutedFaces: Map<string, readonly [string, string]>,
  /**
   * Style stacks (lower-cased) whose face forbids embedding, to the font's name.
   * Shared across a set, so forty sheets say it once.
   */
  restrictedFamilies: Map<string, string>,
  /** What the walk actually drew text in — see `FacesUsed`. Shared across a set. */
  used: FacesUsed,
  drawing: Drawing,
  layout: Layout,
  options: PlotOptions = {},
  /** ⚠ Prepared before the walk — see `PlotSetOptions`. */
  set: PlotSetOptions = {},
  images: Map<Uint8Array, PDFImage> = new Map(),
): Promise<string[]> {
  const unit = options.pointsPerPaperUnit ?? POINTS_PER_INCH;
  const factor = options.outputScale ?? 1;
  // The PAGE is the window when there is one, and the whole sheet otherwise.
  // Everything outside it is off the media box, which is what makes a windowed
  // plot a crop rather than a second clipping rule to get wrong.
  const page_ = plotPageRect(layout, options.window);
  const sheetW = page_.max.x - page_.min.x;
  const sheetH = page_.max.y - page_.min.y;

  /**
   * ⚠⚠ **The page is the PAPER when one is given, and the sheet otherwise.**
   * With no paper and no scale this is exactly what it always was — which is
   * what keeps `plotActualSize.test.ts` meaningful rather than merely passing.
   */
  const paperW = options.paper?.width ?? sheetW * factor;
  const paperH = options.paper?.height ?? sheetH * factor;

  const page = doc.addPage([paperW * unit, paperH * unit]);

  /**
   * ⚠⚠ **`sheetOriginOnPage` decides this, not arithmetic written out here.**
   * It used to be spelled out — `page_.min.x - (paperW / factor - sheetW) / 2` —
   * beside a portable function that said the same thing for the preview. Two
   * copies of "where does the sheet sit on the paper" is the seam that painted a
   * blank page once already, and Plot offset would have put a second answer into
   * each of them.
   *
   * ⚠ Expressed as an ORIGIN shift rather than a page transform, because the
   * sink already subtracts an origin in paper units — one mechanism, not two.
   * The shared function answers in PAGE units, so it divides back out by the
   * factor to become the sheet-space origin the sink subtracts.
   */
  const on = sheetOriginOnPage(
    { min: { x: 0, y: 0 }, max: { x: paperW, y: paperH } },
    page_,
    factor,
    options.placement ?? CENTERED,
  );
  const originX = page_.min.x - on.x / factor;
  const originY = page_.min.y - on.y / factor;

  /**
   * ⚠⚠ **Every face the drawing's styles ask for, embedded BEFORE the walk.**
   * `plotSheet` is synchronous and `embedFont` is not, so a sink that embedded
   * on demand would have to be async all the way down — through the shared walk
   * the preview canvas also uses, to make one file await something a canvas
   * never will.
   *
   * ⚠ **The style TABLE rather than the plotted text**, which over-embeds a
   * face belonging to a style nothing on this sheet uses. That costs a font
   * dictionary — the standard 14 are referenced by name, not embedded as
   * binaries — and the alternative is walking the sheet twice to find out.
   */
  const styles = drawing.textStyles();

  /**
   * ⚠⚠ **THE REAL FONT FIRST, and the standard fourteen as the floor.**
   *
   * Before this, a style naming a family outside the standard fourteen plotted
   * in a Helvetica look-alike and the sheet said so. That is honest and it is
   * not the lettering on screen — which is the one thing this whole
   * screen-vs-plot seam exists to keep true.
   *
   * ⚠ **The screen resolves against the same fonts the host searches** —
   * fontconfig on Linux, the OS's installed set on macOS and Windows — so
   * embedding what the host finds is what makes the two agree. `Arial` coming back as
   * `Liberation Sans` is not a miss: it is metric-compatible, it is what the
   * canvas drew, and the only thing owed is to SAY so.
   *
   * ⚠ Keyed by family+bold+italic so a set embeds each face once, exactly as the
   * standard ones are — a forty-sheet issue must not carry forty copies.
   */
  for (const st of styles) {
    if (!st.font) continue;
    const key = realKey(st.font, st.bold ?? false, st.italic ?? false);
    if (real.has(key) || !options.loadFont) continue;
    const hit = await options.loadFont(st.font, st.bold ?? false, st.italic ?? false);
    if (!hit) continue;
    /**
     * ⚠⚠ **The font's own EMBEDDING PERMISSION, before anything is copied.**
     * OS/2 `fsType` — Redline's rule, forked into `fontEmbedding.ts` so the two
     * apps agree. A *Restricted License* face may be drawn here and may not
     * leave in a document, so it is NOT embedded: its text plots in a standard
     * face and the sheet SAYS which font and why (§13.2 — say it, don't refuse).
     *
     * ⚠ Checked HERE because both hosts' bytes arrive here — Linux's `fc-match`
     * and macOS/Windows' installed-font resolver alike.
     *
     * ⚠ `null` — bytes that are not one readable face — falls back too, the
     * way a face fontkit cannot parse always has: never "installable" for bytes
     * the check could not read.
     */
    const permission = embeddingOf(hit.bytes);
    if (!permission) continue;
    if (!permission.embeddable) {
      restrictedFamilies.set(st.font.toLowerCase(), hit.matched || primaryFamily(st.font));
      continue;
    }
    try {
      /**
       * ⚠⚠ **SUBSET TRUETYPE, EMBED CFF/OPENTYPE WHOLE — measured with
       * `pdffonts`, not guessed.** pdf-lib's subsetter corrupts a CFF face:
       * poppler reads the result as **"Syntax Error: Embedded font file may be
       * invalid"**. The same font embedded whole renders correctly — checked by
       * rasterising the page and reading the text. TrueType subsets cleanly
       * either way.
       *
       * ⚠ The whole face used to draw a WARNING too ("mismatch between font
       * type and embedded font file"): pdf-lib declared it as TrueType. That
       * was not a quirk to live with; `declareWholeOpenTypeCff` declares it as
       * the OpenType/CFF it is, and poppler is silent (2026-10-02).
       *
       * ⚠ Subsetting is not cosmetic: the same sheet is **8.6 KB** subsetted
       * against **226 KB** whole, and a forty-sheet set multiplies that. So it
       * stays on wherever it is safe.
       *
       * ⚠⚠ **The error was found only because stderr was NOT suppressed.** The
       * first check ran `pdffonts … 2>/dev/null` and printed a clean font table
       * over a broken file — the same shape as `distrobox … | tail -N
       * < /dev/null`, in this repo's own handoff, on the same day.
       */
      // ⚠ fsType bit 8 forbids SUBSETTING: such a face goes in whole — the
      // licence's other half, and the same answer CFF already gets.
      const cff = isCffFont(hit.bytes);
      const embedded = await doc.embedFont(hit.bytes, { subset: !cff && !permission.noSubset });
      if (cff) declareWholeOpenTypeCff(embedded);
      real.set(key, embedded);
      /**
       * ⚠⚠ **Compared with the FIRST family, never the whole stack.** `st.font`
       * is a CSS stack, and a matched family is never equal to a stack — so the
       * shipped `Standard` style resolving to exactly the Helvetica Neue it asks
       * for reported *"Helvetica Neue" plotted as "Helvetica Neue"* on every Mac
       * plot, the day the Mac could first find a font at all (2026-09-30). The
       * same false note fired on Linux for any stack whose first family was
       * installed. `primaryFamily` is what the note prints as "asked", so it is
       * what "asked" must be compared as.
       */
      if (hit.matched && hit.matched.toLowerCase() !== primaryFamily(st.font).toLowerCase()) {
        substitutedFaces.set(key, [primaryFamily(st.font), hit.matched]);
      }
    } catch {
      // ⚠ A face `fontkit` cannot parse falls back to the standard fourteen
      // rather than failing the plot. A sheet in the wrong face beats no sheet.
    }
  }

  /**
   * ⚠⚠ **EVERY WEIGHT AND SLANT of every style's family, not just the one the
   * style chose.** §8.2's runs are a DELTA: a run may turn bold inside a style
   * that is regular, so the face it needs is one no style asks for and the
   * pre-pass would never have embedded it. The text would then plot in the
   * fallback — bold text in a look-alike, which is the failure this whole
   * pre-pass exists to prevent, arriving one level down.
   *
   * ⚠ **It costs a font DICTIONARY, not a binary.** These are the standard
   * fourteen, referenced by name; `facesNeeded` dedupes, and the four
   * combinations of one family collapse to at most four names. That is the same
   * trade the note above already accepted for styles nothing on the sheet uses.
   *
   * ⛔ **STATED LIMIT: a run naming a different FAMILY still falls back.** A
   * `\fCentury Gothic|b1|i0;` in a drawing whose styles never mention Century
   * Gothic asks for a face the style table cannot predict, and finding it would
   * mean walking every text entity before the walk that draws them — the second
   * pass the note above declined. It plots in a look-alike and
   * `fontSubstitutionNote` SAYS so, which is the honest half; it is not silent,
   * which is what this change was for.
   */
  const runVariants = styles.flatMap((st) =>
    [false, true].flatMap((bold) =>
      [false, true].map((italic) => ({ family: st.font, bold, italic })),
    ),
  );
  for (const f of facesNeeded(runVariants)) {
    // ⚠ Only what this document does not already carry — see the note above.
    if (!faces.has(f)) faces.set(f, await doc.embedFont(f));
  }
  // ⚠ A sheet whose styles ask for no Helvetica still needs a fallback, and a
  // set's first sheet must not decide what its fifth falls back to.
  if (!faces.has(StandardFonts.Helvetica)) {
    faces.set(StandardFonts.Helvetica, await doc.embedFont(StandardFonts.Helvetica));
  }
  const fallback = faces.get(StandardFonts.Helvetica)!;
  /** Families drawn in a standard look-alike on this sheet — see `faceFor`. */
  const fellBack = new Set<string>();
  /**
   * ⚠⚠ **Keyed by a RESOLVED FACE rather than by a `PlotText`.** §8.2's runs
   * mean one text can need several faces, so a resolver that took the whole
   * primitive could only ever answer for its STYLE — which is precisely how the
   * plot came to drop per-run formatting silently. `faceOf` is the one place a
   * run's delta is applied, and both sinks ask it the same question.
   */
  const faceFor = (want: ResolvedFace): PDFFont => {
    if (!want.family) return fallback;
    // ⚠ The real face wins where there is one — see the pre-pass above.
    const key = realKey(want.family, want.bold, want.italic);
    const embedded = real.get(key);
    if (embedded) {
      used.real.add(key);
      return embedded;
    }
    if (restrictedFamilies.has(want.family.toLowerCase())) used.restricted.add(want.family.toLowerCase());
    const { face: chosen, exact } = standardFaceFor({
      family: want.family,
      bold: want.bold,
      italic: want.italic,
    });
    // A look-alike: a family the standard fourteen do not name, drawn in one of
    // them. ⚠ A RESTRICTED family is left out — it has its own note, which says
    // why, and two sentences about one font is one too many.
    if (!exact && !restrictedFamilies.has(want.family.toLowerCase())) fellBack.add(want.family);
    // ⚠ A face the pre-pass did not reach — a style deleted between the table
    // read and the walk — plots in the fallback rather than throwing. A missing
    // note on a sheet is worse than one in the wrong face.
    return faces.get(chosen) ?? fallback;
  };

  // ⚠ The weight factor is the OUTPUT scale or nothing — never the drawing
  // scale, which is a different number that is also true of this sheet.
  // ⚠ And NEVER when lineweights are OFF: every line is then the hairline,
  // and a hairline scaled down is a line the device may not draw at all.
  const weightScale = options.scaleLineweights && options.lineweights !== false ? factor : 1;
  const sink = new PdfSink(
    page,
    faceFor,
    unit * factor,
    { x: originX, y: originY },
    weightScale,
    // ⚠ By BYTES identity: a `PlotRaster` carries no id, and the bytes are the
    // one thing the primitive and the prepared page certainly share.
    (r) => images.get(r.bytes) ?? null,
  );
  plotSheet(drawing, layout, sink, {
    ...inkOptions(options),
    pointsPerPaperUnit: unit,
    underlayImage: set.underlayImage,
  });

  /**
   * §13.1a's plot stamp, laid on the PAGE after the sheet is composed.
   *
   * ⚠⚠ **DELIBERATELY NOT THROUGH `sink`.** The sink draws in SHEET space —
   * offset by the sheet's origin on the paper and scaled by `factor` — so a
   * stamp emitted through it would move with the plot offset and shrink with a
   * fit, ending up somewhere other than the corner of the paper it names. The
   * stamp belongs to the PAPER; `unit` alone converts it.
   *
   * ⚠ And it is drawn LAST, so it sits over the sheet rather than under it in
   * the one case that matters — a stamp under a border is a stamp nobody reads.
   */
  if (options.stamp) {
    const text = stampText(options.stamp, options.stampValues ?? {});
    if (text) {
      const at = stampPlacement(options.stamp, paperW, paperH);
      const size = at.height * unit;
      /**
       * ⚠ **The standard face, deliberately, and NOT the drawing's lettering.**
       * A stamp is the plotting system annotating its own output — other CAD
       * programs give `PLOTSTAMP` its own font for the same reason — and one of the
       * base fourteen is the only face a PDF is guaranteed to render without being
       * embedded. Verified on a real plot: the sheet's own style resolved to
       * Nimbus Sans and the stamp still read correctly in Helvetica.
       *
       * ⚠ It follows that a stamp cannot be lost to a font failure, which is
       * the point: the line that says WHICH print this is must survive whatever
       * happened to the drawing's text.
       */
      const face = fallback;
      // ⚠ The WIDTH is measured HERE, by the face that will actually draw it,
      // and only ever runs the text inward from an anchor the shared rule fixed.
      // That is why `stampPlacement` never asks for a width: the preview's
      // measurement differs and must be allowed to.
      const w = face.widthOfTextAtSize(text, size);
      page.drawText(text, {
        x: at.hAlign === "right" ? at.x * unit - w : at.x * unit,
        // pdf-lib places a BASELINE. At the foot of the page that is the margin
        // itself, so descenders dip into it; at the head the text has to hang a
        // full size below the edge or it would be drawn off the media box.
        y: at.vAlign === "top" ? at.y * unit - size : at.y * unit,
        size,
        font: face,
        color: rgb(0, 0, 0),
      });
    }
  }

  const notes = [
    substitutionNote(sink.replaced),
    // ⚠ The FIRST family of each stack, as every other font note prints it —
    // `fontFamily.ts` records the same whole-stack defect in the other note.
    fontSubstitutionNote([...fellBack].map(primaryFamily)),
  ];
  return notes.filter((n): n is string => n !== null);
}

/** One sheet, one page — the shape every caller had before sets existed. */
export async function plotLayoutToPdf(
  drawing: Drawing,
  layout: Layout,
  options: PlotOptions = {},
  /** ⚠ Forwarded, so the single-sheet door is not a door the note misses. */
  set: PlotSetOptions = {},
): Promise<PlotPdfResult> {
  return plotLayoutsToPdf(drawing, [{ layout, options }], set);
}

/**
 * A SET — several sheets, one file, each page at its own size.
 *
 * ⚠⚠ **Each sheet carries its OWN options** (decided 2026-08-12, asked with the
 * alternatives beside it), because that is what a named library of page setups
 * is for: forty sheets issue the way each was set up, in one job. A set may
 * therefore mix page sizes in one PDF, which is legal and is what a real bid set
 * looks like when the detail sheet is smaller — the caller says so rather than
 * this refusing it.
 *
 * ⚠ **The order is the order given.** `parsePageRange` keeps duplicates and does
 * not sort, because `3,1,3` is a stack a drafter asked for; sorting here would
 * quietly disagree with the numbers they typed.
 */
/**
 * What a whole PLOT knows that one sheet does not.
 *
 * ⚠⚠ **Plain data only — no `io/` type crosses this boundary.** The pages are
 * rasterised and encoded by `io/underlayPlot.ts`, because `engine/` may not
 * import a PDF reader; what arrives here is bytes and numbers, which this module
 * already understands. A `PreparedUnderlays` would have been a leak; a
 * `number[]` is not.
 */
export interface PlotSetOptions {
  /** The page for one underlay entity — see `PlotContext.underlayImage`. */
  underlayImage?: PlotContext["underlayImage"];
  /**
   * Every distinct page that lookup can return.
   *
   * ⚠ **Needed because `embedJpg` is async and the walk is not.** Each is
   * embedded before composing and resolved by BYTES identity during, which is
   * the shape this file already uses for faces.
   */
  underlayPages?: readonly { bytes: Uint8Array; mime: "image/png" | "image/jpeg" }[];
  /**
   * The §13.2 clamp: what was aimed for, and what each clamped page reached.
   *
   * ⚠ **One field, so a target cannot arrive without its pages or a page
   * without its target.** Two optional fields would let a caller supply the dpi
   * list and no target, and the note would then have to invent the number it
   * compares against — which is the defect this sentence was reworded to remove.
   */
  clampedUnderlays?: { targetDpi: number; reached: readonly number[] };
  /**
   * Optional explicit drawing base unit for Redline auto-calibration PDF metadata
   * (`PlotPdfMetadata`). Inferred from `pointsPerPaperUnit` when omitted.
   */
  units?: BaseUnit | string;
  /** Optional document title written into the PDF Info dictionary. */
  title?: string;
}

/**
 * Per-sheet calibration metadata embedded in PDF Keywords so Amalgative Redline
 * auto-calibrates measurement scale and auto-labels sheet pages on open.
 */
export interface PlotPdfSheetMeta {
  readonly page: number;
  readonly name: string;
  readonly paper: string;
  readonly widthIn: number;
  readonly heightIn: number;
  readonly scale: number;
}

/** Parsed calibration metadata extracted from a Draft-plotted PDF's Keywords. */
export interface PlotPdfMetadata {
  readonly version: "v1";
  readonly units: string;
  readonly sheets: readonly PlotPdfSheetMeta[];
}

function inferUnitFromPointsPerUnit(ppu: number): BaseUnit {
  if (Math.abs(ppu - POINTS_PER_INCH / 25.4) < 0.05) return "millimeters";
  if (Math.abs(ppu - POINTS_PER_INCH / 2.54) < 0.05) return "centimeters";
  if (Math.abs(ppu - (POINTS_PER_INCH * 100) / 2.54) < 0.5) return "meters";
  return "inches";
}

function primaryViewportScale(layout: Layout): number {
  let bestArea = -1;
  let bestScale = 1;
  for (const e of layout.space.all()) {
    if (e.type !== "viewport") continue;
    const area = Math.abs(e.width * e.height);
    if (area > bestArea && Number.isFinite(e.scale) && e.scale > 0) {
      bestArea = area;
      bestScale = e.scale;
    }
  }
  return bestScale;
}

function resolvePaperName(paper: PaperSize, base: BaseUnit): string | undefined {
  const sizes = allPaperSizes();
  for (const [name, stock] of Object.entries(sizes)) {
    const p = paperSizeIn(stock, base);
    if (
      (Math.abs(p.width - paper.width) < 1e-3 && Math.abs(p.height - paper.height) < 1e-3) ||
      (Math.abs(p.width - paper.height) < 1e-3 && Math.abs(p.height - paper.width) < 1e-3)
    ) {
      return name;
    }
  }
  return undefined;
}

/**
 * Build structured Redline auto-calibration & sheet metadata for a plotted set.
 */
export function buildPlotPdfMeta(
  _drawing: Drawing,
  sheets: readonly { layout: Layout; options?: PlotOptions }[],
  unitsHint?: string,
): PlotPdfMetadata {
  const firstPpu = sheets[0]?.options?.pointsPerPaperUnit ?? POINTS_PER_INCH;
  const inferred = inferUnitFromPointsPerUnit(firstPpu);
  const units = unitsHint || inferred;
  const round4 = (n: number) => Math.round(n * 10000) / 10000;
  const round6 = (n: number) => Math.round(n * 1_000_000) / 1_000_000;
  const sheetEntries: PlotPdfSheetMeta[] = sheets.map((s, idx) => {
    const opts = s.options ?? {};
    const unit = opts.pointsPerPaperUnit ?? POINTS_PER_INCH;
    const factor = opts.outputScale ?? 1;
    const rect = plotPageRect(s.layout, opts.window);
    const sheetW = rect.max.x - rect.min.x;
    const sheetH = rect.max.y - rect.min.y;
    const paperW = opts.paper?.width ?? sheetW * factor;
    const paperH = opts.paper?.height ?? sheetH * factor;
    const base = inferUnitFromPointsPerUnit(unit);
    const paperLabel = resolvePaperName(s.layout.paper, base) ?? `${round4(paperW)}x${round4(paperH)}`;
    const vpScale = primaryViewportScale(s.layout) * factor;
    return {
      page: idx + 1,
      name: s.layout.name,
      paper: paperLabel,
      widthIn: round4((paperW * unit) / POINTS_PER_INCH),
      heightIn: round4((paperH * unit) / POINTS_PER_INCH),
      scale: round6(vpScale > 0 ? vpScale : 1),
    };
  });
  return {
    version: "v1",
    units,
    sheets: sheetEntries,
  };
}

/**
 * Parse `PlotPdfMetadata` back from a PDF's Keywords string (`PDFDocument.getKeywords()`).
 * Returns `null` when the PDF was not tagged with Draft calibration tokens.
 */
export function parsePlotPdfMeta(keywords: string | undefined): PlotPdfMetadata | null {
  if (!keywords) return null;
  const tokens = keywords.trim().split(/[\s,;]+/);
  let version: string | null = null;
  let units = "inches";
  let sheetsRaw: string | null = null;
  for (const tok of tokens) {
    if (tok.startsWith("amalgative:draft-meta=")) {
      version = tok.slice("amalgative:draft-meta=".length);
    } else if (tok.startsWith("amalgative:units=")) {
      units = decodeURIComponent(tok.slice("amalgative:units=".length));
    } else if (tok.startsWith("amalgative:sheets=")) {
      sheetsRaw = tok.slice("amalgative:sheets=".length);
    }
  }
  if (version !== "v1" || !sheetsRaw) return null;
  try {
    const decoded = decodeURIComponent(sheetsRaw);
    const parsed = JSON.parse(decoded);
    if (!Array.isArray(parsed)) return null;
    const sheets: PlotPdfSheetMeta[] = parsed.filter(
      (x): x is PlotPdfSheetMeta =>
        !!x &&
        typeof x === "object" &&
        typeof (x as PlotPdfSheetMeta).page === "number" &&
        typeof (x as PlotPdfSheetMeta).name === "string" &&
        typeof (x as PlotPdfSheetMeta).paper === "string" &&
        typeof (x as PlotPdfSheetMeta).widthIn === "number" &&
        typeof (x as PlotPdfSheetMeta).heightIn === "number" &&
        typeof (x as PlotPdfSheetMeta).scale === "number",
    );
    return { version: "v1", units, sheets };
  } catch {
    return null;
  }
}

/**
 * The §13.2 line for underlay pages that could not reach the target, or null.
 *
 * ⚠⚠ **Built HERE, once, beside the other `degraded` lines — never in the
 * commands.** `printPlot` and `writePlot` are two doors onto the same plot, and
 * a note built by each is correct on the day both are written and wrong the
 * first time somebody adds a third. **Nothing would say so: a missing line looks
 * exactly like a plot that had nothing to report.**
 *
 * ⚠⚠ **`min`, and the plural's wording is what makes that honest.** Several
 * pages clamp by different amounts, so no single figure describes them — the
 * plural says *"at {actual} dpi OR BELOW"*, and the only figure that sentence
 * can carry truthfully is the WORST. Reporting the first would be arbitrary and
 * reporting the best would understate.
 *
 * ⚠ An earlier draft of the pair named no figure in the plural, and the comment
 * here said `min` was a guard for a plural that might one day want one. **The
 * string changed and that sentence was false within the hour** — the same shape
 * this file's own `isMirrored` comment was caught in. It is a real choice now.
 *
 * ⚠ `target` is substituted, never written into the prose.
 */
export function underlayClampNote(clamped: PlotSetOptions["clampedUnderlays"]): string | null {
  if (!clamped || !clamped.reached.length) return null;
  return tPlural("plot.note.underlayClamped", clamped.reached.length, {
    actual: Math.min(...clamped.reached),
    target: clamped.targetDpi,
  });
}

/**
 * Which faces some plotted text was actually DRAWN in — filled by `faceFor`,
 * which runs only for text that is drawn.
 *
 * ⛔ **Every PUBLISH said 'Font "Helvetica Neue" plotted as "Nimbus Sans"' over
 * a PDF with no text in it** (DRIVE nd1: `pdffonts` listed none). The pre-pass
 * embeds every STYLE's face on purpose (see it), and the notes were recorded
 * there, at embedding — so a style nothing on the sheet used reported a
 * substitution that never reached the paper. The notes now ask this.
 *
 * - `real`: `realKey`s of embedded faces a string was drawn in;
 * - `restricted`: lower-cased stacks a string asked for whose face forbade
 *   embedding, so it was drawn in a standard face instead.
 */
interface FacesUsed {
  readonly real: Set<string>;
  readonly restricted: Set<string>;
}

type RegisterFontkitArg = Parameters<PDFDocument["registerFontkit"]>[0];
let fontkitPromise: Promise<RegisterFontkitArg> | null = null;
function loadFontkit(): Promise<RegisterFontkitArg> {
  return (fontkitPromise ??= import("@pdf-lib/fontkit").then(
    (m) => ((m as { default?: RegisterFontkitArg }).default ?? (m as unknown as RegisterFontkitArg)),
  ));
}

function attachPdfBookmarks(
  doc: PDFDocument,
  entries: readonly { title: string; pageIndex: number }[],
): void {
  const pages = doc.getPages();
  const valid = entries.filter((e) => e.pageIndex >= 0 && e.pageIndex < pages.length && e.title.trim().length > 0);
  if (valid.length === 0) return;

  const ctx = doc.context;
  const outlinesRef = ctx.nextRef();
  const itemRefs = valid.map(() => ctx.nextRef());

  valid.forEach((entry, i) => {
    const page = pages[entry.pageIndex]!;
    const dest = PDFArray.withContext(ctx);
    dest.push(page.ref);
    dest.push(PDFName.of("Fit"));
    const itemDict = PDFDict.withContext(ctx);
    itemDict.set(PDFName.of("Title"), PDFHexString.fromText(entry.title));
    itemDict.set(PDFName.of("Parent"), outlinesRef);
    itemDict.set(PDFName.of("Dest"), dest);
    if (i > 0) itemDict.set(PDFName.of("Prev"), itemRefs[i - 1]!);
    if (i < valid.length - 1) itemDict.set(PDFName.of("Next"), itemRefs[i + 1]!);
    ctx.assign(itemRefs[i]!, itemDict);
  });

  const outlinesDict = PDFDict.withContext(ctx);
  outlinesDict.set(PDFName.of("Type"), PDFName.of("Outlines"));
  outlinesDict.set(PDFName.of("First"), itemRefs[0]!);
  outlinesDict.set(PDFName.of("Last"), itemRefs[itemRefs.length - 1]!);
  outlinesDict.set(PDFName.of("Count"), PDFNumber.of(valid.length));
  ctx.assign(outlinesRef, outlinesDict);

  doc.catalog.set(PDFName.of("Outlines"), outlinesRef);
  if (valid.length > 1) {
    doc.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
  }
}

export async function plotLayoutsToPdf(
  drawing: Drawing,
  sheets: readonly { layout: Layout; options?: PlotOptions; bookmarkTitle?: string }[],
  set: PlotSetOptions = {},
): Promise<PlotPdfResult> {
  const doc = await PDFDocument.create();
  /**
   * ⚠ `fontkit` is what lets pdf-lib embed a font FILE at all — without it
   * `embedFont(bytes)` throws, and the pre-pass would fall back to the standard
   * fourteen for every style on every sheet while looking like it had tried.
   * Registered once per document, here, because this is where documents are made.
   */
  doc.registerFontkit(await loadFontkit());
  const faces = new Map<StandardFonts, PDFFont>();
  const real = new Map<string, PDFFont>();
  const substitutedFaces = new Map<string, readonly [string, string]>();
  const restrictedFamilies = new Map<string, string>();
  const used: FacesUsed = { real: new Set(), restricted: new Set() };
  const degraded: string[] = [];
  /**
   * ⚠⚠ **Embedded BEFORE any sheet is walked, because `embedJpg` is async and
   * `PlotSink.draw` is not.** Shared across the whole set for `faces`' reason: a
   * forty-sheet issue carrying the same title-block scan should embed it once,
   * and a PDF that repeated a 7 MB page forty times is a file nobody can email.
   */
  const images = new Map<Uint8Array, PDFImage>();
  for (const page of set.underlayPages ?? []) {
    if (images.has(page.bytes)) continue;
    images.set(
      page.bytes,
      page.mime === "image/png" ? await doc.embedPng(page.bytes) : await doc.embedJpg(page.bytes),
    );
  }
  for (const sheet of sheets) {
    for (const note of await composePage(
      doc,
      faces,
      real,
      substitutedFaces,
      restrictedFamilies,
      used,
      drawing,
      sheet.layout,
      sheet.options ?? {},
      set,
      images,
    )) {
      // ⚠ DEDUPED. Forty sheets missing the same face is one fact, and forty
      // copies of it in a status line is a message nobody reads to the end.
      if (!degraded.includes(note)) degraded.push(note);
    }
  }
  // ⚠ A document with no pages is not a plot. pdf-lib will happily save one and
  // every viewer opens it blank, which reads as "the drawing was empty".
  if (!sheets.length) throw new Error("No sheets to plot.");
  /**
   * ⚠ **A family the host resolved to something ELSE is reported**, and this
   * is the honest half of embedding real fonts: `Arial` plots as
   * `Liberation Sans`, which is metric-compatible and is what the screen drew —
   * so the sheet is right and the drafter is still told which face reached the
   * paper. §13.2's lossy-degradation rule.
   */
  /**
   * ⚠ §7.5b's clamp, built ONCE here rather than in each plot command — see
   * `underlayClampNote`. Two doors onto the same plot is two places to forget.
   */
  const clamp = underlayClampNote(set.clampedUnderlays);
  if (clamp && !degraded.includes(clamp)) degraded.push(clamp);
  /**
   * ⚠⚠ **A font whose licence forbids embedding is SAID, by name and reason.**
   * Its text is on the sheet in a standard face; the drafter is owed the why,
   * or the next thing they do is re-plot expecting a different answer.
   */
  for (const [stack, font] of restrictedFamilies) {
    if (!used.restricted.has(stack)) continue;
    const note = t("plot.note.faceRestricted", { font });
    if (!degraded.includes(note)) degraded.push(note);
  }
  for (const [key, [asked, got]] of substitutedFaces) {
    if (!used.real.has(key)) continue;
    // ⚠ The QUOTES are inside the key. French sets « » around a name, and
    // punctuation around a substituted value belongs to the language.
    const note = t("plot.note.faceSubstituted", { asked, got });
    if (!degraded.includes(note)) degraded.push(note);
  }
  const meta = buildPlotPdfMeta(drawing, sheets, set.units);
  doc.setCreator("Amalgative Draft");
  doc.setProducer("Amalgative Draft PDF Plotter");
  const title =
    set.title?.trim() ||
    (sheets.length === 1 ? sheets[0]!.layout.name : sheets[0]!.layout.name + " (+" + (sheets.length - 1) + ")");
  doc.setTitle(title);
  doc.setSubject(
    `Draft ${meta.units} (${meta.sheets.map((s) => `${s.name}:${s.paper}`).join(", ")})`,
  );
  doc.setKeywords([
    "amalgative:draft-meta=v1",
    `amalgative:units=${encodeURIComponent(meta.units)}`,
    `amalgative:sheets=${encodeURIComponent(JSON.stringify(meta.sheets))}`,
  ]);
  attachPdfBookmarks(
    doc,
    sheets.map((s, pageIndex) => ({
      title: s.bookmarkTitle?.trim() || s.layout.name,
      pageIndex,
    })),
  );
  return { bytes: await doc.save(), degraded };
}

/** Page size in points, for a caller that wants to report it. */
export function pageSizePoints(
  layout: Layout,
  pointsPerPaperUnit = POINTS_PER_INCH,
  window?: PaperRect,
): { width: number; height: number } {
  const page = plotPageRect(layout, window);
  return {
    width: (page.max.x - page.min.x) * pointsPerPaperUnit,
    height: (page.max.y - page.min.y) * pointsPerPaperUnit,
  };
}
