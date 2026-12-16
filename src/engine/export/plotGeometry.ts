import { flatten, polylineSegments, type Entity } from "../scene/entity";
// §9's window shape — the SAME accessor the clip, the screen frame and the hit
// test use, so the plotted border cannot be a different rectangle from the one
// the model geometry was clipped to.
import { viewportLoop } from "../scene/layout";
import { drawnBlockParts, type BlockLookup } from "../scene/blockGeometry";
import { dimensionGeometry, measurementKind } from "../dimension/geometry";
import { arrowPolygon } from "../dimension/arrowhead";
import { resolveDimStyle, type DimStyle } from "../scene/dimStyle";
import type { TableStyle } from "../scene/tableStyle";
import { tableParts } from "../scene/tableGeometry";
import { clipToBox } from "../geometry/xline";
import type { Bounds } from "../viewport/camera";
import { applyDashes, clipToRegion, islandLoops, spanPoints } from "../hatch/clip";
import { generateLines } from "../hatch/pattern";
import { resolvePattern, type PatternLookup } from "../hatch/resolve";
import { loopsBounds, type HatchGradient } from "../scene/hatch";
import { LINE_SPACING, type TextStyle } from "../scene/textStyle";
import type { TextRun } from "../scene/textRuns";
import { plotTextOf, typographyOf } from "../scene/textExtent";
import type { Point } from "../geometry/vec";

/**
 * Reducing an entity to the primitives a PLOT can draw (plan.md Phase 3.2).
 *
 * A third renderer — after the canvas and the ghost buffer — would be a third
 * place for every fit rule and tessellation to drift. So this reuses the SAME
 * geometry modules the canvas renderer does: `flatten` for curves,
 * `dimensionGeometry` for dimensions, the hatch clipper for fills. The only
 * thing that is new here is the output shape.
 */

export interface PlotStroke {
  kind: "stroke";
  points: Point[];
  /** World-space dash pattern, empty for continuous. */
  dashes: number[];
  /** Millimetres, resolved through ByLayer/ByBlock. */
  lineweight: number;
  color: string;
  /**
   * §7.1's TRANSPARENCY — 0 opaque, 1 invisible. Absent means opaque.
   *
   * ⚠ **Stamped by `plotPrimitives`, not by the fifteen places that build a
   * primitive.** See that function's note: a REQUIRED field here would have to
   * be repeated at every construction site, and the sixteenth site is the one
   * that gets forgotten.
   *
   * ⚠ **Not an alpha** — a sink draws it as `1 - transparency`.
   */
  transparency?: number;
}

export interface PlotFill {
  kind: "fill";
  /** Loops; the first is the outer boundary, the rest are holes. */
  loops: Point[][];
  color: string;
  /** Optional two-colour gradient fill (linear, cylindrical, radial, curved). */
  gradient?: HatchGradient;
  /**
   * §7.6a's mask: this fill is PAPER, not ink.
   *
   * ⚠⚠ **The one thing it buys is an exemption from MONOCHROME.** §13.1b turns
   * every colour black on its way to the paper, which is right for ink and
   * catastrophic for a mask — a wipeout would plot as a solid black bar across
   * the drawing it exists to clean up. §8.2's text mask already has exactly this
   * exemption, spelled out in `plotPdf`'s own comment; this is the same rule
   * reaching the same place by the same route.
   */
  mask?: boolean;
  /**
   * §7.1's TRANSPARENCY — 0 opaque, 1 invisible. Absent means opaque.
   *
   * ⚠ **Stamped by `plotPrimitives`, not by the fifteen places that build a
   * primitive.** See that function's note: a REQUIRED field here would have to
   * be repeated at every construction site, and the sixteenth site is the one
   * that gets forgotten.
   *
   * ⚠ **Not an alpha** — a sink draws it as `1 - transparency`.
   */
  transparency?: number;
}

export interface PlotText {
  kind: "text";
  at: Point;
  content: string;
  /** World units. */
  height: number;
  rotation: number;
  hAlign: "left" | "center" | "right";
  vAlign: "baseline" | "bottom" | "middle" | "top";
  color: string;
  font: string;
  /**
   * §8.2's wrap column, in WORLD units — the same units as `height`, and scaled
   * onto the paper with it.
   *
   * ⚠⚠ **It was not carried at all**, so `plotTextLines` split only on explicit
   * newlines: a general note wrapped to a three-inch column read as four tidy
   * lines on screen and plotted as ONE line running off the sheet. Table cells
   * were worst hit — `tableGeometry` sets a wrap width on every cell — so a
   * wrapped schedule overran its own grid.
   */
  wrapWidth?: number;
  /**
   * §8.2's horizontal stretch — 1 is normal, 0.8 condenses.
   *
   * ⚠⚠ **`font` cannot carry it.** It is a CSS font string, and CSS has no
   * width factor (`textStyle.ts` says so at `cssFont`), so the screen applies
   * it as a transform AROUND the glyphs. The plot dropped it entirely: a
   * condensed style chosen to fit long room names into a column fitted on
   * screen and plotted 25% wider, over the next column.
   *
   * ⚠ **Carried rather than baked into the layout**, because the sinks apply
   * it in their own idiom — a canvas `scale`, a PDF transformation matrix —
   * and because baking it into the measured widths would double-count it: the
   * screen measures in UNSCALED font units and draws inside the scaled frame,
   * so a plot that did anything else would place its lines differently from
   * the surface it is meant to match.
   */
  widthFactor?: number;
  /** §8.2's oblique (fake-italic) slant in degrees. Sheared, as on screen. */
  obliqueAngle?: number;
  /**
   * The style's family stack and its weight and slant, carried as FACTS.
   *
   * ⚠⚠ **`font` is a CSS string, which is the CANVAS's device form** — the PDF
   * needs a face out of the standard 14 and cannot use it. The alternative was
   * to parse the string back apart in the PDF sink, which is re-deriving
   * something the style already said: the exact move that put the plot and the
   * screen out of step everywhere else in this audit. Both come from one
   * `typographyOf` call on one style, so they cannot drift.
   */
  fontFamily?: string;
  bold?: boolean;
  /**
   * ⚠ §8.2's underline, at STYLE level. Omitted when false like `bold` above, so
   * a plot of ordinary text carries no extra field and every existing
   * expectation of a `PlotText` still holds.
   */
  underline?: boolean;
  italic?: boolean;
  /**
   * §8.2's background mask. On a sheet the surface it matches is the PAPER.
   *
   * It has to reach the plot, or the mask would exist only where it matters
   * least: §8.2's reason for the feature is "so geometry passing behind stays
   * readable", and the drawing that gets read is the plotted one.
   */
  background?: boolean;
  /**
   * §8.2's INLINE PER-RUN FORMATTING, as ranges into `content`.
   *
   * ⚠⚠ **The plot could not express this at all until 2026-09-09, and the loss
   * was SILENT.** `PlotText` carried one `font`, `bold` and `italic` for the
   * whole string, so a title block that drew bold on screen and exported bold
   * to DXF plotted plain with nothing said about it. Measured on the real
   * corpus by `textRuns.ts`: 13 of 356 MTEXTs carry runs, and they are the
   * title blocks and the NOT FOR CONSTRUCTION stamp.
   *
   * ⚠ The fields above stay, and are the BASE the runs are a delta over — a
   * run says only what it changes. That is the same relationship the screen
   * has (`runFont` overlays a `RunFormat` on the resolved `TextStyle`), so no
   * sink gains a second idea of what a font is.
   *
   * ⚠ Dimension text does not carry runs and never will: it is generated by
   * the dimension engine rather than typed, so there is nothing to format.
   */
  runs?: readonly TextRun[];
  /**
   * §7.1's TRANSPARENCY — 0 opaque, 1 invisible. Absent means opaque.
   *
   * ⚠ Stamped by `plotPrimitives`; see that function's note and `PlotStroke`'s
   * copy of this one.
   */
  transparency?: number;
}

/**
 * A raster image on the sheet — §7.5b's underlay, and the build's first.
 *
 * ⚠⚠ **BYTES, NEVER A DOM OBJECT, AND THAT IS STRUCTURAL.** `engine/` may not
 * import a PDF reader and is exercised headlessly (`underlayRaster.ts` says so
 * in its own words), and `plotPdf` produces bytes with no canvas near it — a
 * `CanvasImageSource` could not cross into either. Bytes also mean a test can
 * hand this a fixture array, which is the property that keeps the suite able to
 * watch a plot path at all.
 *
 * ⚠ pdf-lib takes encoded bytes only — `embedPng`/`embedJpg`, no raw-RGBA path
 * (`PDFDocument.d.ts:612,632`) — so the encoding is not an extra step this
 * chose, it is what the sink requires.
 *
 * ⚠⚠ **Both embed calls are ASYNC and `PlotSink.draw` is SYNC**, so a sink
 * cannot turn these bytes into its own handle while walking. It resolves them
 * through a lookup prepared BEFORE the walk — exactly what `plotPdf` already
 * does for fonts, which `await`s every face into a map and hands the sink a
 * `faceFor` resolver. This is that shape, not a new one.
 */
export interface PlotRaster {
  kind: "raster";
  /**
   * ⚠⚠ **The SCENE'S placement fields, exactly — `at`, `rotation`, `scale`,
   * `size`, `mirrored` — so `placedCorners` can be called on this primitive
   * directly.** A `width`/`height` pair was written here first and was wrong
   * twice over: it re-derives maths `scene/underlay.ts` already owns, and it
   * silently dropped `mirrored`, so a flipped page would have plotted unflipped.
   * That is the same defect §7.4's block references shipped with — a placement
   * that cannot express a flip, quietly plotting the wrong one.
   *
   * `scale` carries the page's own units onto the sheet, and `plotSheet`
   * multiplies it rather than baking a size, which keeps one formula.
   */
  at: Point;
  rotation: number;
  scale: number;
  size: { width: number; height: number };
  /** ⚠ Optional exactly as the entity's is — absent means not flipped. */
  mirrored?: boolean;
  /**
   * §7.5b's screen fade, carried so the paper matches what was drawn.
   *
   * ⚠ Already an ALPHA in 0..1 — `entityRenderer.ts:521` assigns it straight to
   * `globalAlpha`, so it needs no conversion in any sink.
   */
  fade: number;
  /**
   * §7.1's TRANSPARENCY — 0 opaque, 1 invisible. Absent means opaque.
   *
   * ⚠ **A SECOND quantity beside `fade`, not the same one renamed.** `fade` is
   * how much of the drawing's attention the reference takes; this is a property
   * of the object, set on its layer or on itself. A sink multiplies them, which
   * is what `entityRenderer` does on screen — assigning either over the other
   * would silently discard whichever arrived second.
   */
  transparency?: number;
  bytes: Uint8Array;
  mime: "image/png" | "image/jpeg";
}

export type PlotPrimitive = PlotStroke | PlotFill | PlotText | PlotRaster;

/**
 * The pixel ceiling for a PLOT raster, distinct from the screen's.
 *
 * ⚠⚠ **Measured 2026-09-06, not chosen.** The maximum canvas is **~268 Mpx
 * (16363 px/side) in BOTH WebKitGTK 605.1.15 — the Tauri runtime — and Chromium
 * 148**, driven headlessly against a real page. A1 at 300 dpi is 69.7 Mpx and
 * ARCH D at 300 dpi is 77.8 Mpx, so both fit whole under this.
 *
 * ⚠ **100 rather than something nearer the ceiling, deliberately: the failure
 * mode stays a CLAMP and never an allocation error.** Two engines agreeing does
 * not establish that every platform agrees, and a reported clamp is strictly
 * safer than a bigger cap flirting with the point where allocation fails
 * outright.
 *
 * ⚠ The screen's `MAX_RASTER_PIXELS` (32 Mpx, `underlayHost.ts`) is untouched.
 * That one is also a platform-ceiling guard rather than a frame budget — its own
 * heading says so — but nothing in its sentence justifies 32 rather than 268,
 * and a plot that happens once is the wrong place to inherit an unexplained
 * constant.
 */
export const PLOT_RASTER_PIXELS = 100_000_000;

export interface PlotContext {
  color: string;
  lineweight: number;
  dashes: number[];
  /**
   * §7.1's resolved TRANSPARENCY — 0 opaque, 1 invisible. Absent means opaque,
   * which is the honest answer for a caller with no layer table.
   */
  transparency?: number;
  blocks: BlockLookup;
  /**
   * An ARRAY's items, resolved by the caller.
   *
   * A function rather than the drawing, because plotting is deliberately free of
   * it — every other consumer here takes what it needs as a lookup. Absent, an
   * array plots as nothing, which is the honest answer for a caller that cannot
   * resolve one rather than a box where geometry should be.
   */
  arrayItems?: (e: Entity) => Entity[];
  /**
   * The hatch patterns the DRAWING carries itself.
   *
   * ⛔⛔ **WITHOUT IT AN IMPORTED PATTERN PLOTS AS A SOLID BLOB.** A drawing can
   * define its own patterns — anything out of an office `.pat` or a DXF — and
   * asking only the shipped library sends every one of them down the
   * unknown-name fill branch. The parser and the store were both green while
   * this was missing.
   *
   * ⚠ A lookup rather than the drawing, for `arrayItems`' stated reason: *"every
   * other consumer here takes what it needs as a lookup"*. Absent means library
   * only, which is exactly the previous behaviour.
   */
  patternOf?: PatternLookup;
  /**
   * `Drawing.patternUnitScale` — the multiplier the SHIPPED pattern table needs
   * to be in this drawing's space.
   *
   * ⚠⚠ **Optional here and REQUIRED by `resolvePattern`, which is deliberate.**
   * A `PlotContext` is assembled by callers outside the engine, so the field is
   * optional for their sake — but the `?? 1` below is written once, at the one
   * place that knows a plot with no multiplier means an unmigrated drawing,
   * rather than being a silent default inside the resolver where every surface
   * would inherit it.
   */
  patternUnitScale?: number;
  /**
   * How many PAPER units one drawing unit becomes here — a viewport's scale, or
   * 1 in paper space.
   *
   * ⚠ Carried only so `underlayImage` can be asked at the right resolution. No
   * geometry here uses it: lengths are emitted in world units and multiplied
   * onto paper by `plotSheet`, which is what keeps this module free of paper.
   */
  lengthScale?: number;
  /**
   * An UNDERLAY's page, already rasterised and encoded by the caller.
   *
   * ⚠ A lookup for `arrayItems`' reason, and the same honest absence: the engine
   * cannot produce these bytes — rasterising needs a PDF reader and a canvas,
   * both of which live in `io/` — so a caller that has not prepared them gets
   * nothing rather than a box where the tracing should be.
   *
   * ⚠⚠ **The RESOLUTION is decided by whoever makes the bytes, not here.** This
   * module works in world units and has no idea what a device pixel is. See
   * `PLOT_RASTER_PIXELS` for the ceiling that decision answers to.
   *
   * ⚠⚠ **`lengthScale` IS PART OF THE KEY, not a convenience.** An underlay
   * reaches paper through a §9 viewport at that viewport's scale, so the pixels
   * needed to hit a target dpi ON PAPER are proportional to it — a page at 1:100
   * needs a hundredth of those at 1:1. **The same page can appear in two
   * viewports at different scales on one sheet, and one raster cannot serve both
   * without being wrong in one of them.** A lookup keyed on the entity alone
   * could not express that, which is why this takes the scale rather than the
   * caller guessing a single answer per drawing.
   *
   * ⚠ A PAPER-SPACE underlay has no viewport and arrives here at the sheet's own
   * scale, so it needs no special case — it is the same call with a different
   * number.
   */
  underlayImage?: (
    e: Entity,
    lengthScale: number,
  ) => { bytes: Uint8Array; mime: "image/png" | "image/jpeg" } | null;
  /**
   * A CHILD's own ink — the contents of a block reference or an array.
   *
   * ⚠⚠ **Without this the parent's ink was pushed down onto every leaf**, so a
   * door block whose swing arc is on a thin construction layer and whose leaf is
   * heavy plotted entirely at the reference's weight and colour, and an array of
   * a red circle and a blue one plotted both in the array's colour. The screen
   * has always resolved each part (`entityRenderer.ts:464`, `:478`), and
   * `flattenBlockRef` preserves every child's `layerId`, `color`, `linetype` and
   * `lineweight` — so the information was there and was being discarded one call
   * short of the end.
   *
   * ⚠ **`owners` are the ByBlock source** (§7.4): a child set to ByBlock takes
   * the resolved appearance of the reference that PLACED it, which is how one
   * definition draws in a different colour at every insertion. ⚠⚠ A CHAIN,
   * outermost first — `DrawnPart.owners` for a block, `[array]` for an array's
   * items — because in a nested block the placing reference is the inner one,
   * and a single `parent` could only ever name the outer.
   *
   * ⚠ **`null` means "do not plot this child at all"** — its layer is off,
   * frozen or non-plottable, or a plot style says so. That check never reached a
   * block's contents before either.
   *
   * Absent, children inherit the parent's ink, which is what this did before the
   * hook existed: the honest fallback for a caller with no layer table.
   */
  inkOf?: (
    child: Entity,
    owners: readonly Entity[],
  ) => {
    color: string;
    lineweight: number;
    dashes: number[];
    /** ⚠ §7.1's transparency, resolved for the CHILD — see `plotChild`. */
    transparency?: number;
  } | null;
  /**
   * The region a construction line is clipped to (spec.md §5.9) — the sheet, or
   * a viewport's model window. Absent, an XLINE plots nothing, which is the
   * honest answer for a context that cannot say where the paper ends.
   */
  clip?: Bounds;
  dimStyle: (id: string) => DimStyle;
  /**
   * The style a dimension DRAWS with — overrides resolved and, when annotative,
   * scaled (spec.md §8.8). Optional so a caller that does not care keeps the
   * plain lookup; absent, an annotative dimension plots at its paper sizes,
   * which is 1:1 and is the honest answer for a context with no scale.
   */
  dimStyleFor?: (d: Extract<Entity, { type: "dimension" }>) => DimStyle;
  textStyle: (id: string) => TextStyle;
  /**
   * The style a TABLE resolves its cells through (spec.md §8.12).
   *
   * REQUIRED, unlike `arrayItems` and `clip` above, and the difference is what
   * an absent one would cost. An array with no resolver plots as nothing and an
   * xline with no clip plots as nothing — a caller that cannot answer gets no
   * ink, which is honest. A table's GRID needs no style at all, so an optional
   * one would plot the grid and silently drop every value in it: a schedule of
   * empty boxes, which reads as a plot that worked.
   */
  tableStyle: (id: string) => TableStyle;
  /**
   * The style a TABLE draws with — annotative scaling applied (§8.8).
   *
   * ⚠⚠ **The exact counterpart of `dimStyleFor` one field above, and it was
   * missing.** A dimension plotted at its viewport's scale and a table did not,
   * because `tableStyle` is a lookup BY ID and cannot see the entity's
   * `annotative` flag — so an annotative schedule set up to read at 1:50 drew
   * scaled on screen and plotted at its raw paper sizes, a fiftieth of what the
   * drafter laid out. Optional for the same reason `dimStyleFor` is: a caller
   * with no scale gets the plain lookup, which is 1:1 and honest.
   */
  tableStyleFor?: (e: Extract<Entity, { type: "table" }>) => TableStyle;
  formatMeasurement: (value: number, style: DimStyle, kind: "length" | "angle") => string;
  /**
   * Curve tolerance in WORLD units.
   *
   * Derived from the plot scale by the caller, so a detail plotted at 1:1 gets
   * finer facets than a site plan at 1:500 — a fixed tolerance either wastes
   * enormous numbers of segments on the latter or visibly facets the former.
   */
  tolerance: number;
  /**
   * §7.2's PLINEGEN — whether a dash pattern runs CONTINUOUSLY across a
   * polyline's vertices, or restarts at each span.
   *
   * ⚠⚠ **It was screen-only, and the two plot SINKS then disagreed with each
   * other.** The PDF issues one `drawLine` per segment, which restarts the
   * phase; the preview canvas strokes the whole polyline as one path, which does
   * not. So one of them contradicted the monitor whatever the setting said, and
   * **the preview and the PDF could never both be right** — which is the exact
   * thing `plotSheet`'s own header says a preview must never do.
   *
   * ⚠ Absent means OFF, matching `DraftingSettings`' own default, so a caller
   * that does not pass it gets what a drafter who has never touched PLINEGEN
   * sees.
   */
  continuousPolylinePattern?: boolean;
}

/** An entity's flattened runs as strokes, in the context's ink. */
function strokesOf(e: Entity, ctx: PlotContext): PlotPrimitive[] {
  return flatten(e, ctx.tolerance).map((points) => ({
    kind: "stroke" as const,
    points,
    dashes: ctx.dashes,
    lineweight: ctx.lineweight,
    color: ctx.color,
  }));
}

/**
 * One part of a block reference or an array, plotted with its OWN ink.
 *
 * ⚠ **The single place both containers go through**, so a block's contents and
 * an array's items cannot come to disagree about whose colour wins — which is
 * how they came to share the parent's in the first place.
 */
function plotChild(child: Entity, owners: readonly Entity[], ctx: PlotContext): PlotPrimitive[] {
  if (!ctx.inkOf) return plotPrimitives(child, ctx);
  const ink = ctx.inkOf(child, owners);
  // Null is "this child does not plot at all" — a non-plottable layer or a plot
  // style that says so — and must not fall back to the parent's ink.
  return ink ? plotPrimitives(child, { ...ctx, ...ink }) : [];
}

/**
 * Everything one entity contributes to a plot, with §7.1's TRANSPARENCY stamped
 * onto whatever it produced.
 *
 * ⚠⚠ **STAMPED HERE, ONCE, rather than at the fifteen places that build a
 * primitive.** Every one of those sites writes `color: ctx.color`, and a
 * sixteenth added later would have carried the colour and silently dropped the
 * transparency — the failure this repository keeps meeting as *"two halves,
 * both fixed, while a third existed"*. A field nobody has to remember cannot be
 * forgotten.
 *
 * ⚠ **`?? ` rather than an assignment, so a CHILD keeps its own.** `plotChild`
 * recurses through this function with the child's ink in `ctx`, so the child's
 * primitives arrive already stamped; overwriting them here would give every
 * part of a block reference the reference's transparency and undo §7.4.
 *
 * ⚠⚠ **AND THE STAMP RUNS WHEN `own` IS ZERO, which is not a wasted pass.**
 * The first version skipped the map for an opaque context — an obvious
 * shortcut, and it broke the case above: a part that OVERRIDES its reference to
 * OPAQUE got no field at all, so the outer stamp could not tell it from a part
 * that had never been asked, and painted the reference's transparency over it.
 * **`0` and `absent` mean different things here and only an explicit 0 says
 * so.** Caught by a test, not by reading this.
 */
export function plotPrimitives(e: Entity, ctx: PlotContext): PlotPrimitive[] {
  const own = ctx.transparency ?? 0;
  return plotOne(e, ctx).map((p) => (p.transparency === undefined ? { ...p, transparency: own } : p));
}

function plotOne(e: Entity, ctx: PlotContext): PlotPrimitive[] {
  switch (e.type) {
    case "point":
      // NOTHING, and this is the one §5.7 consequence worth arguing about. A
      // point's symbol is a screen-space mark by default (relative PDSIZE), and
      // a sheet has no screen: plotting it would mean choosing a paper size for
      // a thing whose size is defined in terms of a viewport. Other CAD programs plot
      // points and drafters routinely turn them off with PDMODE 1 to stop it.
      // Draft treats a point as a MARKER — a position to snap to while drawing,
      // not ink on the sheet — which is what §5.7's "points have no dimension"
      // already implies. Recorded in the spec rather than left to be discovered.
      return [];
    case "xline": {
      // §5.9: plotting CLIPS a construction line to the sheet. Without a clip
      // region there is nothing honest to draw — an infinite line has no
      // endpoints — so a context that cannot supply one plots nothing rather
      // than inventing a length.
      if (!ctx.clip) return [];
      const seg = clipToBox(e, ctx.clip);
      return seg
        ? [
            {
              kind: "stroke" as const,
              points: [seg[0], seg[1]],
              dashes: ctx.dashes,
              lineweight: ctx.lineweight,
              color: ctx.color,
            },
          ]
        : [];
    }
    case "array":
      // Plotted as its ITEMS, which is what is on the sheet. An array is one
      // object to a drafter and many to a plotter, and the plotter's reading is
      // the one a sheet needs.
      return (ctx.arrayItems?.(e) ?? []).flatMap((item) => plotChild(item, [e], ctx));

    case "table": {
      // Through the ONE WALK, and then RECURSIVELY through this function for the
      // texts it produces — so a cell plots by exactly the code a text entity
      // plots by, background mask and font resolution included. A second text
      // primitive written here would be the second answer §8.12 exists to
      // prevent.
      const parts = tableParts(e, ctx.tableStyleFor?.(e) ?? ctx.tableStyle(e.styleId), ctx.textStyle);
      return [
        ...parts.lines.map((seg) => ({
          kind: "stroke" as const,
          points: seg,
          dashes: ctx.dashes,
          lineweight: ctx.lineweight,
          color: ctx.color,
        })),
        ...parts.texts.flatMap((t) => plotPrimitives(t, ctx)),
      ];
    }
    case "polyline":
      /**
       * ⚠ **PLINEGEN = 0 restarts the pattern per SPAN**, and the walk is where
       * that is decided — exactly as the screen decides it, and for the reason
       * this module exists: a sink that chose for itself is how the preview and
       * the PDF came to disagree. One stroke per span makes every renderer
       * restart, because each one is a separate path by construction.
       *
       * Only when there IS a pattern: an undashed polyline is one stroke, which
       * keeps its joins mitred rather than butted at every vertex.
       */
      if (ctx.dashes.length && !ctx.continuousPolylinePattern) {
        return polylineSegments(e).flatMap((seg) => {
          const span: Entity = {
            ...e,
            type: "polyline",
            vertices: [
              { ...seg.a, ...(seg.arc ? { bulge: seg.bulge } : { bulge: 0 }) },
              { ...seg.b, bulge: 0 },
            ],
            closed: false,
          };
          return strokesOf(span, ctx);
        });
      }
      return strokesOf(e, ctx);
    // §5.14: one closed polyline per loop, so the outer boundary and every hole
    // are drawn — and so each gets the SAME dash treatment a polyline would,
    // decided here rather than by whichever sink is downstream.
    case "region":
      return e.loops.flatMap((loop) =>
        loop.length < 2
          ? []
          : strokesOf({ ...e, type: "polyline", vertices: loop, closed: true }, ctx),
      );
    case "line":
    case "circle":
    case "arc":
    case "ellipse":
    case "spline":
      return strokesOf(e, ctx);

    case "text":
      // ⚠ Built by `plotTextOf`, the ONE builder the extents also lay a text out
      // through (`scene/textExtent.ts`) — so ZOOM Extents and a plot's Fit frame
      // the text this primitive draws, not a guess at it. The wrap width, the
      // mask, the runs and the text's own stretch and lean are all carried there.
      return [plotTextOf(e, ctx.textStyle(e.styleId), ctx.color)];

    case "dimension": {
      const style =
        ctx.dimStyleFor?.(e) ?? resolveDimStyle(ctx.dimStyle(e.styleId), e.overrides, e.dimType);
      const g = dimensionGeometry(
        e,
        style,
        ctx.formatMeasurement(e.measurement, style, measurementKind(e)),
      );
      if (!g) return [];

      const out: PlotPrimitive[] = [];
      const stroke = (points: Point[]): void => {
        out.push({
          kind: "stroke",
          points,
          // A dimension is annotation: it never inherits a layer's dash pattern,
          // for the same reason it does not on screen — it would read as broken
          // geometry.
          dashes: [],
          lineweight: style.lineweight ?? ctx.lineweight,
          color: style.lineColor ?? ctx.color,
        });
      };
      for (const [a, b] of [...g.extensions, ...g.dimLine, ...g.centerMark]) stroke([a, b]);
      for (const arc of g.dimArcs) {
        stroke(
          flatten(
            {
              id: e.id,
              type: "arc",
              center: arc.center,
              radius: arc.radius,
              startAngle: arc.startAngle,
              endAngle: arc.endAngle,
              layerId: e.layerId,
              color: e.color,
              lineweight: e.lineweight,
              linetype: e.linetype,
            },
            ctx.tolerance,
          )[0] ?? [],
        );
      }
      for (const arrow of g.arrows) {
        const head = arrowPolygon(arrow.at, arrow.angle, arrow.kind, arrow.size);
        if (!head.length) continue;
        /**
         * ⚠⚠ **An OPEN arrowhead is STROKED, and it was being filled.** It fell
         * through to the closed case, so a drafter who chose open heads — the
         * convention for leaders and for tight chains, where a solid head buries
         * the extension line — saw hollow chevrons on screen and got solid black
         * triangles on paper. The one arrow kind whose whole point is that it is
         * not filled.
         */
        if (arrow.kind === "open") {
          out.push({
            kind: "stroke",
            points: head,
            dashes: [],
            lineweight: style.lineweight ?? ctx.lineweight,
            color: style.lineColor ?? ctx.color,
          });
          continue;
        }
        out.push({
          kind: "fill",
          loops: [head],
          color: style.lineColor ?? ctx.color,
        });
      }
      if (g.text.content) {
        out.push({
          kind: "text",
          at: g.text.at,
          content: g.text.content,
          height: g.text.height,
          rotation: g.text.rotation,
          hAlign: g.text.hAlign,
          vAlign: g.text.vAlign,
          // ⚠ `lineColor` between them, as on screen: the renderer is handed
          // `lineColor ?? entityColor` and then prefers `textColor` over it. A
          // style with a red line and no text colour showed red text and plotted
          // the entity's, so the number stopped matching its own dimension.
          color: style.textColor ?? style.lineColor ?? ctx.color,
          ...typographyOf(ctx.textStyle(style.textStyleId), g.text.height),
          ...(e.background ? { background: true } : {}),
        });
      }
      return out;
    }

    case "hatch": {
      const region = loopsBounds(e.loops);
      if (!region || !e.loops.length) return [];
      /**
       * §7.6a's WIPEOUT, before the pattern is even looked up.
       *
       * ⚠ **PAPER WHITE rather than a stored colour**, which is the rule §8.2's
       * text mask already follows: the fill matches the background, and on a
       * plot the background is the paper. Storing one would let a drafter set a
       * mask that matches the screen and plots as a grey block — the one thing
       * a mask must never do is become visible.
       */
      if (e.mask) {
        return [{ kind: "fill", loops: e.loops, color: "#ffffff", mask: true }];
      }
      const pattern = resolvePattern(e.patternName, {
        own: ctx.patternOf,
        libraryScale: ctx.patternUnitScale ?? 1,
      });
      // ⛔ §7.6's island mode, as the screen reads it (`islandLoops`): every
      // sink fills a `PlotFill` even-odd, so these loops ARE the region.
      const covered = islandLoops(e.loops, e.islandMode);
      if (e.gradient) {
        return [
          {
            kind: "fill",
            loops: covered,
            color: e.gradient.color1,
            gradient: { ...e.gradient },
          },
        ];
      }
      if (!pattern || !pattern.lines.length) {
        return [{ kind: "fill", loops: covered, color: e.solidColor ?? ctx.color }];
      }
      const { lines } = generateLines(pattern, region, {
        scale: e.patternScale,
        angle: e.patternAngle,
        origin: e.patternOrigin,
      });
      const out: PlotPrimitive[] = [];
      for (const line of lines) {
        for (const span of clipToRegion(line, covered)) {
          for (const piece of applyDashes(span, line.dashes)) {
            out.push({
              kind: "stroke",
              points: spanPoints(line, piece),
              dashes: [],
              lineweight: ctx.lineweight,
              color: ctx.color,
            });
          }
        }
      }
      return out;
    }

    case "blockref":
      // Expanded to world-space leaves, then each plotted with ITS OWN ink —
      // `inkOf` is what resolves it, because this module has no layer table.
      return drawnBlockParts(e, ctx.blocks).flatMap(({ part, owners }) => plotChild(part, owners, ctx));

    case "surface":
      // ⚠ Its RINGS, one stroke each, on the solid's own argument: a sheet is a
      // 2D document plotted through a top view. Through `flatten` so the screen
      // and the paper cannot disagree about what the outline is — the mistake
      // the note below records, one entity type over.
      return flatten(e, ctx.tolerance).map((points) => ({
        kind: "stroke" as const,
        points,
        dashes: ctx.dashes,
        lineweight: ctx.lineweight,
        color: ctx.color,
      }));
    case "solid":
      // Its plan FOOTPRINT. A sheet is a 2D document and §13.1a plots model
      // geometry through a viewport's camera, which is a top view — the same
      // outline the 2D pane draws. Plotting a 3D view is §16.7, after shading.
      // One stroke per footprint LOOP: a frustum plots its base and its top as
      // two concentric outlines, and joining them would draw a spurious line
      // between the two.
      /**
       * ⚠⚠ **Through `flatten`, which is what the screen uses** — and calling
       * `solidFootprint` directly lost two things at once. It never consulted
       * `e.tilt`, so a tilted cylinder drew its true skewed plan on screen and
       * plotted the UPRIGHT one: wrong shape and wrong extent, somewhere a
       * drafter would trust. And it never passed `ctx.tolerance`, so every
       * curved solid plotted at `solidFootprint`'s default 0.1 DRAWING units
       * regardless of plot scale — a 6-inch cylinder came out a visible polygon
       * beside arcs that were smooth, which is precisely the failure
       * `PLOT_CURVE_TOLERANCE_POINTS` exists to prevent and was still live here.
       */
      return flatten(e, ctx.tolerance).map((points) => ({
        kind: "stroke" as const,
        points,
        dashes: ctx.dashes,
        lineweight: ctx.lineweight,
        color: ctx.color,
      }));

    case "viewport": {
      /**
       * §9's window frame, as LINEWORK that obeys its layer (decided 2026-08-12).
       *
       * ⚠⚠ **This returned nothing until then**, under a comment calling the
       * frame "a screen aid, not part of the plot". That is a defensible
       * position and it is not the conventional one: there, the viewport is an object
       * on a layer, its border plots when that layer plots, and **the way every
       * office suppresses it is to put viewports on a non-plotting layer**. So
       * the old behaviour took the control away in both directions — a drafter
       * who wanted the border could not get one, and a drafter who moved the
       * windows to a no-plot layer to hide it found there had never been
       * anything to hide, which reads as the layer flag being broken.
       *
       * ⚠ Nothing here decides whether it plots. `forPlot` in `plotSheet` has
       * already refused a non-plottable layer before this is reached, and the
       * colour, weight and dash pattern in `ctx` are the layer's own — which is
       * the whole content of "obeys its layer", and is why this belongs in the
       * walk rather than as a special case beside the clip.
       *
       * ⚠ CLOSED explicitly by repeating the first point. `viewportLoop`
       * returns the corners, not a closed ring, and a stroke is a polyline —
       * leaving it open drops the fourth side, which on a rectangle looks like
       * a border that plotted correctly until somebody measures it.
       */
      const loop = viewportLoop(e);
      if (loop.length < 3) return [];
      return [
        {
          kind: "stroke" as const,
          points: [...loop, loop[0]],
          dashes: ctx.dashes,
          lineweight: ctx.lineweight,
          color: ctx.color,
        },
      ];
    }

    case "image":
      // ⚠ NOTHING YET. An image plots as a raster blit, which is the underlay's
      // path below and needs the pixels — so it waits on the definition being
      // resolvable at plot time rather than on this switch.
      return [];

    case "underlay": {
      // §7.5b's underlay PLOTS, at its screen fade: what you see is what you
      // get, and a drafter surprised by a missing background on a check print is
      // as badly served as one surprised by a present one. Turning it off is
      // §7.1's layer plot flag, not a flag of its own.
      //
      // ⚠⚠ **NOTHING here rasterises, and that is the whole architecture.** The
      // engine may not open a PDF and has no canvas, so the bytes arrive from
      // the caller through `underlayImage` — see `PlotContext`. This case owns
      // the PLACEMENT and nothing else.
      //
      // ⚠ An absent lookup plots nothing, exactly as an absent `arrayItems`
      // does. That is a caller who did not prepare the page, which is a
      // different fact from a pipeline that cannot carry one — and until
      // 2026-09-06 this returned `[]` because of the second.
      const image = ctx.underlayImage?.(e, ctx.lengthScale ?? 1);
      if (!image) return [];
      return [
        {
          kind: "raster",
          // ⚠ Passed through rather than resolved into a box: `placedCorners`
          // is the one place that knows how a page lands, and `size` is a FACT
          // recorded at attach, so this needs no reader.
          at: e.at,
          rotation: e.rotation,
          scale: e.scale,
          size: e.size,
          mirrored: e.mirrored,
          // ⚠ The fade travels to the paper. §7.5b makes it what-you-see-is-what
          // -you-get, and a background printed at full strength over a drawing
          // that was faded on screen is a different sheet from the one checked.
          fade: e.fade,
          bytes: image.bytes,
          mime: image.mime,
        },
      ];
    }
  }
}

/**
 * Line advance for multi-line plotted text.
 *
 * ⚠ It is `LINE_SPACING`, the same constant the screen renderer advances by, and
 * that is the point of naming it here rather than writing 1.4 in each plot
 * renderer — which is what `plotPdf.ts` did, twice, for as long as it existed.
 */
export const PLOT_LINE_SPACING = LINE_SPACING;

/**
 * Split plotted text on hard breaks. Wrapping needs font metrics the caller has.
 *
 * ⚠ `typographyOf`, which used to sit here, is `scene/textExtent.ts`'s now —
 * still the ONE helper for both emit sites (ordinary text and dimension text),
 * and also the extents', so the frame and the paper set a text in one face.
 */
export function plotTextLines(content: string): string[] {
  return content.split("\n");
}
