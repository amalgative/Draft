import type { ReactNode } from "react";
import { ACTIVITY_PANELS } from "../commands/panels";
import { PANEL_PATHS } from "./icons";

/**
 * Command glyphs for the ribbon and the toolbars (spec.md §11.3, §11.6).
 *
 * **Its own file rather than a bigger `icons.tsx`**, because the two are
 * different sets with different keys: `icons.tsx` is keyed by the editor's TOOL
 * id and carries pen, highlight, callout and stamp, which §6's fork table
 * inherited wholesale. These are keyed by COMMAND ID, which is the only key a
 * data-driven surface has — the ribbon reads `categories.ts` and `groups.ts` and
 * has nothing else to look an icon up by.
 *
 * **A missing icon is not an error.** 556 commands and no drawing tool needs a
 * glyph for VIEWTRANS; a command with no icon shows its label alone, and the
 * ribbon lays out fine either way. *(⚠ This said **128** until 2026-08-30 —
 * `registry.all().length`, and it had doubled underneath the sentence.)* That is deliberate: the alternative is a
 * fallback dot repeated forty times, which teaches nothing and reads as broken.
 *
 * 24×24, `currentColor`, stroked to match `icons.tsx` — geometric rather than
 * pictorial, which happens to be right for CAD: a drafter recognises the SHAPE a
 * command makes far faster than a metaphor for it.
 */
const S = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

/** A faint construction/reference stroke — what the command acts ON. */
const REF = { ...S, strokeWidth: 1.2, opacity: 0.45 };

/** The small square that marks a defining point, as the grips do. */
const dot = (x: number, y: number) => (
  <rect x={x - 1.6} y={y - 1.6} width="3.2" height="3.2" fill="currentColor" stroke="none" />
);

export const COMMAND_ICONS: Record<string, ReactNode> = {
  // ── Draw ──────────────────────────────────────────────────────────────────
  "draw.line": (
    <>
      <line x1="4" y1="19" x2="20" y2="5" {...S} />
      {dot(4, 19)}
      {dot(20, 5)}
    </>
  ),
  "draw.polyline": (
    <>
      <polyline points="3 17 9 9 14 15 21 5" {...S} />
      {dot(3, 17)}
      {dot(21, 5)}
    </>
  ),
  "draw.rectangle": (
    <>
      <rect x="4" y="7" width="16" height="11" {...S} />
      {dot(4, 7)}
      {dot(20, 18)}
    </>
  ),
  /**
   * A HEXAGON, and the choice is not arbitrary: §5.11's POLYGON is defined by a
   * centre and a radius, so the glyph shows the centre and one vertex the way the
   * other draw icons show their defining points. Six sides rather than five —
   * `POLYGON`'s own default is 6, and an odd-sided glyph at 14 px reads as a
   * lopsided circle.
   *
   * *(It was the one command on the Draw tab with no icon, so its label sat under
   * blank space where its neighbours had a shape. Reported in use.)*
   */
  "draw.boundary": (
    <>
      <path d="M4 6h9v5h7v7H4Z" {...S} />
      {dot(9, 14)}
    </>
  ),
  "draw.polygon": (
    <>
      <polygon points="12 4 19 8 19 16 12 20 5 16 5 8" {...S} />
      {dot(12, 12)}
      {dot(12, 4)}
    </>
  ),
  "draw.circle": (
    <>
      <circle cx="12" cy="12" r="8" {...S} />
      {dot(12, 12)}
    </>
  ),
  "draw.arc": (
    <>
      <path d="M4 18A11 11 0 0 1 20 8" {...S} />
      {dot(4, 18)}
      {dot(20, 8)}
    </>
  ),
  "draw.ellipse": (
    <>
      <ellipse cx="12" cy="12" rx="9" ry="5.5" {...S} />
      {dot(12, 12)}
    </>
  ),
  "draw.spline": (
    <>
      <path d="M3 17c4 0 3-9 8-9s4 9 10 4" {...S} />
      {dot(3, 17)}
      {dot(11, 8)}
      {dot(21, 12)}
    </>
  ),
  // §5.7's point symbol, drawn as the style a fresh drawing uses. A point has
  // no shape of its own — PDMODE decides — so the glyph shows the DEFAULT
  // rather than inventing a fourth symbol that appears nowhere in the drawing.
  "draw.point": (
    <>
      <line x1="12" y1="5" x2="12" y2="19" {...S} />
      <line x1="5" y1="12" x2="19" y2="12" {...S} />
      {dot(12, 12)}
    </>
  ),
  // ── §5.10's two, and the pair is the point ────────────────────────────────
  // DIVIDE and MEASURE differ in exactly one way, so their glyphs differ in
  // exactly that way: DIVIDE cuts the WHOLE curve into equal parts, MEASURE
  // steps a fixed length from one end and leaves a REMAINDER at the other.
  //
  // ⚠ The first version drew both as three dots on a faint line, spaced 4.5
  // apart against 5. Driving them side by side in the ribbon showed what should
  // have been obvious: half a pixel of difference at 24px is no difference, and
  // two adjacent buttons carrying the same glyph is worse than one carrying
  // none. The distinction has to be STRUCTURAL — here it is the tail, drawn in
  // the faint reference weight on MEASURE and absent from DIVIDE.
  "draw.divide": (
    <>
      <line x1="3" y1="12" x2="21" y2="12" {...S} />
      <line x1="7.5" y1="8" x2="7.5" y2="16" {...S} />
      <line x1="12" y1="8" x2="12" y2="16" {...S} />
      <line x1="16.5" y1="8" x2="16.5" y2="16" {...S} />
    </>
  ),
  "draw.measure": (
    <>
      {/* Measured: three equal steps of 5. */}
      <line x1="3" y1="12" x2="18" y2="12" {...S} />
      {/* Left over: shorter than a step, and it is what MEASURE leaves behind. */}
      <line x1="18" y1="12" x2="21" y2="12" {...REF} />
      <line x1="8" y1="8" x2="8" y2="16" {...S} />
      <line x1="13" y1="8" x2="13" y2="16" {...S} />
      <line x1="18" y1="8" x2="18" y2="16" {...S} />
    </>
  ),
  // An infinite line: the drawn span plus the two ends running off the glyph.
  "draw.xline": (
    <>
      <line x1="2" y1="19" x2="22" y2="5" {...S} strokeDasharray="0 0" />
      {dot(12, 12)}
      <line x1="2" y1="21" x2="5" y2="19" {...REF} />
    </>
  ),
  "draw.ray": (
    <>
      <line x1="5" y1="18" x2="22" y2="6" {...S} />
      {dot(5, 18)}
    </>
  ),
  "annotate.hatch": (
    <>
      <rect x="4" y="6" width="16" height="12" {...S} />
      <path d="M6 16 10 8M10 16 14 8M14 16 18 8" {...REF} strokeWidth={1.4} opacity={0.7} />
    </>
  ),
  "annotate.gradient": (
    <>
      <rect x="4" y="6" width="16" height="12" {...S} />
      <rect x="5.5" y="7.5" width="4.5" height="9" fill="currentColor" opacity={0.75} />
      <rect x="10" y="7.5" width="4" height="9" fill="currentColor" opacity={0.42} />
      <rect x="14" y="7.5" width="4.5" height="9" fill="currentColor" opacity={0.16} />
    </>
  ),
  // Linework running behind a filled panel and stopping dead at it — the mask
  // is the one shape here drawn OPAQUE, because being opaque is the feature.
  "annotate.mask": (
    <>
      <path d="M3 8h5M16 8h5M3 12h3M18 12h3M3 16h5M16 16h5" {...REF} strokeWidth={1.4} opacity={0.7} />
      <rect x="7" y="5.5" width="10" height="13" {...S} fill="var(--bg-panel)" />
    </>
  ),
  "annotate.hatchedit": (
    <>
      <rect x="4" y="6" width="16" height="12" {...REF} />
      <path d="M6 16 10 8M10 16 14 8M14 16 18 8" {...REF} strokeWidth={1.4} opacity={0.7} />
      <path d="M10 17 18 6" {...S} />
      {dot(18, 6)}
    </>
  ),
  // The hatch rectangle with an arrow coming INTO it, matching HATCHEDIT's
  // "same panel plus the thing being done to it" construction — HATCHEDIT gets a
  // pencil stroke, this gets an arrow arriving.
  "annotate.hatchimport": (
    <>
      <rect x="4" y="6" width="16" height="12" {...REF} />
      <path d="M6 16 10 8M10 16 14 8M14 16 18 8" {...REF} strokeWidth={1.4} opacity={0.7} />
      <path d="M12 20V11M9 14l3 3 3-3" {...S} />
    </>
  ),
  "draw.text": <path d="M6 6h12M12 6v13M9 19h6" {...S} />,
  "draw.style": (
    <>
      <path d="M5 7h9M9.5 7v11M7 18h5" {...S} />
      <circle cx="18" cy="15" r="3.2" {...S} />
    </>
  ),
  "draw.table": (
    <>
      <rect x="3" y="5" width="18" height="14" {...S} />
      <path d="M3 9h18M9 9v10M15 9v10" {...S} strokeWidth={1.2} />
    </>
  ),
  "draw.bomschedule": (
    <>
      <rect x="3" y="4" width="18" height="16" {...S} />
      <path d="M3 8.5h18M3 13h18M8.5 8.5V20M16 8.5V20" {...S} strokeWidth={1.2} />
    </>
  ),
  "modify.tablecsv": (
    <>
      <rect x="3" y="5" width="13" height="14" {...S} />
      <path d="M3 9.5h13M8.5 9.5V19" {...REF} strokeWidth={1.1} />
      <path d="M18 10v8M15.5 15.5 18 18l2.5-2.5" {...S} />
    </>
  ),

  // ── Modify ────────────────────────────────────────────────────────────────
  "modify.move": (
    <>
      <rect x="4" y="12" width="8" height="7" {...REF} />
      <rect x="12" y="5" width="8" height="7" {...S} />
      <path d="M9 12 15 7" {...S} strokeWidth={1.2} />
    </>
  ),
  /**
   * §8.2's UPDATEFIELD: a line of text, and the arc that brings it up to date.
   * ⚠ The refresh arc rather than a clock — the command updates every field
   * kind, and a clock would name the DATE, which is only one of four.
   */
  /**
   * §8.2's FIELD: a placeholder standing where a value will be. The hatched
   * cell is the field, the line beside it the text it sits in.
   * ⚠ Not a calendar — the command places four kinds and a calendar would name
   * the DATE, the same wrong-by-implication as a clock on UPDATEFIELD.
   */
  "annotate.field": (
    <>
      <rect x="3" y="7" width="9" height="10" {...REF} />
      <path d="M5.5 8.5v7M8 8.5v7" {...S} strokeWidth={1.2} />
      <path d="M15 10h6M15 14h4" {...S} />
    </>
  ),
  "annotate.tableupdate": (
    <>
      <rect x="3" y="4" width="13" height="14" {...REF} />
      <path d="M3 8.5h13M8.5 8.5V18" {...REF} strokeWidth={1.1} />
      <path d="M19 11a4 4 0 1 0 1.2 4.5M19 8v3.5h-3.5" {...S} />
    </>
  ),
  "modify.updatefield": (
    <>
      <rect x="3" y="13" width="18" height="6" {...REF} />
      <path d="M6 9a6 6 0 0 1 11-2" {...S} />
      <path d="M17 3v4h-4" {...S} strokeWidth={1.2} />
    </>
  ),
  "modify.copy": (
    <>
      <rect x="3" y="9" width="10" height="9" {...REF} />
      <rect x="9" y="5" width="10" height="9" {...S} />
    </>
  ),
  "modify.rotate": (
    <>
      <path d="M6 15a7 7 0 1 1 4 5" {...S} />
      <path d="M6 11v4.5h4.5" {...S} />
      {dot(12, 12)}
    </>
  ),
  "modify.scale": (
    <>
      <rect x="4" y="12" width="7" height="7" {...REF} />
      <rect x="4" y="5" width="14" height="14" {...S} />
      {dot(4, 19)}
    </>
  ),
  "modify.mirror": (
    <>
      <path d="M9 6 4 12 9 18" {...S} />
      <path d="M15 6 20 12 15 18" {...REF} />
      <line x1="12" y1="3" x2="12" y2="21" {...S} strokeDasharray="2 2.5" strokeWidth={1.2} />
    </>
  ),
  "modify.stretch": (
    <>
      <path d="M4 16h6l4-8h6" {...S} />
      {dot(10, 16)}
      {dot(14, 8)}
      <path d="M17 5l3 3-3 3" {...S} strokeWidth={1.2} />
    </>
  ),
  "modify.align": (
    <>
      <path d="M4 18 10 9" {...REF} />
      <path d="M11 19 20 6" {...S} />
      {dot(11, 19)}
      {dot(20, 6)}
    </>
  ),
  "modify.move3d": (
    <>
      <path d="M12 13 4 9l8-4 8 4z" {...S} />
      <path d="M12 13v7" {...S} />
      <path d="M9 17l3 3 3-3" {...S} />
    </>
  ),
  "modify.trim": (
    <>
      <line x1="12" y1="3" x2="12" y2="21" {...REF} />
      <line x1="3" y1="9" x2="12" y2="9" {...S} />
      <line x1="12" y1="9" x2="21" y2="9" {...REF} strokeDasharray="2 2" />
      <path d="M15 15l5 4M20 15l-5 4" {...S} strokeWidth={1.3} />
    </>
  ),
  "modify.extend": (
    <>
      <line x1="19" y1="3" x2="19" y2="21" {...REF} />
      <line x1="4" y1="12" x2="13" y2="12" {...S} />
      <path d="M13 12h6M16 9l3 3-3 3" {...S} strokeWidth={1.3} />
    </>
  ),
  "modify.break": (
    <>
      <path d="M3 12h6M15 12h6" {...S} />
      <path d="M9 12h6" {...REF} strokeDasharray="2 2" />
      {dot(9, 12)}
      {dot(15, 12)}
    </>
  ),
  "modify.join": (
    <>
      <path d="M4 12h6M20 12h-6" {...S} />
      <path d="M8 9.5 10.5 12 8 14.5M16 9.5 13.5 12 16 14.5" {...S} strokeWidth={1.3} />
      {dot(12, 12)}
    </>
  ),
  "modify.lengthen": (
    <>
      <path d="M3 12h11" {...S} />
      <path d="M14 12h5" {...REF} strokeDasharray="2 2" />
      <path d="M16.5 9 19.5 12 16.5 15" {...S} strokeWidth={1.4} />
      {dot(3, 12)}
    </>
  ),
  "modify.fillet": (
    <>
      <path d="M4 20v-8a6 6 0 0 1 6-6h9" {...S} />
      <path d="M4 12h6V6" {...REF} strokeDasharray="2 2" />
    </>
  ),
  "modify.chamfer": (
    <>
      <path d="M4 20v-9l6-5h9" {...S} />
      <path d="M4 11h6V6" {...REF} strokeDasharray="2 2" />
    </>
  ),
  "modify.offset": (
    <>
      <path d="M5 19V9l7-5" {...S} />
      <path d="M10 20v-9l6-4.5" {...REF} />
      <path d="M15 21v-8l5-3.5" {...REF} />
    </>
  ),
  "modify.array": (
    <>
      <rect x="3" y="3" width="6" height="6" {...S} />
      <rect x="15" y="3" width="6" height="6" {...REF} />
      <rect x="3" y="15" width="6" height="6" {...REF} />
      <rect x="15" y="15" width="6" height="6" {...REF} />
    </>
  ),
  "modify.arrayedit": (
    <>
      <rect x="3" y="4" width="6" height="6" {...S} />
      <rect x="14" y="4" width="6" height="6" {...REF} />
      <rect x="3" y="14" width="6" height="6" {...REF} />
      <path d="M13 20l7-7" {...S} strokeWidth={1.3} />
    </>
  ),
  "modify.properties": (
    <>
      <rect x="4" y="4" width="16" height="16" {...S} />
      <path d="M4 9h16M9 9v11" {...S} strokeWidth={1.2} />
    </>
  ),
  "modify.matchprop": (
    <>
      <rect x="3" y="7" width="7" height="10" {...REF} />
      <rect x="14" y="7" width="7" height="10" {...S} />
      <path d="M10.5 12h3" {...S} strokeWidth={1.3} />
      <path d="M12.5 10.5 14 12l-1.5 1.5" {...S} strokeWidth={1.3} />
    </>
  ),
  /**
   * §6.11's DRAW ORDER — where in the stack, said by POSITION.
   *
   * ⚠ The `REF` idiom the rest of this file uses: faint is what the command acts
   * ON — the rest of the drawing — and the solid bar is the selection being
   * moved through it. No arrows, because the three read as a set: the solid bar
   * sits at the top, the bottom, or between, which is the whole of what the
   * three commands do.
   */
  "modify.bringtofront": (
    <>
      <rect x="4" y="3" width="16" height="6" {...S} />
      <path d="M4 13h16M4 17h16M4 21h16" {...REF} />
    </>
  ),
  "modify.sendtoback": (
    <>
      <path d="M4 3h16M4 7h16M4 11h16" {...REF} />
      <rect x="4" y="15" width="16" height="6" {...S} />
    </>
  ),
  "modify.draworder": (
    <>
      <path d="M4 4h16" {...REF} />
      <rect x="4" y="9" width="16" height="6" {...S} />
      <path d="M4 20h16" {...REF} />
    </>
  ),
  "modify.textedit": (
    <>
      <path d="M5 7h10M10 7v10M7.5 17h5" {...S} />
      <path d="M14 20l6-6" {...S} strokeWidth={1.3} />
    </>
  ),
  "modify.tableedit": (
    <>
      <rect x="3" y="5" width="18" height="14" {...REF} />
      <path d="M3 9h18M9 9v10M15 9v10" {...REF} strokeWidth={1.1} />
      <rect x="3" y="9" width="18" height="5" {...S} />
    </>
  ),
  "modify.tablecell": (
    <>
      <rect x="3" y="5" width="18" height="14" {...REF} />
      <path d="M3 9h18M9 9v10M15 9v10" {...REF} strokeWidth={1.1} />
      <rect x="9" y="9" width="6" height="5" {...S} />
    </>
  ),
  "modify.splinedit": (
    <>
      <path d="M3 16c4 0 3-8 7-8s4 8 9 4" {...S} />
      {dot(3, 16)}
      {dot(10, 8)}
      {dot(19, 12)}
    </>
  ),
  "modify.geoconstraint": (
    <>
      <path d="M4 17L19 7" {...S} />
      <path d="M4 21L19 11" {...REF} />
      <circle cx="8" cy="7" r="2.2" {...S} />
      <path d="M15 17h5M17.5 14.5v5" {...S} strokeWidth={1.3} />
    </>
  ),
  "modify.dimconstraint": (
    <>
      <path d="M5 17h14" {...S} />
      <path d="M5 7v10M19 7v10" {...REF} />
      <path d="M5 10h14" {...S} strokeWidth={1.3} />
      <rect x="9.5" y="7" width="5" height="6" rx="0.8" {...S} />
    </>
  ),
  "modify.autoconstrain": (
    <>
      <path d="M5 18h14M5 18V6" {...S} />
      <path d="M9 14l7-7" {...REF} />
      <path d="M16 5v4M14 7h4" {...S} strokeWidth={1.3} />
    </>
  ),
  "modify.gccoincident": (
    <>
      <circle cx="12" cy="12" r="3" {...S} />
      <path d="M5 18l5-5M19 6l-5 5" {...REF} />
    </>
  ),
  "modify.gchorizontal": (
    <>
      <path d="M4 15h16" {...S} />
      <path d="M8 6v6M16 6v6M8 9h8" {...REF} />
    </>
  ),
  "modify.gcvertical": (
    <>
      <path d="M12 4v16" {...S} />
      <path d="M5 6l3 7 3-7" {...REF} />
    </>
  ),
  "modify.gcperpendicular": (
    <>
      <path d="M5 18h14M12 18V6" {...S} />
      <path d="M12 14h4v4" {...REF} />
    </>
  ),
  "modify.gcparallel": (
    <>
      <path d="M5 18L13 6M11 18L19 6" {...S} />
    </>
  ),
  "modify.gctangent": (
    <>
      <circle cx="12" cy="14" r="5" {...S} />
      <path d="M4 9h16" {...S} />
    </>
  ),
  "modify.gcequal": (
    <>
      <path d="M5 9h14M5 15h14" {...S} />
    </>
  ),
  "modify.gcfix": (
    <>
      <rect x="7" y="11" width="10" height="8" rx="1.2" {...S} />
      <path d="M9 11V8a3 3 0 0 1 6 0v3" {...S} />
    </>
  ),
  "modify.dcdistance": (
    <>
      <path d="M5 17h14" {...S} />
      <path d="M5 7v10M19 7v10" {...REF} />
      <path d="M5 10h14" {...S} />
    </>
  ),
  "modify.dcradius": (
    <>
      <circle cx="12" cy="12" r="7" {...REF} />
      <path d="M12 12l5-5" {...S} />
      {dot(12, 12)}
    </>
  ),
  "modify.dcangle": (
    <>
      <path d="M5 18h14M5 18L16 6" {...S} />
      <path d="M12 18a7 7 0 0 0-2-5" {...REF} />
    </>
  ),
  "modify.erase": (
    <>
      <path d="M5 19h14" {...S} />
      <path d="M8 15 16 5" {...REF} strokeDasharray="2 2" />
      <path d="M7 6l10 10M17 6L7 16" {...S} />
    </>
  ),
  "modify.detach": (
    <>
      <path d="M11 5H4v14h7" {...S} />
      <path d="M15 5h5v14h-5" {...REF} />
      <path d="M13 9v6" {...REF} strokeDasharray="2 2" />
    </>
  ),
  "modify.oops": (
    <>
      <rect x="8" y="10" width="10" height="8" {...REF} strokeDasharray="2 2" />
      <path d="M6 13A7 7 0 0 1 19 9" {...S} />
      <path d="M6 9v4h4" {...S} strokeWidth={1.4} />
    </>
  ),
  // §3.1's WINDOW is a solid border and its crossing is dashed, which is the
  // whole reason this glyph and QSELECT's below are not the same rectangle: the
  // dashed one already means "a box that catches what it touches" everywhere
  // else a drafter sees it. Two corner grips, because two corners is what the
  // typed form asks for (§3.4).
  "modify.select": (
    <>
      <rect x="3.5" y="6" width="17" height="12" {...S} />
      <circle cx="9" cy="12" r="2.6" {...REF} />
      <path d="M14 9.5h4.5v5H14z" {...REF} />
      {dot(3.5, 6)}
      {dot(20.5, 18)}
    </>
  ),
  "modify.qselect": (
    <>
      <rect x="3" y="5" width="18" height="14" {...S} strokeDasharray="3 2.5" />
      <path d="M9 12h6M12 9v6" {...S} strokeWidth={1.3} />
    </>
  ),
  "modify.filter": (
    <>
      <path d="M4 5h16l-6 7v7l-4-2.5V12z" {...S} />
    </>
  ),
  "modify.selectsimilar": (
    <>
      <circle cx="7" cy="8" r="3.2" {...S} />
      <circle cx="17" cy="8" r="3.2" {...S} />
      <circle cx="12" cy="17" r="3.2" {...REF} />
    </>
  ),
  "edit.copyclip": (
    <>
      <rect x="4" y="4" width="10" height="12" rx="1" {...S} />
      <path d="M10 8h10v12H10Z" {...S} />
    </>
  ),
  "edit.pasteclip": (
    <>
      <path d="M6 6h12v14H6Z" {...S} />
      <path d="M9.5 6V4.5h5V6Z" {...S} />
      <path d="M9 13h6M9 16.5h4" {...S} strokeWidth={1.2} />
    </>
  ),
  "inquiry.id": (
    <>
      <path d="M12 4v5M12 15v5M4 12h5M15 12h5" {...S} strokeWidth={1.3} />
      <circle cx="12" cy="12" r="3.2" {...S} />
      {dot(12, 12)}
    </>
  ),
  "inquiry.dist": (
    <>
      <path d="M5 12h14" {...S} />
      <path d="M5 9v6M19 9v6" {...S} strokeWidth={1.3} />
      {dot(5, 12)}
      {dot(19, 12)}
    </>
  ),
  "inquiry.massprop": (
    <>
      <path d="M5 8.5 12 5l7 3.5v7L12 19l-7-3.5Z" {...S} />
      <path d="M5 8.5 12 12l7-3.5M12 12v7" {...S} strokeWidth={1.1} />
      {dot(12, 12)}
    </>
  ),
  "inquiry.area": (
    <>
      <path d="M4 18 8 6l9 2 3 10z" {...S} />
      <path d="M7 16 9 10M11 17 14 9M15 17 17 12" {...REF} strokeWidth={1.2} />
    </>
  ),
  "inquiry.list": (
    <>
      <path d="M9 7h11M9 12h11M9 17h7" {...S} />
      {dot(5, 7)}
      {dot(5, 12)}
      {dot(5, 17)}
    </>
  ),
  "inquiry.ifcbrowser": (
    <>
      <path d="M4 5h16v14H4z" {...REF} />
      <path d="M8 9h4M10 13h6M10 16h5" {...S} />
      {dot(7, 9)}
      {dot(7, 13)}
    </>
  ),
  // A plate with a bore, and a tick: the profile checked.
  "cam.profilecheck": (
    <>
      <path d="M4 5h13v8" {...S} />
      <path d="M4 5v14h8" {...S} />
      <circle cx="10" cy="11" r="2.5" {...REF} />
      <path d="m14 17 2.5 2.5L21 14" {...S} strokeWidth={1.4} />
    </>
  ),
  // The same plate with its bore, and an arrow leaving it: the profiles sent out.
  "cam.profileout": (
    <>
      <path d="M4 5h11v5" {...S} />
      <path d="M4 5v14h9" {...S} />
      <circle cx="9.5" cy="11" r="2.5" {...REF} />
      <path d="M14 16h7m-2.5-2.5L21 16l-2.5 2.5" {...S} strokeWidth={1.4} />
    </>
  ),
  // The same plate sent out as a curve — the SVG, which keeps arcs as arcs.
  "cam.profilesvg": (
    <>
      <path d="M4 5h11v5" {...S} />
      <path d="M4 5v14h9" {...S} />
      <circle cx="9.5" cy="11" r="2.5" {...REF} />
      <path d="M14 19c1.5-4 4-5.5 7-5.5m-2.5-2.5L21 13.5 18.5 16" {...S} strokeWidth={1.4} />
    </>
  ),
  // Toolpath passes + step-down Z: 2.5D CNC G-code export.
  "cam.gcodeout": (
    <>
      <rect x="4" y="6" width="16" height="12" rx="1.5" {...REF} />
      <path d="M8 10h6M8 14h8M17 7v5l-2-1.5M17 12l2-1.5" {...S} />
    </>
  ),
  // Concentric pocket clearing rings inside a closed boundary.
  "cam.pocketout": (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" {...REF} />
      <rect x="6.5" y="7.5" width="11" height="9" rx="1.2" {...S} />
      <rect x="9.5" y="10.2" width="5" height="3.6" rx="0.6" {...S} />
    </>
  ),
  // Toolpath preview with dashed rapids and lead-in entry dot.
  "cam.preview": (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1.5" {...S} />
      <path d="M7 9l4 6 6-8" {...REF} strokeDasharray="2 2" />
      {dot(7, 9)}
    </>
  ),
  // Drill hole centers with peck reticle and crosshair: CAM drill G-code export.
  "cam.drillout": (
    <>
      <circle cx="9" cy="10" r="3.5" {...S} />
      <circle cx="16.5" cy="15.5" r="2.5" {...REF} />
      <path d="M9 4.5v11M3.5 10h11M9 10l7.5 5.5" {...S} />
    </>
  ),
  // A sheet with packed rectangles inside it: 2D nesting.
  "cam.nest2d": (
    <>
      <rect x="3" y="4" width="18" height="16" {...REF} />
      <rect x="5.5" y="6.5" width="7" height="5" {...S} />
      <rect x="5.5" y="13" width="13" height="4.5" {...S} />
      <rect x="14.5" y="6.5" width="4" height="5" {...S} />
    </>
  ),
  // Letter 'A' outlined with vertex handles: text to vector outlines.
  "cam.textoutline": (
    <>
      <path d="M6 19 12 5l6 14M8.2 14h7.6" {...S} />
      {dot(6, 19)}
      {dot(12, 5)}
      {dot(18, 19)}
    </>
  ),

  // ── Annotate ──────────────────────────────────────────────────────────────
  "annotate.dimlinear": (
    <>
      <path d="M4 8v10M20 8v10" {...REF} />
      <path d="M4 13h16M6 11l-2 2 2 2M18 11l2 2-2 2" {...S} />
    </>
  ),
  "annotate.dimaligned": (
    <>
      <path d="M5 19 8 22M19 5l3 3" {...REF} />
      <path d="M5 17 17 5M7 16l-2 1 1-2M15 6l2-1-1 2" {...S} />
    </>
  ),
  "annotate.dimangular": (
    <>
      <path d="M4 20 20 20M4 20 16 6" {...REF} />
      <path d="M14 20A10 10 0 0 0 11.5 13" {...S} />
    </>
  ),
  // §8.14. A dimension arc CONCENTRIC with the faint one it measures, with the
  // two radial extension lines that carry it out there — the same picture
  // DIMANGULAR draws, which is the point: what separates them is that this one's
  // text is a length. Drawing it as a straight dimension over a chord would show
  // the distance ACROSS, which is the one thing this command is not.
  "annotate.dimarc": (
    <>
      <path d="M5.9 16.9A8 8 0 0 1 18.1 16.9" {...REF} />
      <path d="M3.6 14.9A11 11 0 0 1 20.4 14.9M5.4 16.5 3.1 14.5M18.6 16.5 20.9 14.5" {...S} />
    </>
  ),
  // §8.13. The cross IS the mark, drawn faint against the circle it belongs to,
  // so the glyph reads as "this circle, marked" rather than as a plus sign.
  "annotate.centermark": (
    <>
      <circle cx="12" cy="12" r="7.5" {...REF} />
      <path d="M12 7.5v9M7.5 12h9" {...S} />
    </>
  ),
  // Two faint edges and the dashed axis between them — the drawing convention a
  // drafter recognises faster than any metaphor for it.
  "annotate.centerline": (
    <>
      <path d="M6 4v16M18 4v16" {...REF} />
      <path d="M12 3v4M12 9.5v5M12 17v4" {...S} />
    </>
  ),
  "annotate.dimradius": (
    <>
      <circle cx="11" cy="13" r="7" {...REF} />
      <path d="M11 13 20 6M17 7l3-1-1 3" {...S} />
    </>
  ),
  // §8.15. The faint arc, and a leader with the KINK in it that names the
  // command — starting short of the centre, because the centre is the thing
  // this dimension exists not to draw.
  // §5.14. A filled-looking outline with a HOLE in it — the one thing a region
  // can express that a closed polyline cannot, which is why that is the glyph.
  "draw.region": (
    <>
      <path d="M4 5h16v14H4z" {...REF} />
      <path d="M6.5 7.5h11v9h-11zM11 10.5h2.5v3H11z" {...S} />
    </>
  ),
  "annotate.dimjogged": (
    <>
      <path d="M4 19A15 15 0 0 1 20 6" {...REF} />
      <path d="M17 20 13.5 15.5 10.5 17 7.5 13 5 9.8" {...S} />
    </>
  ),
  "annotate.dimdiameter": (
    <>
      <circle cx="12" cy="12" r="8" {...REF} />
      <path d="M6.5 17.5 17.5 6.5M8 7l-1.5 1 1 1.5M16 17l1.5-1-1-1.5" {...S} />
    </>
  ),
  "annotate.dimordinate": (
    <>
      <path d="M4 20V4M4 20h16" {...REF} />
      <path d="M12 20v-8h6" {...S} />
      {dot(12, 20)}
    </>
  ),
  /**
   * ⚠ A RUN: four extension lines, three measured gaps, one dimension line.
   * `dimcontinue` below draws three uprights and a single span, which is one
   * dimension continued; this is what a whole selection becomes at once.
   */
  "annotate.qdim": (
    <>
      <path d="M3 6v12M9 6v12M15 6v12M21 6v12" {...REF} />
      <path d="M3 15h18" {...S} />
      {dot(3, 15)}
      {dot(9, 15)}
      {dot(15, 15)}
      {dot(21, 15)}
    </>
  ),
  "annotate.dimcontinue": (
    <>
      <path d="M3 8v9M11 8v9M21 8v9" {...REF} />
      <path d="M3 13h18" {...S} />
      <path d="M5 11l-2 2 2 2M19 11l2 2-2 2" {...S} strokeWidth={1.3} />
    </>
  ),
  "annotate.dimbaseline": (
    <>
      <path d="M3 4v17" {...REF} />
      <path d="M3 9h10M3 15h18" {...S} />
      <path d="M11 7l2 2-2 2M16 13l2 2-2 2" {...S} strokeWidth={1.3} />
    </>
  ),
  "annotate.leader": (
    <>
      <path d="M4 19 11 12h9" {...S} />
      <path d="M4 19 7.6 18.2M4 19 4.9 15.4" {...S} strokeWidth={1.4} />
      <path d="M13 8h7" {...REF} />
    </>
  ),
  "annotate.dimstyle": (
    <>
      <path d="M4 9v8M20 9v8" {...REF} />
      <path d="M4 13h16" {...S} />
      <circle cx="12" cy="13" r="3.4" {...S} />
    </>
  ),
  "annotate.mleaderstyle": (
    <>
      <path d="M4 17 10 8h5" {...S} />
      <path d="M4 17l3.2-1.2-1.4-2.1z" fill="currentColor" />
      <rect x="15.5" y="5.5" width="5" height="5" {...S} />
    </>
  ),
  "annotate.dimoverride": (
    <>
      <path d="M3 16h18" {...REF} />
      <path d="M3 13v6M21 13v6" {...REF} />
      <rect x="8" y="4" width="8" height="7" {...S} />
      <path d="M10.5 7.5h3" {...S} strokeWidth={1.2} />
    </>
  ),
  "annotate.textmask": (
    <>
      <rect x="4" y="7" width="16" height="10" {...S} />
      <path d="M7 11h10M7 14h6" {...REF} />
    </>
  ),
  "annotate.hpgaptol": (
    <>
      <path d="M4 6h7M13 6h7M4 18h7M13 18h7" {...S} />
      <path d="M6 15 10 9M14 15l4-6" {...REF} />
    </>
  ),
  "annotate.hpxline": (
    <>
      <path d="M7 16 12 7l5 9" {...S} />
      <path d="M8.5 13.5h7M10 11h4" {...S} strokeWidth={1.1} />
      <path d="M2 16h20" {...REF} />
    </>
  ),
  "annotate.cannoscale": (
    <>
      <path d="M4 20 20 4" {...S} />
      <path d="M4 14v6h6" {...REF} />
      <path d="M6 6h5M8.5 6v5" {...S} strokeWidth={1.3} />
    </>
  ),
  "annotate.annotative": (
    <>
      <path d="M6 18 12 5l6 13M8.5 14h7" {...S} />
      <circle cx="19" cy="19" r="3" {...REF} />
    </>
  ),
  "annotate.objectscale": (
    <>
      <path d="M5 19V9l6-4" {...REF} />
      <path d="M5 19h10l5-5" {...S} />
      {dot(5, 19)}
    </>
  ),
  "annotate.annoautoscale": (
    <>
      <path d="M6 17 11 6l5 11M8 14h6" {...S} />
      <path d="M18 8a5 5 0 1 1-1 8" {...REF} />
    </>
  ),
  "annotate.annoallvisible": (
    <>
      <path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z" {...S} />
      <circle cx="12" cy="12" r="2.6" {...S} />
    </>
  ),

  // ── Structure ─────────────────────────────────────────────────────────────
  "layer.manage": (
    <>
      <path d="M12 4 3 8.5 12 13l9-4.5z" {...S} />
      <path d="M3 13 12 17.5 21 13" {...REF} />
      <path d="M3 17 12 21.5 21 17" {...REF} />
    </>
  ),
  // The layer stack with its top sheet struck through — off, not gone.
  // Scissors over a dashed line — cut, not copy.
  "edit.cutclip": (
    <>
      <path d="M4 4 L14 14 M4 14 L14 4" {...S} />
      <circle cx="16.5" cy="17" r="2.4" {...S} />
      <circle cx="16.5" cy="6" r="2.4" {...S} />
      <path d="M20 11 H22" {...REF} />
    </>
  ),
  // The clipboard handing over a BLOCK — a framed shape, not loose geometry.
  "edit.pasteblock": (
    <>
      <path d="M7 4h10v16H7z" {...S} />
      <path d="M10 2.5h4v3h-4z" {...S} />
      <rect x="9.5" y="9" width="6" height="6" {...S} />
      <path d="M9.5 9 L15.5 15 M15.5 9 L9.5 15" {...REF} />
    </>
  ),
  // The scalloped outline itself, which is the whole of what the command says.
  "draw.revcloud": (
    <>
      <path
        d="M5 9a2.6 2.6 0 0 1 3.6-2.4A2.6 2.6 0 0 1 12.6 5a2.6 2.6 0 0 1 4 1.6A2.6 2.6 0 0 1 19 11a2.6 2.6 0 0 1-1.6 3.6A2.6 2.6 0 0 1 14 18.4 2.6 2.6 0 0 1 9.6 19 2.6 2.6 0 0 1 5.6 16 2.6 2.6 0 0 1 5 9z"
        {...S}
      />
    </>
  ),
  // A wandering hand, with the sample points that became vertices on it. The
  // dots are the command's actual subject: the increment is what SKETCH asks.
  "draw.sketch": (
    <>
      <path d="M3.5 16.5c2-.5 2.6-4.4 4.4-5.2 1.9-.8 2.2 3.1 4 2.4 1.8-.7 1.5-6.2 3.4-7 1.6-.7 3.3 2.1 5.2 1.4" {...S} />
      <circle cx="7.9" cy="11.3" r="1.05" {...S} />
      <circle cx="11.9" cy="13.7" r="1.05" {...S} />
      <circle cx="15.3" cy="6.7" r="1.05" {...S} />
    </>
  ),
  "layer.off": (
    <>
      <path d="M12 4 3 8.5 12 13l9-4.5z" {...S} />
      <path d="M3 13 12 17.5 21 13" {...REF} />
      <path d="M5 3.5 19 17.5" {...S} />
    </>
  ),
  // The stack with a rising arrow — everything brought back into view.
  "layer.on": (
    <>
      <path d="M12 7 3 11.5 12 16l9-4.5z" {...S} />
      <path d="M3 16 12 20.5 21 16" {...REF} />
      <path d="M12 6 V1 M9.5 3 L12 0.6 L14.5 3" {...S} />
    </>
  ),
  // ONE sheet, ringed: the rest of the stack has gone away around it.
  "layer.isolate": (
    <>
      <path d="M12 8 5 11.5 12 15l7-3.5z" {...S} />
      <circle cx="12" cy="11.5" r="9" {...S} strokeDasharray="2.6 2.6" />
    </>
  ),
  // The stack under a snowflake — frozen, which is more than hidden.
  "layer.freeze": (
    <>
      <path d="M12 9 4 13l8 4 8-4z" {...S} />
      <path d="M17.5 1.5 V9 M14.5 3 L17.5 5.4 L20.5 3 M14.8 6.6 L17.5 8.2 L20.2 6.6" {...S} strokeWidth={1.2} />
    </>
  ),
  "layer.assign": (
    <>
      <path d="M12 3 4 7l8 4 8-4z" {...S} />
      <path d="M4 13l8 4 8-4" {...REF} />
      <path d="M15 20h6M18 17l3 3-3 3" {...S} strokeWidth={1.3} />
    </>
  ),
  // `docs/internal/MATERIALS_SCOPE.md` §9: the Materials panel's ball, with the arrow
  // CHLAYER's glyph uses for "onto the selection".
  "material.assign": (
    <>
      <circle cx="10" cy="10" r="7" {...S} />
      <path d="M5.5 11.5a5 3 0 0 0 9 0" {...REF} />
      <path d="M15 20h6M18 17l3 3-3 3" {...S} strokeWidth={1.3} />
    </>
  ),
  "material.preset": (
    <>
      <circle cx="10" cy="10" r="6.5" {...S} />
      <path d="M6 8.5a4 2.5 0 0 1 8 0" {...REF} />
      <path d="M16 15l2 2 3.5-4" {...S} strokeWidth={1.5} />
    </>
  ),
  "material.shaderGraph": (
    <>
      <rect x="3" y="4" width="6" height="5" rx="1" {...S} />
      <rect x="15" y="15" width="6" height="5" rx="1" {...S} />
      <path d="M9 6.5c4 0 2 11 6 11" {...REF} />
    </>
  ),
  "layer.rename": (
    <>
      <path d="M12 4 4 8l8 4 8-4z" {...S} />
      <path d="M4 13l8 4 8-4" {...REF} />
      <path d="M13 21l7-7" {...S} strokeWidth={1.3} />
    </>
  ),
  "block.define": (
    <>
      <rect x="4" y="4" width="16" height="16" {...S} />
      {dot(4, 4)}
      {dot(20, 4)}
      {dot(4, 20)}
      {dot(20, 20)}
    </>
  ),
  "block.insert": (
    <>
      <rect x="8" y="8" width="12" height="12" {...S} />
      <path d="M4 4h6M4 4v6" {...REF} />
      {dot(8, 8)}
    </>
  ),
  "block.explode": (
    <>
      <path d="M4 4h6v6H4z" {...S} />
      <path d="M14 4h6v6h-6z" {...S} />
      <path d="M4 14h6v6H4z" {...S} />
      <path d="M14 14h6v6h-6z" {...REF} />
    </>
  ),
  "block.attdef": (
    <>
      <rect x="3" y="4" width="18" height="16" {...REF} />
      <path d="M6 9h8l3 3-3 3H6z" {...S} />
      {dot(6, 12)}
    </>
  ),
  "block.attedit": (
    <>
      <rect x="3" y="4" width="18" height="16" {...REF} />
      <path d="M6 9h8l3 3-3 3H6z" {...REF} />
      <path d="M8 16 16 8" {...S} />
      {dot(16, 8)}
    </>
  ),
  "block.balign": (
    <>
      <path d="M3 20 L21 8" {...S} />
      <rect x="7.5" y="9.5" width="9" height="5" transform="rotate(-33.7 12 12)" {...S} />
    </>
  ),
  "block.compnew": (
    <>
      <rect x="3" y="4" width="5" height="4" {...S} />
      <rect x="3" y="16" width="5" height="4" {...S} />
      <path d="M8 6 H11 V12 H13" {...S} />
      <path d="M8 18 H11 V12" {...S} />
      <path d="M18 8 V16 M14 12 H22" {...S} />
    </>
  ),
  "block.compstate": (
    <>
      <rect x="3" y="6" width="10" height="12" {...S} />
      <path d="M15 9 H21 M15 12 H21 M15 15 H21" {...S} />
      <path d="M6 9.5 L8 11.5 L11 8" {...S} />
    </>
  ),
  // A component with one of its parameters labelled: a tag on a string.
  "block.compparam": (
    <>
      <rect x="3" y="6" width="10" height="12" {...S} />
      <path d="M6 10 H10 M6 13 H8" {...S} />
      <path d="M15 9 L19 9 L22 12 L19 15 L15 15 Z" {...S} />
      <circle cx="17" cy="12" r="0.8" {...S} />
    </>
  ),
  "block.compedit": (
    <>
      <rect x="3" y="6" width="10" height="12" {...S} />
      <path d="M6 10 H10 M6 13 H10" {...S} />
      <path d="M15 8 H21 M18 8 V16 M15 16 H21" {...S} />
    </>
  ),
  "block.attext": (
    <>
      <rect x="3" y="4" width="12" height="16" {...REF} />
      <path d="M5 9h5l2.5 3-2.5 3H5z" {...REF} />
      <path d="M15 12h6" {...S} />
      <path d="M18.5 9.5 21 12l-2.5 2.5" {...S} strokeWidth={1.4} />
    </>
  ),
  "block.purge": (
    <>
      <path d="M5 7h14l-1.3 13H6.3z" {...S} />
      <path d="M9 7V4.5h6V7" {...S} />
      <path d="M10 11v5M14 11v5" {...REF} />
    </>
  ),
  /**
   * §7.5a's libraries: stacked sheets with a tab, which is a FOLDER of drawings
   * rather than one. Deliberately not the block glyph with a decoration — a
   * library is not a kind of block, it is where blocks are kept.
   */
  "block.library": (
    <>
      <path d="M4 7h6l2 2h8" {...S} />
      <rect x="4" y="9" width="16" height="10" rx="1" {...S} />
      <path d="M9 13h6" {...REF} />
    </>
  ),
  "block.wblock": (
    <>
      <rect x="3" y="6" width="10" height="12" {...S} />
      {dot(3, 6)}
      <path d="M15 12h6" {...S} />
      <path d="M18.5 9.5 21 12l-2.5 2.5" {...S} strokeWidth={1.4} />
    </>
  ),
  "xref.manage": (
    <>
      <rect x="3" y="4" width="12" height="12" {...S} />
      <rect x="9" y="8" width="12" height="12" {...REF} strokeDasharray="3 2" />
    </>
  ),
  // §7.5b's UNDERLAY (attach): a dashed page arriving onto the sheet. The same
  // dashed-REF frame the extract glyph uses, so the pair reads as one family,
  // with the arrow pointing IN rather than out.
  "underlay.attach": (
    <>
      <rect x="10" y="4" width="12" height="16" {...REF} strokeDasharray="3 2" />
      <path d="M2 12h6" {...S} />
      <path d="M5.5 9.5 8 12l-2.5 2.5" {...S} strokeWidth={1.4} />
    </>
  ),
  // §7.5b's UNDERLAYEXTRACT: the page drawn as a REFERENCE is drawn — dashed and
  // recessive, which is what an underlay looks like on the canvas — with the
  // rubber-banded area SOLID and coming out of it. The two stroke weights carry
  // the whole idea: paint on the left, geometry Draft owns on the right.
  "underlay.extract": (
    <>
      <rect x="2" y="4" width="12" height="16" {...REF} strokeDasharray="3 2" />
      <rect x="5" y="9" width="6" height="6" {...S} />
      <path d="M15 12h6" {...S} />
      <path d="M18.5 9.5 21 12l-2.5 2.5" {...S} strokeWidth={1.4} />
    </>
  ),
  "xref.xclip": (
    <>
      <rect x="3" y="4" width="18" height="16" {...REF} strokeDasharray="3 2" />
      <path d="M7 7h7l3 5-3 5H8z" {...S} />
      {dot(7, 7)}
      {dot(17, 12)}
    </>
  ),
  "group.create": (
    <>
      <rect x="3" y="5" width="18" height="14" {...S} strokeDasharray="3 2.5" />
      <rect x="6" y="8" width="5" height="4" {...REF} />
      <circle cx="16" cy="14" r="3" {...REF} />
    </>
  ),
  "group.ungroup": (
    <>
      <path d="M3 9V5h5M16 5h5v4M21 15v4h-5M8 19H3v-4" {...REF} />
      <rect x="5" y="9" width="6" height="5" {...S} />
      <circle cx="16" cy="14" r="3" {...S} />
    </>
  ),
  "group.edit": (
    <>
      <rect x="3" y="5" width="18" height="14" {...REF} strokeDasharray="3 2.5" />
      <rect x="6" y="9" width="7" height="6" {...S} />
      {dot(6, 9)}
      {dot(13, 15)}
    </>
  ),
  "group.pickstyle": (
    <>
      <rect x="3" y="5" width="18" height="14" {...REF} strokeDasharray="3 2.5" />
      <rect x="5" y="8" width="6" height="5" {...REF} />
      <circle cx="16" cy="14" r="3" {...S} />
      {dot(16, 14)}
    </>
  ),
  "style.cecolor": (
    <>
      <circle cx="12" cy="12" r="7.5" {...S} />
      <path d="M12 4.5a7.5 7.5 0 0 1 0 15z" fill="currentColor" stroke="none" />
    </>
  ),
  "style.celtype": <path d="M3 12h5M11 12h3M17 12h4" {...S} />,
  "style.celweight": (
    <>
      <path d="M3 7h18" {...S} strokeWidth={1} />
      <path d="M3 12h18" {...S} strokeWidth={2} />
      <path d="M3 17.5h18" {...S} strokeWidth={3.4} />
    </>
  ),
  // PLOTSTYLE's printer, small, over strokes at two weights: "how the next
  // thing will plot", beside CELWEIGHT's three strokes.
  "style.cplotstyle": (
    <>
      <path d="M8 7V3h8v4" {...REF} />
      <rect x="5" y="7" width="14" height="6" {...S} />
      <path d="M4 17h16" {...S} strokeWidth={1} />
      <path d="M4 21h16" {...S} strokeWidth={2.6} />
    </>
  ),
  "style.linetype": (
    <>
      <path d="M3 8h5M11 8h3M17 8h4" {...S} />
      <path d="M12 15 4 19l8 3 8-3z" {...REF} />
    </>
  ),
  "style.lineweight": (
    <>
      <path d="M3 8h18" {...S} strokeWidth={1} />
      <path d="M3 13h18" {...S} strokeWidth={3} />
      <path d="M12 17 5 20l7 2 7-2z" {...REF} />
    </>
  ),
  "style.ltscale": (
    <>
      <path d="M3 9h4M10 9h4M17 9h4" {...S} />
      <path d="M3 16h2M8 16h2M13 16h2M18 16h2" {...S} />
    </>
  ),
  "style.plinegen": (
    <>
      <polyline points="4 16 10 8 16 16 20 10" {...S} strokeDasharray="3 2" />
      {dot(10, 8)}
      {dot(16, 16)}
    </>
  ),
  "layout.manage": (
    <>
      <rect x="3" y="5" width="18" height="14" {...S} />
      <path d="M3 9h18" {...S} strokeWidth={1.2} />
      <path d="M7 5v4" {...S} strokeWidth={1.2} />
    </>
  ),
  "layout.sheetset": (
    <>
      <rect x="4" y="7" width="13" height="13" {...S} />
      <path d="M8 4h12v12" {...REF} />
      <path d="M7 12h7M7 15.5h5" {...S} strokeWidth={1.2} />
    </>
  ),
  "file.audit": (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" {...REF} />
      <path d="m8 12 3 3 5-6" {...S} />
    </>
  ),
  "file.recover": (
    <>
      <path d="M5 4h10l4 4v12H5z" {...REF} />
      <path d="M12 10v6M9 13h6" {...S} />
    </>
  ),
  "block.designcenter": (
    <>
      <rect x="3" y="4" width="18" height="16" rx="1.5" {...REF} />
      <path d="M10 4v16" {...S} strokeWidth={1.2} />
      <rect x="13" y="7" width="5" height="4" {...S} />
      <rect x="13" y="13" width="5" height="4" {...S} />
    </>
  ),
  "annotate.spell": (
    <>
      <path d="M5 17 8.5 7 12 17M6.2 14h4.6" {...S} />
      <path d="m14 14 2.2 2.2L20 11.5" {...S} />
    </>
  ),
  "annotate.tolerance": (
    <>
      <rect x="3" y="7" width="18" height="10" {...S} />
      <path d="M9 7v10M15 7v10" {...S} strokeWidth={1.2} />
      <circle cx="6" cy="12" r="1.8" {...S} strokeWidth={1.2} />
      <path d="M6 9.5v5M3.5 12h5" {...S} strokeWidth={1} />
    </>
  ),
  "layout.mview": (
    <>
      <rect x="3" y="5" width="18" height="14" {...REF} />
      <rect x="7" y="8" width="10" height="8" {...S} />
    </>
  ),
  "layout.vpscale": (
    <>
      <rect x="4" y="6" width="16" height="12" {...REF} />
      <path d="M8 15 16 9M8 11v4h4" {...S} />
    </>
  ),
  "layout.vplock": (
    <>
      <rect x="3" y="5" width="18" height="14" {...REF} />
      <rect x="9" y="12" width="6" height="5" {...S} />
      <path d="M10.5 12v-2a1.5 1.5 0 0 1 3 0v2" {...S} />
    </>
  ),
  "layout.plot": (
    <>
      <path d="M7 9V4h10v5" {...S} />
      <rect x="4" y="9" width="16" height="7" {...S} />
      <path d="M7 16h10v4H7z" {...REF} />
    </>
  ),
  "layout.plotstyle": (
    <>
      <path d="M7 9V4h10v5" {...REF} />
      <rect x="4" y="9" width="16" height="7" {...S} />
      <circle cx="12" cy="19" r="2.6" {...S} />
    </>
  ),
  "layout.mspace": (
    <>
      <rect x="3" y="5" width="18" height="14" {...REF} />
      <rect x="7" y="8" width="10" height="8" {...S} />
      <path d="M9 13.5 12 10l3 3.5z" {...S} strokeWidth={1.3} />
      <path d="M9 13.5h6" {...S} strokeWidth={1.3} />
    </>
  ),
  "layout.pspace": (
    <>
      <rect x="3" y="5" width="18" height="14" {...S} />
      <rect x="7" y="8" width="10" height="8" {...REF} />
      <path d="M14 19v-3h7" {...S} strokeWidth={1.2} />
    </>
  ),
  "layout.vpview": (
    <>
      <rect x="3" y="6" width="18" height="12" {...S} />
      <path d="M12 9 7 16M12 9 17 16" {...S} strokeWidth={1.4} />
      <path d="M7.6 14.5a6 6 0 0 0 8.8 0" {...REF} />
      {dot(12, 9)}
    </>
  ),
  "layout.vplayer": (
    <>
      <rect x="3" y="5" width="18" height="14" {...S} />
      <path d="M12 8 7 10.5 12 13l5-2.5z" {...REF} />
      <path d="M7 13.5 12 16l5-2.5" {...REF} />
    </>
  ),
  "layout.vpclip": (
    <>
      <rect x="3" y="5" width="18" height="14" {...REF} />
      <path d="M7 8h8l2 4-3 5H8z" {...S} />
    </>
  ),
  "layout.pagesetup": (
    <>
      <rect x="5" y="3" width="14" height="18" {...S} />
      <path d="M8 9h8M8 14h8" {...REF} />
      {dot(11, 9)}
      {dot(15, 14)}
    </>
  ),
  "layout.papersize": (
    <>
      <rect x="4" y="4" width="16" height="16" {...S} />
      <path d="M7 10h10M12 7v6" {...REF} />
      <path d="M4 17h16" {...REF} />
    </>
  ),
  /** PUBLISH: a stack of sheets leaving the plotter — PLOT's printer, three pages. */
  "layout.publish": (
    <>
      <path d="M8 8V3h11v12h-3" {...REF} />
      <path d="M5 11V6h11v12h-3" {...REF} />
      <rect x="3" y="11" width="11" height="10" {...S} />
      <path d="M6 15h5M6 18h5" {...S} />
    </>
  ),
  "layout.publishRedline": (
    <>
      <rect x="3" y="5" width="13" height="15" {...S} />
      <path d="M6 9h7M6 13h5M16 14h5M18.5 11.5L21 14l-2.5 2.5" {...S} />
    </>
  ),
  "underlay.pullRedline": (
    <>
      <rect x="3" y="5" width="13" height="15" {...S} />
      <path d="M6 9h7M6 13h5M21 14h-5M18.5 11.5L16 14l2.5 2.5" {...S} />
    </>
  ),
  "underlay.importMarkups": (
    <>
      <rect x="3" y="4" width="18" height="16" {...REF} />
      <path d="M7 13a3 3 0 0 1 2-5 3.5 3.5 0 0 1 6 1 2.5 2.5 0 0 1 1 4.5z" {...S} />
      <path d="M7 17h10" {...S} />
    </>
  ),
  "annotate.seqsync": (
    <>
      <rect x="3" y="5" width="18" height="14" {...REF} />
      <path d="M7 10h10M14 7l3 3-3 3M17 15H7M10 12l-3 3 3 3" {...S} />
    </>
  ),
  "layout.plotPreview": (
    <>
      <rect x="4" y="3" width="12" height="16" {...REF} />
      <circle cx="13" cy="13" r="5" {...S} />
      <path d="M16.8 16.8 20.5 20.5" {...S} strokeWidth={1.5} />
    </>
  ),

  // ── Model ─────────────────────────────────────────────────────────────────
  "draw3d.box": (
    <>
      <path d="M12 12 3 7.5 12 3l9 4.5z" {...S} />
      <path d="M3 7.5v9L12 21l9-4.5v-9" {...S} />
      <path d="M12 12v9" {...S} />
    </>
  ),
  "draw3d.wedge": (
    <>
      <path d="M3 18 3 7l9-4v11z" {...S} />
      <path d="M3 18h9l9-4.5" {...S} />
      <path d="M12 3l9 10.5" {...S} />
    </>
  ),
  "draw3d.cylinder": (
    <>
      <ellipse cx="12" cy="6.5" rx="7" ry="3" {...S} />
      <path d="M5 6.5v11M19 6.5v11" {...S} />
      <path d="M5 17.5a7 3 0 0 0 14 0" {...S} />
    </>
  ),
  "draw3d.cone": (
    <>
      <path d="M12 3 5 18M12 3l7 15" {...S} />
      <ellipse cx="12" cy="18" rx="7" ry="3" {...S} />
    </>
  ),
  "draw3d.pyramid": (
    <>
      <path d="M12 3 3 17l9 4 9-4z" {...S} />
      <path d="M12 3v18" {...REF} />
      <path d="M3 17l9-3 9 3" {...REF} />
    </>
  ),
  "draw3d.sphere": (
    <>
      <circle cx="12" cy="12" r="8.5" {...S} />
      <ellipse cx="12" cy="12" rx="8.5" ry="3.4" {...REF} />
    </>
  ),
  "draw3d.torus": (
    <>
      <ellipse cx="12" cy="12" rx="9" ry="5.5" {...S} />
      <ellipse cx="12" cy="12" rx="3.4" ry="1.8" {...S} />
    </>
  ),
  "draw3d.extrude": (
    <>
      <rect x="4" y="13" width="11" height="7" {...REF} />
      <path d="M4 13 9 8h11l-5 5" {...S} />
      <path d="M20 8v7l-5 5v-7" {...S} />
    </>
  ),
  "draw3d.revolve": (
    <>
      <path d="M20 3v18" {...REF} strokeDasharray="3 2" />
      <path d="M8 8h6v8H8z" {...S} />
      <path d="M8 5a9 4 0 0 1 10 1" {...S} strokeWidth={1.3} />
    </>
  ),
  "draw3d.sweep": (
    <>
      <path d="M3 19c6 0 4-13 12-13" {...REF} />
      <rect x="2" y="16" width="6" height="6" {...S} />
    </>
  ),
  "draw3d.loft": (
    <>
      <ellipse cx="12" cy="19" rx="8" ry="2.6" {...S} />
      <ellipse cx="12" cy="5" rx="4" ry="1.6" {...S} />
      <path d="M4 19 8 5M20 19 16 5" {...S} strokeWidth={1.2} />
    </>
  ),
  "draw3d.presspull": (
    <>
      <rect x="4" y="12" width="12" height="8" {...REF} />
      <path d="M4 12 8 8h12l-4 4" {...S} />
      <path d="M18 3v6M15.5 5.5 18 3l2.5 2.5" {...S} strokeWidth={1.3} />
    </>
  ),
  "draw3d.surfextrude": (
    <>
      <path d="M4 18c4-4 8-4 12 0" {...REF} />
      <path d="M8 10c4-4 8-4 12 0" {...S} />
      <path d="M4 18 8 10M16 18 20 10" {...S} strokeWidth={1.3} />
    </>
  ),
  "draw3d.surfrevolve": (
    <>
      <path d="M12 4v16" {...REF} strokeDasharray="2 2" />
      <path d="M6 17c4 2 8 2 12 0" {...S} />
      <path d="M7 8c3-2 7-2 10 0" {...S} />
      <path d="M6 17c-1-4 0-7 1-9M18 17c1-4 0-7-1-9" {...S} strokeWidth={1.2} />
    </>
  ),
  "draw3d.surfsweep": (
    <>
      <path d="M3 18c6 0 5-12 13-12" {...REF} />
      <path d="M3 14c3 0 6 4 6 7" {...S} />
      <path d="M16 6c2 0 4 2 4 5" {...S} strokeWidth={1.3} />
    </>
  ),
  "draw3d.surfloft": (
    <>
      <path d="M4 18c4-3 12-3 16 0" {...S} />
      <path d="M6 12c4-2 8-2 12 0" {...REF} />
      <path d="M8 6c3-2 5-2 8 0" {...S} />
      <path d="M4 18 8 6M20 18 16 6" {...S} strokeWidth={1.2} />
    </>
  ),
  "draw3d.surfloftguide": (
    <>
      <path d="M4 18c4-3 12-3 16 0" {...S} />
      <path d="M7 6c4-2 6-2 10 0" {...S} />
      <path d="M12 17c-2-4-2-8 0-11" {...S} strokeWidth={1.4} />
      <path d="M4 18 7 6M20 18 17 6" {...REF} />
    </>
  ),
  "draw3d.surfpatch": (
    <>
      <path d="M4 8c4-3 12-3 16 0M4 16c4 3 12 3 16 0" {...S} />
      <path d="M4 8c-1 3-1 5 0 8M20 8c1 3 1 5 0 8" {...S} strokeWidth={1.3} />
      <path d="M12 6v12" {...REF} />
    </>
  ),
  "draw3d.surfoffset": (
    <>
      <path d="M4 15c4-3 12-3 16 0" {...REF} />
      <path d="M4 9c4-3 12-3 16 0" {...S} />
      <path d="M12 12V7.5M10 9.5 12 7l2 2.5" {...S} strokeWidth={1.3} />
    </>
  ),
  "draw3d.thicken": (
    <>
      <path d="M4 14c4-3 12-3 16 0" {...REF} />
      <path d="M4 10c4-3 12-3 16 0" {...S} />
      <path d="M4 10v4M20 10v4" {...S} />
    </>
  ),
  "draw3d.surfsculpt": (
    <>
      <path d="M4 10 12 6l8 4v6l-8 4-8-4z" {...S} />
      <path d="M4 10 12 14l8-4M12 14v6" {...REF} />
    </>
  ),
  "draw3d.surfintersect": (
    <>
      <path d="M4 8c4-3 12-3 16 0v6c-4 3-12 3-16 0z" {...REF} />
      <path d="M7 16c3-4 7-6 10-8" {...S} />
    </>
  ),
  "draw3d.surftrim": (
    <>
      <path d="M4 8h10l6 8H4z" {...S} />
      <path d="M12 4v16" {...REF} />
    </>
  ),
  "draw3d.surfsplit": (
    <>
      <path d="M4 8h6v8H4zM14 8h6v8h-6z" {...S} />
      <path d="M12 4v16" {...REF} />
    </>
  ),
  "draw3d.surfnetwork": (
    <>
      <path d="M4 7c5-2 11-2 16 0M4 12c5-2 11-2 16 0M4 17c5-2 11-2 16 0" {...S} />
      <path d="M7 5v14M12 4v14M17 5v14" {...REF} />
    </>
  ),
  "draw3d.surfcvedit": (
    <>
      <path d="M4 16c4-6 10-8 16-4" {...S} />
      <path d="M4 16 10 6l10 6" {...REF} />
      <circle cx="10" cy="6" r="2.2" {...S} />
    </>
  ),
  "draw3d.surfrebuild": (
    <>
      <path d="M4 7h16M4 12h16M4 17h16M8 5v14M16 5v14" {...S} />
    </>
  ),
  "draw3d.surfextractiso": (
    <>
      <path d="M4 7c5-2 11-2 16 0v10c-5-2-11-2-16 0z" {...REF} />
      <path d="M12 5.5v13" {...S} />
    </>
  ),
  "draw3d.surfuntrim": (
    <>
      <path d="M4 6h16v12H4z" {...S} />
      <path d="M11 6c2 4 2 8 0 12" {...REF} strokeDasharray="2.5 2" />
    </>
  ),
  "draw3d.surfblend": (
    <>
      <path d="M3 16c4 0 5-8 9-8s5 8 9 8" {...S} />
      <path d="M3 16h4M17 16h4" {...REF} />
    </>
  ),
  "draw3d.subdbox": (
    <>
      <path d="M4 9c0-3 3-5 8-5s8 2 8 5v6c0 3-3 5-8 5s-8-2-8-5z" {...S} />
      <rect x="6" y="6" width="12" height="12" {...REF} strokeDasharray="2 2" />
    </>
  ),
  "draw3d.subdedit": (
    <>
      <path d="M5 16c2-6 5-9 14-8" {...S} />
      <path d="M4 17 9 6h11" {...REF} />
      <circle cx="9" cy="6" r="2.2" {...S} />
    </>
  ),
  "draw3d.subdtonurbs": (
    <>
      <path d="M4 15c0-4 3-7 8-7s8 3 8 7" {...S} />
      <path d="M4 17h16" {...REF} />
      <path d="M12 3v4M10 5l2-2 2 2" {...S} strokeWidth={1.3} />
    </>
  ),
  /* ⚠ A CORNER with one rounded arc, not a rounded rectangle: the operation is
     what happened to the edge, and a body drawn with every corner already round
     shows the result while hiding the change. The faint square corner behind it
     is what the arc replaced. */
  "draw3d.fillet": (
    <>
      <path d="M4 20V10a6 6 0 0 1 6-6h10" {...S} />
      <path d="M4 4h6" {...S} opacity="0.35" />
      <path d="M4 4v6" {...S} opacity="0.35" />
    </>
  ),
  /* ⚠ FILLET-solid's corner with the arc replaced by a straight BEVEL, and a
     second line behind it for the solid's depth — the 2D CHAMFER glyph is a
     flat corner, and this one has to say "the edge of a body". */
  "draw3d.chamfer": (
    <>
      <path d="M4 20V10l6-6h10" {...S} />
      <path d="M8 20v-8l6-6h6" {...REF} />
      <path d="M4 4h6" {...S} opacity="0.35" />
      <path d="M4 4v6" {...S} opacity="0.35" />
    </>
  ),
  "draw3d.shell": (
    <>
      <path d="M4 8l8-4 8 4v8l-8 4-8-4z" {...S} />
      <path d="M7.5 9.5 12 7.2l4.5 2.3v4.8L12 16.5l-4.5-2.2z" {...REF} />
    </>
  ),
  "draw3d.draftface": (
    <>
      <path d="M5 19h14l-2-11H7z" {...S} />
      <path d="M12 4v3M10 6l2-2 2 2" {...S} strokeWidth={1.3} />
    </>
  ),
  "draw3d.union": (
    <>
      <path d="M4 9a5 5 0 0 1 5-5h6v6h6v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" {...S} />
    </>
  ),
  "draw3d.subtract": (
    <>
      <path d="M4 8a4 4 0 0 1 4-4h8v6" {...S} />
      <path d="M4 8v8a4 4 0 0 0 4 4h6" {...S} />
      <path d="M14 20v-6h6" {...S} />
      <path d="M16 10h6v6" {...REF} strokeDasharray="2.5 2" />
    </>
  ),
  "draw3d.intersect": (
    <>
      <rect x="3" y="3" width="12" height="12" {...REF} />
      <rect x="9" y="9" width="12" height="12" {...REF} />
      <rect x="9" y="9" width="6" height="6" {...S} />
    </>
  ),
  "draw3d.rotate3d": (
    <>
      <ellipse cx="12" cy="12" rx="9" ry="4" {...S} transform="rotate(-30 12 12)" />
      <path d="M12 3v18" {...REF} strokeDasharray="3 2" />
      {dot(12, 12)}
    </>
  ),
  "draw3d.threedrotate": (
    <>
      <ellipse cx="12" cy="12" rx="9" ry="3.6" {...S} />
      <ellipse cx="12" cy="12" rx="9" ry="3.6" {...REF} transform="rotate(60 12 12)" />
      <ellipse cx="12" cy="12" rx="9" ry="3.6" {...REF} transform="rotate(-60 12 12)" />
      {dot(12, 12)}
    </>
  ),
  "draw3d.slice": (
    <>
      <path d="M12 11 4 7l8-4 8 4z" {...S} />
      <path d="M4 7v6l8 4 8-4V7" {...REF} />
      <path d="M2 16 22 8" {...S} strokeDasharray="3 2" />
    </>
  ),
  "draw3d.section": (
    <>
      <path d="M12 11 4 7l8-4 8 4z" {...REF} />
      <path d="M4 7v6l8 4 8-4V7" {...REF} />
      <path d="M3 15h18" {...S} strokeWidth={2} />
    </>
  ),
  "draw3d.source": (
    <>
      <rect x="4" y="10" width="11" height="9" {...S} />
      <rect x="9" y="5" width="11" height="9" {...REF} strokeDasharray="2.5 2" />
    </>
  ),
  "draw3d.sourceclose": (
    <>
      <rect x="4" y="10" width="11" height="9" {...S} />
      <path d="M15 5l5 5M20 5l-5 5" {...S} strokeWidth={1.3} />
    </>
  ),
  "draw3d.featuretree": (
    <>
      <path d="M6 5v14M6 9h5M6 15h5" {...S} />
      <rect x="11" y="6.5" width="7" height="5" {...S} />
      <rect x="11" y="12.5" width="7" height="5" {...REF} />
    </>
  ),
  "draw3d.flatshot": (
    <>
      <path d="M12 9 5 5.5 12 2l7 3.5z" {...REF} />
      <path d="M5 5.5v5L12 14l7-3.5v-5" {...REF} />
      <path d="M12 15v5" {...S} strokeWidth={1.2} />
      <rect x="5" y="19" width="14" height="3" {...S} />
    </>
  ),
  "draw3d.viewbase": (
    <>
      <rect x="4" y="5" width="16" height="14" {...REF} />
      <rect x="7" y="8" width="10" height="8" {...S} />
      <circle cx="12" cy="12" r="2.2" {...S} />
    </>
  ),
  "draw3d.sectionview": (
    <>
      <rect x="5" y="6" width="14" height="12" {...REF} />
      <path d="M4 12h16" {...S} strokeDasharray="3 2" />
      <path d="M8 10h8v4H8z" {...S} />
    </>
  ),
  "draw3d.detailview": (
    <>
      <circle cx="10.5" cy="10.5" r="6" {...S} />
      <path d="m15 15 4.5 4.5" {...S} />
      <rect x="8.5" y="8.5" width="4" height="4" {...REF} />
    </>
  ),
  "draw3d.viewupdate": (
    <>
      <rect x="3" y="5" width="12" height="14" {...REF} />
      <path d="M18.5 11a4.5 4.5 0 1 0 1 4.5M19 7.5V11h-3.5" {...S} />
    </>
  ),
  "draw3d.interfere": (
    <>
      <circle cx="9" cy="12" r="6" {...REF} />
      <circle cx="15" cy="12" r="6" {...REF} />
      <path d="M12 6.7a6 6 0 0 0 0 10.6 6 6 0 0 0 0-10.6z" {...S} />
    </>
  ),
  "draw3d.solidedit": (
    <>
      <path d="M4 8 12 4l8 4v8l-8 4-8-4z" {...REF} />
      <path d="M4 8 12 12l8-4M12 12v8" {...REF} />
      <path d="M4 8 12 4l8 4-8 4z" {...S} />
      {dot(12, 4)}
      {dot(12, 12)}
    </>
  ),

  /**
   * §7.4a's block editor. Both are the BLOCK glyph's family — a definition drawn
   * as a shape with its base point — and the difference is the pencil that opens
   * it against the tick that puts it back. Read as a pair, because they are one
   * round trip.
   */
  "block.edit": (
    <>
      <rect x="3" y="6" width="12" height="12" {...REF} />
      {dot(3, 6)}
      <path d="M20.5 8.5 15 14l-2.5.5.5-2.5 5.5-5.5z" {...S} />
    </>
  ),
  "block.close": (
    <>
      <rect x="3" y="6" width="12" height="12" {...REF} />
      {dot(3, 6)}
      <polyline points="13 13 16 16 21 9" {...S} />
    </>
  ),

  // ── Edit, view, file and version ──────────────────────────────────────────
  //
  // ⚠⚠ These exist because §11.8's TOOL PALETTE takes ANY command, so a drafter
  // building their own palette got mostly empty boxes — the ribbon and the
  // toolbars were fully covered and nothing else was. Reported in use.
  //
  // Same rules as the draw set above: 24×24, `currentColor`, geometric rather
  // than pictorial, and `dot()` marks a point the command asks for.
  "edit.undo": (
    <>
      <path d="M8 8H14a5 5 0 0 1 0 10H9" {...S} />
      <polyline points="11 5 8 8 11 11" {...S} />
    </>
  ),
  "edit.redo": (
    <>
      <path d="M16 8H10a5 5 0 0 0 0 10h5" {...S} />
      <polyline points="13 5 16 8 13 11" {...S} />
    </>
  ),

  // View. The pane is a rectangle in every one of these, so the group reads as
  // a group and the difference between them is what happens INSIDE it.
  /**
   * ⚠ A PLAIN magnifier, and the first version was wrong: it carried a minus
   * bar, which reads as ZOOM OUT. `ZOOM` is the general command — it asks for
   * Extents, Window, Previous or a factor — so a glyph that names one of its
   * options is a glyph that lies about four of them. Caught by rendering the
   * sheet and looking, not by anything failing.
   */
  "view.zoom": (
    <>
      <circle cx="11" cy="11" r="6" {...S} />
      <line x1="15.5" y1="15.5" x2="20" y2="20" {...S} />
    </>
  ),
  "view.zoomExtents": (
    <>
      <rect x="3" y="5" width="18" height="14" {...REF} />
      <polyline points="7 9 7 15 17 15 17 9" {...S} />
      <line x1="7" y1="9" x2="17" y2="9" {...S} />
      <polyline points="4 8 4 6 6 6" {...S} />
      <polyline points="20 16 20 18 18 18" {...S} />
    </>
  ),
  "view.pan": (
    <>
      <line x1="12" y1="4" x2="12" y2="20" {...S} />
      <line x1="4" y1="12" x2="20" y2="12" {...S} />
      <polyline points="10 6 12 4 14 6" {...S} />
      <polyline points="10 18 12 20 14 18" {...S} />
      <polyline points="6 10 4 12 6 14" {...S} />
      <polyline points="18 10 20 12 18 14" {...S} />
    </>
  ),
  /**
   * §16.5's orbit: a sphere with the ring that turning it sweeps.
   *
   * ⚠⚠ **The first version READ AS AN EYE** — a circle, a horizontal ellipse
   * through its middle, and a dot at the centre is exactly the visibility icon
   * every application uses, and `view.hide` sits two cells away in the same
   * ribbon panel drawing precisely that. The ring is TILTED now and the pupil is
   * gone, so it reads as something being turned rather than something being
   * looked at. Found by rendering the set and looking at it together; in
   * isolation it looked fine.
   */
  "view.orbit": (
    <>
      <circle cx="12" cy="12" r="7" {...S} />
      <ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(-28 12 12)" {...S} />
    </>
  ),
  // The UCS icon Draft already draws, at glyph size: an origin and two axes.
  /**
   * §17's five gestures. The BASE is the same two-nodes-feeding-a-third figure —
   * the smallest picture that is a graph rather than a list — and each glyph
   * marks it with what its gesture does, so the family reads as one subject.
   */
  "graph.nodeAdd": (
    <>
      <rect x="3" y="4" width="6" height="5" {...S} />
      <rect x="3" y="15" width="6" height="5" {...S} />
      <path d="M9 6.5 H12 V12 H14" {...S} />
      <path d="M9 17.5 H12 V12" {...S} />
      <path d="M18 8.5 V15 M14.75 11.75 H21.25" {...S} />
    </>
  ),
  "graph.nodeConnect": (
    <>
      <rect x="3" y="4" width="6" height="5" {...S} />
      <rect x="3" y="15" width="6" height="5" {...S} />
      <rect x="15" y="9.5" width="6" height="5" {...S} />
      <path d="M9 6.5 H12 V12 H15" {...S} />
      <path d="M9 17.5 H12 V12" {...S} />
    </>
  ),
  "graph.nodeSet": (
    <>
      <rect x="3" y="4" width="6" height="5" {...S} />
      <rect x="3" y="15" width="6" height="5" {...S} />
      <rect x="15" y="9.5" width="6" height="5" {...S} />
      <path d="M9 6.5 H12 V12 H15" {...S} />
      <path d="M9 17.5 H12 V12" {...S} />
      {/* The slider that a parameter is. */}
      <path d="M15.5 19 H20.5" {...S} />
      {dot(18.75, 19)}
    </>
  ),
  "graph.nodeDelete": (
    <>
      <rect x="3" y="4" width="6" height="5" {...S} />
      <rect x="3" y="15" width="6" height="5" {...S} />
      <path d="M9 6.5 H12 V12 H14" {...S} />
      <path d="M9 17.5 H12 V12" {...S} />
      <path d="M16 9.5 L21 14.5 M21 9.5 L16 14.5" {...S} />
    </>
  ),
  "graph.nodeWindow": (
    <>
      <rect x="3" y="5" width="18" height="14" {...S} />
      <path d="M3 9 H21" {...S} />
      <rect x="6" y="12" width="4" height="3" {...S} />
      <rect x="14" y="12" width="4" height="3" {...S} />
      <path d="M10 13.5 H14" {...S} />
    </>
  ),
  "graph.nodeText": (
    <>
      <rect x="3" y="4" width="5" height="4" {...S} />
      <rect x="3" y="16" width="5" height="4" {...S} />
      <path d="M8 6 H10 V12 H12" {...S} />
      <path d="M8 18 H10 V12" {...S} />
      <path d="M14 8 H21 M14 12 H21 M14 16 H18" {...S} />
    </>
  ),
  "graph.componentText": (
    <>
      <rect x="3" y="3" width="18" height="18" rx="1.5" {...REF} />
      <rect x="6" y="7" width="4" height="4" {...S} />
      <rect x="14" y="13" width="4" height="4" {...S} />
      <path d="M10 9h2v6h2" {...S} />
    </>
  ),
  "graph.bakeBim": (
    <>
      <path d="M4 20V8l8-4 8 4v12" {...S} />
      <path d="M9 20v-6h6v6" {...REF} />
    </>
  ),
  "graph.parameterize": (
    <>
      <path d="M12 3l6 9-6 9-6-9z" {...S} />
      <circle cx="12" cy="12" r="2.2" {...REF} />
    </>
  ),
  "graph.nodeMove": (
    <>
      <rect x="3" y="8" width="8" height="6" {...S} />
      <path d="M13 11 H21 M18 8 L21 11 L18 14" {...S} />
    </>
  ),
  "graph.nodePromote": (
    <>
      <rect x="3" y="4" width="5" height="4" {...S} />
      <rect x="3" y="16" width="5" height="4" {...S} />
      <path d="M8 6 H11 V12 H13" {...S} />
      <path d="M8 18 H11 V12" {...S} />
      <rect x="14" y="7.5" width="7" height="9" {...S} />
      <path d="M17.5 10 V14 M15.5 12 H19.5" {...S} />
    </>
  ),
  "graph.nodeDisconnect": (
    <>
      <rect x="3" y="4" width="6" height="5" {...S} />
      <rect x="3" y="15" width="6" height="5" {...S} />
      <path d="M9 6.5 H11" {...S} />
      <path d="M15 6.5 H17 V12" {...S} />
      <path d="M9 17.5 H12 V12 H14" {...S} />
      <path d="M18 3.5 L12.5 9" {...S} />
    </>
  ),
  // A node reaching out to an object already on the sheet — the arrow points
  // INTO the node, because `pick` is the one node that reads rather than makes.
  "graph.nodePick": (
    <>
      <rect x="14" y="9" width="7" height="6" {...S} />
      <circle cx="6" cy="6" r="2.6" {...S} />
      <path d="M3.5 18 H9.5 L6.5 13 Z" {...S} />
      <path d="M8.5 8 L13 11" {...S} />
      <path d="M8.5 16.5 L13 13.5" {...S} />
      <path d="M11 10.2 L13.5 11.5 L11 12.8" {...S} />
    </>
  ),
  "graph.nodeList": (
    <>
      <rect x="3" y="4" width="6" height="5" {...S} />
      <rect x="3" y="15" width="6" height="5" {...S} />
      <path d="M9 6.5 H12 V12 H14" {...S} />
      <path d="M9 17.5 H12 V12" {...S} />
      <path d="M15 10 H21 M15 12.5 H21 M15 15 H19" {...S} />
    </>
  ),
  "view.ucs": (
    <>
      <line x1="6" y1="18" x2="6" y2="6" {...S} />
      <line x1="6" y1="18" x2="18" y2="18" {...S} />
      <polyline points="4 8 6 6 8 8" {...S} />
      <polyline points="16 16 18 18 16 20" {...S} />
      {dot(6, 18)}
    </>
  ),
  "view.ucsicon": (
    <>
      <rect x="3" y="3" width="18" height="18" {...REF} />
      <line x1="7" y1="17" x2="7" y2="8" {...S} />
      <line x1="7" y1="17" x2="16" y2="17" {...S} />
      {dot(7, 17)}
    </>
  ),
  // PLAN: looking straight down at the construction plane.
  "view.plan": (
    <>
      <rect x="4" y="4" width="16" height="16" {...S} />
      <line x1="4" y1="10" x2="20" y2="10" {...REF} />
      <line x1="4" y1="15" x2="20" y2="15" {...REF} />
      <line x1="10" y1="4" x2="10" y2="20" {...REF} />
      <line x1="15" y1="4" x2="15" y2="20" {...REF} />
    </>
  ),
  // A cube, because §16.4's presets are named by which face you look at.
  "view.preset": (
    <>
      <path d="M12 3 20 7.5v9L12 21 4 16.5v-9z" {...S} />
      <polyline points="4 7.5 12 12 20 7.5" {...S} />
      <line x1="12" y1="12" x2="12" y2="21" {...S} />
    </>
  ),
  "view.pane3d": (
    <>
      <rect x="3" y="5" width="18" height="14" {...S} />
      <path d="M12 8 17 10.7v4.6L12 18l-5-2.7v-4.6z" {...S} />
    </>
  ),
  "view.workspacemode": (
    <>
      <rect x="3" y="4" width="18" height="16" {...S} />
      <line x1="3" y1="9" x2="21" y2="9" {...S} />
      <line x1="11" y1="9" x2="11" y2="20" {...S} />
    </>
  ),
  // §16.5's floating corner window: the same solid, but small and in the
  // CORNER of the pane rather than filling it — the difference between the two
  // commands is where the 3D goes, so it is the difference the glyphs draw.
  "view.corner3d": (
    <>
      <rect x="3" y="5" width="18" height="14" {...S} />
      <rect x="12" y="11" width="8" height="7" {...S} />
      <path d="M16 12.4 18.6 13.7v2.2L16 17.2l-2.6-1.3v-2.2z" {...S} />
    </>
  ),
  // §16.18's viewports: one pane divided.
  "view.vports": (
    <>
      <rect x="3" y="5" width="18" height="14" {...S} />
      <line x1="12" y1="5" x2="12" y2="19" {...S} />
      <line x1="12" y1="12" x2="21" y2="12" {...S} />
    </>
  ),
  "view.regen": (
    <>
      <path d="M19 12a7 7 0 1 1-2.6-5.4" {...S} />
      <polyline points="19 4 19 8 15 8" {...S} />
    </>
  ),
  "view.hide": (
    <>
      <path d="M3 12s3.6-6 9-6 9 6 9 6-3.6 6-9 6-9-6-9-6z" {...S} />
      <line x1="5" y1="19" x2="19" y2="5" {...S} />
    </>
  ),
  "view.visualStyle": (
    <>
      <path d="M12 3 20 7.5v9L12 21 4 16.5v-9z" {...S} />
      <path d="M12 12 20 7.5v9L12 21z" fill="currentColor" stroke="none" opacity="0.28" />
      <polyline points="4 7.5 12 12 20 7.5" {...S} />
      <line x1="12" y1="12" x2="12" y2="21" {...S} />
    </>
  ),
  "view.lighting": (
    <>
      <circle cx="12" cy="12" r="4.2" {...S} />
      <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" {...S} strokeWidth={1.3} />
    </>
  ),
  "view.render": (
    <>
      <rect x="3" y="6" width="18" height="13" rx="2" {...S} />
      <path d="M8 6l1.5-2.5h5L16 6" {...S} />
      <circle cx="12" cy="12.5" r="3.2" {...S} />
    </>
  ),
  "view.walkthrough": (
    <>
      <circle cx="12" cy="5.5" r="2.2" {...S} />
      <path d="M9 12.5 11.5 9.5l2 2.5 3 .5M11.5 9.5l-1 5.5-2.5 4M13.5 12l1.5 7" {...S} />
    </>
  ),
  "view.rtbench": (
    <>
      <path d="M4 16a8 8 0 1 1 16 0" {...S} />
      <path d="M12 16l4-5" {...S} />
      <circle cx="12" cy="16" r="1.4" {...S} />
    </>
  ),

  // File. A sheet with one corner turned, so the whole group reads as "a file"
  // and the mark on it says which operation.
  "file.new": (
    <>
      <path d="M6 3h8l4 4v14H6z" {...S} />
      <polyline points="14 3 14 7 18 7" {...S} />
      <line x1="12" y1="11" x2="12" y2="17" {...S} />
      <line x1="9" y1="14" x2="15" y2="14" {...S} />
    </>
  ),
  "file.open": (
    <>
      <path d="M3 7h6l2 2h7a1 1 0 0 1 1 1v2H3z" {...S} />
      <path d="M3 12h18l-2 7H5z" {...S} />
    </>
  ),
  // The 3.5in disc, still the one shape everybody reads as "save".
  "file.save": (
    <>
      <path d="M4 4h12l4 4v12H4z" {...S} />
      <rect x="8" y="4" width="7" height="5" {...S} />
      <rect x="7" y="13" width="10" height="7" {...S} />
    </>
  ),
  // The doorway with an arrow leaving it — "out", not "delete".
  "file.quit": (
    <>
      <path d="M14 4H5v16h9" {...S} />
      <polyline points="17 8 21 12 17 16" {...S} />
      <line x1="10" y1="12" x2="21" y2="12" {...S} />
    </>
  ),
  // A sheet leaving, with the cross that closes it.
  "file.close": (
    <>
      <path d="M5 3h9l5 5v13H5z" {...S} />
      <line x1="9" y1="11" x2="15" y2="17" {...S} />
      <line x1="15" y1="11" x2="9" y2="17" {...S} />
    </>
  ),
  // Two documents, the front one crossed — "the OTHERS go".
  "file.closeOthers": (
    <>
      <path d="M4 3h8l4 4v10H4z" {...S} />
      <line x1="7" y1="8" x2="13" y2="14" {...S} />
      <line x1="13" y1="8" x2="7" y2="14" {...S} />
      <polyline points="8 20 20 20 20 8" {...S} />
    </>
  ),
  // A stack, crossed once — every one of them.
  "file.closeAll": (
    <>
      <path d="M3 6h7l3 3v9H3z" {...S} />
      <polyline points="7 3 14 3 17 6 17 15" {...S} />
      <polyline points="11 21 21 21 21 11" {...S} />
      <line x1="5" y1="10" x2="11" y2="16" {...S} />
      <line x1="11" y1="10" x2="5" y2="16" {...S} />
    </>
  ),
  // A document and a copy of it — the PATH is what is duplicated, not the file.
  "file.copyPath": (
    <>
      <path d="M4 3h8l4 4v10H4z" {...S} />
      <polyline points="8 20 20 20 20 8" {...S} />
      <line x1="7" y1="9" x2="13" y2="9" {...REF} />
      <line x1="7" y1="12" x2="11" y2="12" {...REF} />
    </>
  ),
  // A folder with the file shown inside it — what all three platforms do,
  // however differently they do it.
  "file.reveal": (
    <>
      <path d="M3 6h6l2 3h10v10H3z" {...S} />
      <rect x="9" y="12" width="6" height="5" {...S} />
    </>
  ),
  "file.saveAs": (
    <>
      <path d="M4 4h12l4 4v8H4z" {...S} />
      <rect x="8" y="4" width="7" height="5" {...S} />
      <polyline points="12 21 15 18 12 15" {...S} />
      <line x1="7" y1="18" x2="15" y2="18" {...S} />
    </>
  ),
  "file.saveTemplate": (
    <>
      <path d="M4 4h12l4 4v12H4z" {...S} />
      <rect x="8" y="4" width="7" height="5" {...S} />
      <line x1="8" y1="15" x2="16" y2="15" {...REF} />
      <line x1="8" y1="18" x2="13" y2="18" {...REF} />
    </>
  ),
  "file.template": (
    <>
      <path d="M6 3h8l4 4v14H6z" {...S} />
      <polyline points="14 3 14 7 18 7" {...S} />
      <line x1="9" y1="12" x2="15" y2="12" {...REF} />
      <line x1="9" y1="15" x2="15" y2="15" {...REF} />
      <line x1="9" y1="18" x2="12" y2="18" {...REF} />
    </>
  ),
  // `.amsys` (*System Definition Spec* §2). The sheet again, carrying a
  // DIMENSION — a system is geometry driven by a labelled number — with NEW's
  // plus beside it for "a new one".
  "file.newSystem": (
    <>
      <path d="M6 3h8l4 4v14H6z" {...S} />
      <polyline points="14 3 14 7 18 7" {...S} />
      <line x1="8.5" y1="17" x2="15.5" y2="17" {...S} />
      <line x1="8.5" y1="15" x2="8.5" y2="19" {...S} />
      <line x1="15.5" y1="15" x2="15.5" y2="19" {...S} />
      <line x1="12" y1="8.5" x2="12" y2="12.5" {...REF} />
      <line x1="10" y1="10.5" x2="14" y2="10.5" {...REF} />
    </>
  ),
  "file.newBim": (
    <>
      <path d="M6 3h8l4 4v14H6z" {...S} />
      <polyline points="14 3 14 7 18 7" {...S} />
      <rect x="8.5" y="10.5" width="7" height="7" {...S} />
      <line x1="12" y1="10.5" x2="12" y2="17.5" {...REF} />
      <line x1="8.5" y1="14" x2="15.5" y2="14" {...REF} />
    </>
  ),
  // The same dimensioned sheet, with the lines of a listing — what it IS.
  "file.systemProps": (
    <>
      <path d="M6 3h8l4 4v14H6z" {...S} />
      <polyline points="14 3 14 7 18 7" {...S} />
      <line x1="8.5" y1="17" x2="15.5" y2="17" {...S} />
      <line x1="8.5" y1="15" x2="8.5" y2="19" {...S} />
      <line x1="15.5" y1="15" x2="15.5" y2="19" {...S} />
      <line x1="9" y1="9" x2="13" y2="9" {...REF} />
      <line x1="9" y1="12" x2="15" y2="12" {...REF} />
    </>
  ),
  // *System Definition Spec* §8's PARAM: one slider of the Parameters panel,
  // with NEW's plus — a parameter added.
  "system.param": (
    <>
      <path d="M3 12h13" {...S} />
      <circle cx="9" cy="12" r="2.2" {...S} />
      <line x1="19" y1="9" x2="19" y2="15" {...REF} />
      <line x1="16" y1="12" x2="22" y2="12" {...REF} />
    </>
  ),
  "system.refplane": (
    <>
      <polygon points="4 14 12 6 20 10 12 18" {...S} />
      <line x1="8" y1="10" x2="16" y2="14" {...REF} />
      <line x1="12" y1="6" x2="12" y2="18" {...REF} />
    </>
  ),
  // *System Definition Spec* §3.3 / §6. FLEX: a dimension whose witness lines
  // are pulled apart by arrows — a size being changed.
  "system.flex": (
    <>
      <rect x="6" y="9" width="12" height="9" {...S} />
      <line x1="6" y1="5" x2="18" y2="5" {...REF} />
      <polyline points="3 3 1 5 3 7" {...S} />
      <polyline points="21 3 23 5 21 7" {...S} />
      <line x1="1" y1="5" x2="6" y2="5" {...S} />
      <line x1="18" y1="5" x2="23" y2="5" {...S} />
    </>
  ),
  // NAMEDCONFIG: the sliders of the Parameters panel, with a tag — a state kept
  // under a name.
  "system.namedConfig": (
    <>
      <path d="M3 7h12M3 13h12M3 19h8" {...S} />
      <circle cx="7" cy="7" r="1.6" {...S} />
      <circle cx="11" cy="13" r="1.6" {...S} />
      <path d="M15 15h5l2 2.5-2 2.5h-5z" {...REF} />
    </>
  ),
  // FLEXTEST: the same sliders, with a check — every setting tried.
  "system.flexTest": (
    <>
      <path d="M3 7h12M3 13h12M3 19h7" {...S} />
      <circle cx="7" cy="7" r="1.6" {...S} />
      <circle cx="11" cy="13" r="1.6" {...S} />
      <polyline points="14 18 17 21 22 14" {...REF} />
    </>
  ),
  "file.openVersion": (
    <>
      <path d="M6 3h8l4 4v14H6z" {...S} />
      <polyline points="14 3 14 7 18 7" {...S} />
      <circle cx="12" cy="15" r="3.2" {...S} />
      <polyline points="12 13.4 12 15 13.3 15.8" {...S} />
    </>
  ),
  // Import and export: the same sheet, and the ARROW says which way.
  "file.import": (
    <>
      <path d="M14 3h4l3 3v15h-9" {...REF} />
      <line x1="3" y1="12" x2="12" y2="12" {...S} />
      <polyline points="9 9 12 12 9 15" {...S} />
    </>
  ),
  /**
   * ⚠ IMPORT's arrow, landing on a sheet that is CLOSED and already has a line
   * on it: the file goes into the drawing you have, not a fresh one.
   */
  "file.importInto": (
    <>
      <path d="M9 3h7l4 4v14H9z" {...REF} />
      <line x1="12" y1="17" x2="17" y2="17" {...S} />
      <line x1="2" y1="11" x2="15" y2="11" {...S} />
      <polyline points="12 8 15 11 12 14" {...S} />
    </>
  ),
  "file.export": (
    <>
      <path d="M10 3h4l3 3v15H6V3" {...REF} />
      <line x1="12" y1="12" x2="21" y2="12" {...S} />
      <polyline points="18 9 21 12 18 15" {...S} />
    </>
  ),
  "file.identify": (
    <>
      <path d="M6 3h8l4 4v14H6z" {...S} />
      <polyline points="14 3 14 7 18 7" {...S} />
      <path d="M10.4 13.2a1.7 1.7 0 1 1 2.3 1.6c-.5.2-.7.6-.7 1.1" {...S} />
      {dot(12, 18)}
    </>
  ),

  /**
   * The format converters, all one shape with the format LETTERED on it.
   *
   * ⚠⚠ **Lettering rather than drawing, and it is a deliberate exception to this
   * file's own "geometric rather than pictorial" rule.** DXF in and DXF out are
   * not different SHAPES — nothing about a DXF looks like anything — so a glyph
   * that tried would be six variations of a sheet that a drafter has to hover to
   * tell apart. The three letters are what they actually read.
   */
  "file.dxfin": (
    <>
      <path d="M13 3h4l3 3v15H8" {...REF} />
      <line x1="3" y1="8" x2="10" y2="8" {...S} />
      <polyline points="7.5 5.5 10 8 7.5 10.5" {...S} />
      <text x="12" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">DXF</text>
    </>
  ),
  /**
   * ⚠ A closed carton, not a document. Every other `file.*` glyph is a sheet
   * with an arrow, because they all move ONE file — **and PACKAGE is the one
   * that moves a drawing together with the files it depends on.** A sheet with
   * a third arrow would have said "another export".
   */
  "file.package": (
    <>
      <path d="M4 7.5l8-4.5 8 4.5v9l-8 4.5-8-4.5z" {...REF} />
      <polyline points="4 7.5 12 12 20 7.5" {...S} />
      <line x1="12" y1="12" x2="12" y2="21" {...S} />
    </>
  ),
  "file.dxfout": (
    <>
      <path d="M7 3h7l3 3v15H7" {...REF} />
      <line x1="14" y1="8" x2="21" y2="8" {...S} />
      <polyline points="18.5 5.5 21 8 18.5 10.5" {...S} />
      <text x="4" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">DXF</text>
    </>
  ),
  "file.dwgin": (
    <>
      <path d="M13 3h4l3 3v15H8" {...REF} />
      <line x1="3" y1="8" x2="10" y2="8" {...S} />
      <polyline points="7.5 5.5 10 8 7.5 10.5" {...S} />
      <text x="11" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">DWG</text>
    </>
  ),
  // ⚠ Four letters where the neighbours have three, so a smaller face and a
  // wider start — "STEP" at fontSize 7 from x=12 would run past the viewBox.
  "file.stepin": (
    <>
      <path d="M13 3h4l3 3v15H8" {...REF} />
      <line x1="3" y1="8" x2="10" y2="8" {...S} />
      <polyline points="7.5 5.5 10 8 7.5 10.5" {...S} />
      <text x="9" y="19" fontSize="6" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">STEP</text>
    </>
  ),
  "file.svgin": (
    <>
      <path d="M13 3h4l3 3v15H8" {...REF} />
      <line x1="3" y1="8" x2="10" y2="8" {...S} />
      <polyline points="7.5 5.5 10 8 7.5 10.5" {...S} />
      <text x="11" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">SVG</text>
    </>
  ),
  "file.pdfimport": (
    <>
      <path d="M13 3h4l3 3v15H8" {...REF} />
      <line x1="3" y1="8" x2="10" y2="8" {...S} />
      <polyline points="7.5 5.5 10 8 7.5 10.5" {...S} />
      <text x="11" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">PDF</text>
    </>
  ),
  "file.stlout": (
    <>
      <path d="M7 3h7l3 3v15H7" {...REF} />
      <line x1="14" y1="8" x2="21" y2="8" {...S} />
      <polyline points="18.5 5.5 21 8 18.5 10.5" {...S} />
      <text x="4" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">STL</text>
    </>
  ),
  "file.objout": (
    <>
      <path d="M7 3h7l3 3v15H7" {...REF} />
      <line x1="14" y1="8" x2="21" y2="8" {...S} />
      <polyline points="18.5 5.5 21 8 18.5 10.5" {...S} />
      <text x="4" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">OBJ</text>
    </>
  ),
  "file.plyout": (
    <>
      <path d="M7 3h7l3 3v15H7" {...REF} />
      <line x1="14" y1="8" x2="21" y2="8" {...S} />
      <polyline points="18.5 5.5 21 8 18.5 10.5" {...S} />
      <text x="4" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">PLY</text>
    </>
  ),
  "file.usdout": (
    <>
      <path d="M7 3h7l3 3v15H7" {...REF} />
      <line x1="14" y1="8" x2="21" y2="8" {...S} />
      <polyline points="18.5 5.5 21 8 18.5 10.5" {...S} />
      <text x="4" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">USD</text>
    </>
  ),
  "file.glbout": (
    <>
      <path d="M7 3h7l3 3v15H7" {...REF} />
      <line x1="14" y1="8" x2="21" y2="8" {...S} />
      <polyline points="18.5 5.5 21 8 18.5 10.5" {...S} />
      <text x="4" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">GLB</text>
    </>
  ),
  "file.satout": (
    <>
      <path d="M7 3h7l3 3v15H7" {...REF} />
      <line x1="14" y1="8" x2="21" y2="8" {...S} />
      <polyline points="18.5 5.5 21 8 18.5 10.5" {...S} />
      <text x="4" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">SAT</text>
    </>
  ),
  "file.igesout": (
    <>
      <path d="M7 3h7l3 3v15H7" {...REF} />
      <line x1="14" y1="8" x2="21" y2="8" {...S} />
      <polyline points="18.5 5.5 21 8 18.5 10.5" {...S} />
      <text x="3.5" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">IGS</text>
    </>
  ),
  "file.threemfout": (
    <>
      <path d="M7 3h7l3 3v15H7" {...REF} />
      <line x1="14" y1="8" x2="21" y2="8" {...S} />
      <polyline points="18.5 5.5 21 8 18.5 10.5" {...S} />
      <text x="3.5" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">3MF</text>
    </>
  ),
  /* ⚠ The THIRD on this motif — sheet, out-arrow, format name — so the export
     glyphs read as one family rather than three drawings of a file. The label is
     the only part that differs, which is the only part that differs in meaning. */
  /**
   * ⚠ The same sheet-and-outward-arrow motif as `file.threedmout` and the mesh
   * exporters, because it is the same ACTION — the label is what distinguishes
   * them, and giving DWG its own drawing would make a row of exports read as
   * four unrelated things.
   */
  "file.dwgout": (
    <>
      <path d="M7 3h7l3 3v15H7" {...REF} />
      <line x1="14" y1="8" x2="21" y2="8" {...S} />
      <polyline points="18.5 5.5 21 8 18.5 10.5" {...S} />
      <text x="3" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">DWG</text>
    </>
  ),

  "file.threedmout": (
    <>
      <path d="M7 3h7l3 3v15H7" {...REF} />
      <line x1="14" y1="8" x2="21" y2="8" {...S} />
      <polyline points="18.5 5.5 21 8 18.5 10.5" {...S} />
      <text x="3" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">3DM</text>
    </>
  ),

  /**
   * ⚠ The FOURTH on this motif — sheet, out-arrow, format name. The label is
   * the only part that differs, which is the only part that differs in meaning;
   * giving STEP its own drawing would make a row of exports read as five
   * unrelated things.
   */
  "file.stepout": (
    <>
      <path d="M7 3h7l3 3v15H7" {...REF} />
      <line x1="14" y1="8" x2="21" y2="8" {...S} />
      <polyline points="18.5 5.5 21 8 18.5 10.5" {...S} />
      <text x="2" y="19" fontSize="7" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace">STEP</text>
    </>
  ),

  /**
   * §18's version log. The whole set is built on ONE motif — a node on a line —
   * because that is what a version history is, and it makes the ten of them read
   * as one family rather than ten unrelated pictures.
   */
  "version.mark": (
    <>
      <line x1="12" y1="3" x2="12" y2="21" {...REF} />
      <circle cx="12" cy="12" r="3.4" {...S} />
      {dot(12, 12)}
    </>
  ),
  "version.compact": (
    <>
      <line x1="12" y1="3" x2="12" y2="21" {...REF} />
      <circle cx="12" cy="12" r="2.6" {...S} />
      <path d="M5 7l3 3-3 3M19 7l-3 3 3 3" {...S} strokeWidth={1.5} />
    </>
  ),
  "version.list": (
    <>
      <line x1="7" y1="4" x2="7" y2="20" {...REF} />
      <circle cx="7" cy="7" r="2.2" {...S} />
      <circle cx="7" cy="12" r="2.2" {...S} />
      <circle cx="7" cy="17" r="2.2" {...S} />
      <line x1="12" y1="7" x2="20" y2="7" {...S} />
      <line x1="12" y1="12" x2="20" y2="12" {...S} />
      <line x1="12" y1="17" x2="20" y2="17" {...S} />
    </>
  ),
  "version.diff": (
    <>
      <circle cx="7" cy="7" r="2.2" {...S} />
      <circle cx="17" cy="17" r="2.2" {...S} />
      <line x1="7" y1="9.2" x2="7" y2="17" {...REF} />
      <line x1="17" y1="4" x2="17" y2="14.8" {...REF} />
      <line x1="4" y1="12" x2="10" y2="12" {...S} />
      <line x1="14" y1="12" x2="20" y2="12" {...S} />
      <line x1="17" y1="9" x2="17" y2="15" {...S} />
    </>
  ),
  "version.restore": (
    <>
      <line x1="12" y1="3" x2="12" y2="21" {...REF} />
      <circle cx="12" cy="16" r="2.2" {...S} />
      <path d="M18 10a6 6 0 1 0-6 6" {...S} />
      <polyline points="15 4 18 7 15 10" {...S} />
    </>
  ),
  // A branch is the one shape everybody already reads: a line that forks.
  "version.branch": (
    <>
      <line x1="8" y1="4" x2="8" y2="20" {...S} />
      <path d="M8 12h5a3 3 0 0 0 3-3V7" {...S} />
      <circle cx="8" cy="20" r="2.2" {...S} />
      <circle cx="16" cy="6" r="2.2" {...S} />
    </>
  ),
  "version.branches": (
    <>
      <line x1="6" y1="4" x2="6" y2="20" {...S} />
      <path d="M6 9h5a3 3 0 0 1 3 3v6" {...REF} />
      <path d="M6 13h9a3 3 0 0 1 3 3v3" {...REF} />
      <circle cx="6" cy="4" r="2" {...S} />
      <circle cx="14" cy="19" r="2" {...S} />
      <circle cx="18" cy="20" r="2" {...S} />
    </>
  ),
  "version.checkout": (
    <>
      <line x1="7" y1="4" x2="7" y2="20" {...REF} />
      <circle cx="7" cy="12" r="2.4" {...S} />
      <line x1="11" y1="12" x2="20" y2="12" {...S} />
      <polyline points="17 9 20 12 17 15" {...S} />
    </>
  ),
  "version.merge": (
    <>
      <line x1="7" y1="4" x2="7" y2="20" {...S} />
      <path d="M17 5v5a4 4 0 0 1-4 4H7" {...S} />
      <circle cx="17" cy="5" r="2.2" {...S} />
      <circle cx="7" cy="20" r="2.2" {...S} />
    </>
  ),
  "version.share": (
    <>
      <circle cx="6" cy="12" r="2.4" {...S} />
      <circle cx="18" cy="6" r="2.4" {...S} />
      <circle cx="18" cy="18" r="2.4" {...S} />
      <line x1="8.2" y1="10.9" x2="15.8" y2="7.1" {...S} />
      <line x1="8.2" y1="13.1" x2="15.8" y2="16.9" {...S} />
    </>
  ),
  "version.unshare": (
    <>
      <circle cx="6" cy="12" r="2.4" {...S} />
      <circle cx="18" cy="6" r="2.4" {...S} />
      <circle cx="18" cy="18" r="2.4" {...S} />
      <line x1="8.2" y1="10.9" x2="15.8" y2="7.1" {...REF} />
      <line x1="8.2" y1="13.1" x2="15.8" y2="16.9" {...REF} />
      <line x1="4" y1="20" x2="20" y2="4" {...S} />
    </>
  ),
  "version.draftspace": (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.2" {...S} />
      <rect x="13" y="13" width="7" height="7" rx="1.2" {...S} />
      <path d="M11 7.5h4a1.5 1.5 0 0 1 1.5 1.5V13" {...S} />
      <path d="M7.5 11v4A1.5 1.5 0 0 0 9 16.5h4" {...S} />
    </>
  ),
  "version.auth": (
    <>
      <circle cx="8.5" cy="12" r="4" {...S} />
      <line x1="12.5" y1="12" x2="21" y2="12" {...S} />
      <line x1="17" y1="12" x2="17" y2="15.5" {...S} />
      <line x1="20" y1="12" x2="20" y2="15" {...S} />
    </>
  ),
  "bim.level": (
    <>
      <line x1="3" y1="12" x2="15" y2="12" strokeDasharray="3 2" {...S} />
      <circle cx="18" cy="12" r="2.75" {...S} />
      <line x1="15.25" y1="12" x2="20.75" y2="12" {...S} />
      <line x1="18" y1="9.25" x2="18" y2="14.75" {...S} />
    </>
  ),
  "bim.grid": (
    <>
      <line x1="12" y1="6.5" x2="12" y2="21" strokeDasharray="2.5 2" {...S} />
      <circle cx="12" cy="4.25" r="2.25" {...S} />
      <line x1="4" y1="14" x2="20" y2="14" strokeDasharray="2 2" {...REF} />
    </>
  ),
  "bim.wall": (
    <>
      <rect x="3" y="8" width="18" height="8" {...S} />
      <line x1="7" y1="8" x2="11" y2="16" {...REF} />
      <line x1="13" y1="8" x2="17" y2="16" {...REF} />
    </>
  ),
  "bim.wallType": (
    <>
      <rect x="3" y="6" width="18" height="12" {...S} />
      <line x1="3" y1="10" x2="21" y2="10" {...S} />
      <line x1="3" y1="14" x2="21" y2="14" {...REF} />
    </>
  ),
  "bim.door": (
    <>
      <line x1="4" y1="19" x2="7.5" y2="19" {...S} />
      <line x1="16.5" y1="19" x2="20" y2="19" {...S} />
      <line x1="7.5" y1="19" x2="7.5" y2="7" {...S} />
      <path d="M7.5 7A9 9 0 0 1 16.5 16" strokeDasharray="2.5 2" {...REF} />
      <line x1="16.5" y1="16" x2="16.5" y2="19" {...S} />
    </>
  ),
  "bim.window": (
    <>
      <rect x="4" y="6" width="16" height="12" {...S} />
      <line x1="12" y1="6" x2="12" y2="18" {...S} />
      <line x1="4" y1="12" x2="20" y2="12" {...REF} />
    </>
  ),
  "bim.opening": (
    <>
      <rect x="3" y="5" width="18" height="14" {...REF} />
      <rect x="7.5" y="8" width="9" height="11" strokeDasharray="2.5 2" {...S} />
    </>
  ),
  "bim.flip": (
    <>
      <line x1="4" y1="12" x2="20" y2="12" {...REF} />
      <path d="M8 7l4-4 4 4" {...S} />
      <line x1="12" y1="3" x2="12" y2="10" {...S} />
      <path d="M8 17l4 4 4-4" {...S} />
      <line x1="12" y1="14" x2="12" y2="21" {...S} />
    </>
  ),
  "bim.join": (
    <>
      <path d="M4 18V7h15v4H8v7z" {...S} />
      <circle cx="8" cy="7" r="1.2" {...S} />
    </>
  ),
  "bim.trim": (
    <>
      <path d="M5 19V7h12" {...S} />
      <line x1="17" y1="7" x2="21" y2="7" strokeDasharray="2 2" {...REF} />
      <circle cx="5" cy="7" r="1.3" {...S} />
    </>
  ),
  "bim.split": (
    <>
      <line x1="3" y1="12" x2="9.5" y2="12" {...S} />
      <line x1="14.5" y1="12" x2="21" y2="12" {...S} />
      <line x1="12" y1="5" x2="12" y2="19" strokeDasharray="2 2" {...REF} />
    </>
  ),
  "bim.align": (
    <>
      <line x1="5" y1="4" x2="5" y2="20" {...S} />
      <rect x="8" y="6" width="11" height="4" {...S} />
      <rect x="8" y="14" width="7" height="4" {...REF} />
    </>
  ),
  "bim.match": (
    <>
      <path d="M15 4l5 5-9 9-5 1 1-5 8-10z" {...S} />
      <line x1="12.5" y1="6.5" x2="17.5" y2="11.5" {...REF} />
    </>
  ),
  "bim.offset": (
    <>
      <line x1="4" y1="9" x2="20" y2="9" {...REF} />
      <line x1="4" y1="16" x2="20" y2="16" {...S} />
      <path d="M12 10v5m-2-2l2 2 2-2" {...S} />
    </>
  ),
  "bim.mirror": (
    <>
      <line x1="12" y1="3" x2="12" y2="21" strokeDasharray="2.5 2" {...REF} />
      <polygon points="4,17 9,7 9,17" {...REF} />
      <polygon points="20,17 15,7 15,17" {...S} />
    </>
  ),
  "bim.floor": (
    <>
      <polygon points="3,10 12,5 21,10 12,15" {...S} />
      <path d="M3 10v3l9 5 9-5v-3" {...S} />
    </>
  ),
  "bim.roof": (
    <>
      <polyline points="3,13 12,5 21,13" {...S} />
      <line x1="5" y1="13" x2="5" y2="19" {...REF} />
      <line x1="19" y1="13" x2="19" y2="19" {...REF} />
      <line x1="4" y1="19" x2="20" y2="19" {...S} />
    </>
  ),
  "bim.attachRoof": (
    <>
      <polyline points="3,12 12,4 21,12" {...S} />
      <line x1="7" y1="20" x2="7" y2="10" {...S} />
      <line x1="17" y1="20" x2="17" y2="10" {...S} />
      <polyline points="9.5,14 12,11.5 14.5,14" {...REF} />
      <line x1="12" y1="11.5" x2="12" y2="19" {...REF} />
    </>
  ),
  "bim.detachRoof": (
    <>
      <polyline points="3,10 12,3 21,10" {...S} />
      <line x1="7" y1="20" x2="7" y2="13" {...S} />
      <line x1="17" y1="20" x2="17" y2="13" {...S} />
      <line x1="9.5" y1="13" x2="14.5" y2="18" {...REF} />
      <line x1="14.5" y1="13" x2="9.5" y2="18" {...REF} />
    </>
  ),
  "bim.roofTrim": (
    <>
      <polyline points="3,11 12,4 21,11" {...S} />
      <rect x="3" y="11" width="18" height="3" {...S} />
      <path d="M5 14v3h3v-3" {...REF} />
    </>
  ),
  "bim.component": (
    <>
      <rect x="4" y="6" width="16" height="12" rx="1.5" {...S} />
      <line x1="9" y1="6" x2="9" y2="18" {...REF} />
      <line x1="15" y1="6" x2="15" y2="18" {...REF} />
      <circle cx="12" cy="12" r="1.5" {...S} />
    </>
  ),
  "bim.callout": (
    <>
      <rect x="4" y="6" width="11" height="11" rx="1.5" strokeDasharray="3 2" {...S} />
      <line x1="15" y1="6" x2="18" y2="4" {...REF} />
      <circle cx="19" cy="4" r="2.2" {...S} />
    </>
  ),
  "bim.legend": (
    <>
      <rect x="3" y="4" width="18" height="16" rx="1" {...S} />
      <rect x="5" y="7" width="4" height="4" {...REF} />
      <line x1="11" y1="9" x2="19" y2="9" {...S} />
      <rect x="5" y="13" width="4" height="4" {...REF} />
      <line x1="11" y1="15" x2="19" y2="15" {...S} />
    </>
  ),
  "bim.designOption": (
    <>
      <circle cx="6" cy="12" r="2.2" {...S} />
      <path d="M8.2 12H12l3.5-5H19" {...S} />
      <path d="M12 12l3.5 5H19" {...REF} />
      <circle cx="19" cy="7" r="1.5" {...S} />
      <circle cx="19" cy="17" r="1.5" {...REF} />
    </>
  ),
  "bim.ceiling": (
    <>
      <rect x="4" y="4" width="16" height="4" {...S} />
      <line x1="8" y1="8" x2="8" y2="13" {...REF} />
      <line x1="16" y1="8" x2="16" y2="13" {...REF} />
      <rect x="4" y="13" width="16" height="5" {...S} />
      <line x1="10" y1="13" x2="10" y2="18" {...S} />
      <line x1="14" y1="13" x2="14" y2="18" {...S} />
    </>
  ),
  "bim.room": (
    <>
      <rect x="4" y="4" width="16" height="16" {...S} />
      <rect x="8.5" y="9" width="7" height="6" {...REF} />
      <line x1="4" y1="4" x2="8.5" y2="9" strokeDasharray="2 2" {...REF} />
    </>
  ),
  "bim.stair": (
    <>
      <polyline points="4,19 8,19 8,15 12,15 12,11 16,11 16,7 20,7" {...S} />
      <line x1="4" y1="13" x2="15" y2="4" {...REF} />
    </>
  ),
  "bim.ramp": (
    <>
      <polygon points="4,19 20,19 20,8" {...S} />
      <path d="M7 15l8-5.5" {...REF} />
    </>
  ),
  "bim.railing": (
    <>
      <line x1="3" y1="8" x2="21" y2="8" {...S} />
      <line x1="5" y1="8" x2="5" y2="19" {...S} />
      <line x1="12" y1="8" x2="12" y2="19" {...S} />
      <line x1="19" y1="8" x2="19" y2="19" {...S} />
      <line x1="3" y1="14" x2="21" y2="14" {...REF} />
    </>
  ),
  "bim.curtainWall": (
    <>
      <rect x="4" y="4" width="16" height="16" {...S} />
      <line x1="9.33" y1="4" x2="9.33" y2="20" {...S} />
      <line x1="14.66" y1="4" x2="14.66" y2="20" {...S} />
      <line x1="4" y1="9.33" x2="20" y2="9.33" {...S} />
      <line x1="4" y1="14.66" x2="20" y2="14.66" {...S} />
    </>
  ),
  "bim.mass": (
    <>
      <polygon points="5,8 13,4 20,8 12,12" {...S} />
      <polygon points="5,8 12,12 12,20 5,16" {...S} />
      <polygon points="12,12 20,8 20,16 12,20" {...REF} />
    </>
  ),
  "bim.column": (
    <>
      <rect x="6" y="4" width="12" height="2.5" {...S} />
      <rect x="9" y="6.5" width="6" height="11" {...S} />
      <rect x="6" y="17.5" width="12" height="2.5" {...S} />
    </>
  ),
  "bim.beam": (
    <>
      <line x1="3" y1="6.5" x2="21" y2="6.5" {...S} />
      <line x1="12" y1="6.5" x2="12" y2="17.5" {...S} />
      <line x1="3" y1="17.5" x2="21" y2="17.5" {...S} />
      <line x1="5" y1="11.5" x2="19" y2="11.5" strokeDasharray="2 2" {...REF} />
    </>
  ),
  "bim.brace": (
    <>
      <line x1="5" y1="4" x2="5" y2="20" {...REF} />
      <line x1="19" y1="4" x2="19" y2="20" {...REF} />
      <line x1="5" y1="19" x2="19" y2="5" {...S} />
      <line x1="5" y1="5" x2="19" y2="19" strokeDasharray="2.5 2" {...S} />
    </>
  ),
  "bim.foundation": (
    <>
      <rect x="9" y="4" width="6" height="9" {...REF} />
      <rect x="4" y="13" width="16" height="6" {...S} />
      <line x1="3" y1="19" x2="21" y2="19" {...S} />
    </>
  ),
  "bim.beamSystem": (
    <>
      <rect x="4" y="5" width="16" height="14" {...S} />
      <line x1="8" y1="5" x2="8" y2="19" {...S} />
      <line x1="12" y1="5" x2="12" y2="19" {...S} />
      <line x1="16" y1="5" x2="16" y2="19" {...S} />
    </>
  ),
  "bim.structural": (
    <>
      <polygon points="12,3 20,19 4,19" {...S} />
      <line x1="8" y1="13" x2="16" y2="13" {...S} />
      <circle cx="12" cy="9" r="1.2" {...S} />
    </>
  ),
  "bim.view": (
    <>
      <rect x="4" y="5" width="16" height="14" {...S} />
      <path d="M7 14l4-4 3 3 3-3v4z" {...REF} />
      <circle cx="9.5" cy="9" r="1.3" {...S} />
    </>
  ),
  "bim.sheet": (
    <>
      <rect x="4" y="4" width="16" height="16" {...S} />
      <rect x="13" y="14" width="7" height="6" {...S} />
      <line x1="6" y1="8" x2="16" y2="8" {...REF} />
    </>
  ),
  "bim.place": (
    <>
      <rect x="3" y="5" width="18" height="14" {...REF} />
      <rect x="6" y="8" width="9" height="7" {...S} />
      <path d="M16 11l3 2.5-3 2.5" {...S} />
    </>
  ),
  "bim.publish": (
    <>
      <rect x="5" y="6" width="11" height="14" {...S} />
      <polyline points="8,4 19,4 19,17" {...REF} />
      <line x1="8" y1="11" x2="13" y2="11" {...S} />
      <line x1="8" y1="14" x2="13" y2="14" {...S} />
    </>
  ),
  "bim.phase": (
    <>
      <line x1="4" y1="12" x2="20" y2="12" {...S} />
      <circle cx="6.5" cy="12" r="2" {...S} />
      <circle cx="12" cy="12" r="2.2" {...S} />
      <circle cx="17.5" cy="12" r="2" {...REF} />
    </>
  ),
  "bim.demolish": (
    <>
      <rect x="4" y="6" width="16" height="12" strokeDasharray="3 2" {...REF} />
      <line x1="6" y1="8" x2="18" y2="16" {...S} />
      <line x1="18" y1="8" x2="6" y2="16" {...S} />
    </>
  ),
  "bim.takeoff": (
    <>
      <rect x="4" y="4" width="16" height="16" {...S} />
      <line x1="4" y1="9" x2="20" y2="9" {...S} />
      <line x1="10" y1="9" x2="10" y2="20" {...S} />
      <line x1="4" y1="14.5" x2="20" y2="14.5" {...REF} />
    </>
  ),
  "bim.dim": (
    <>
      <line x1="4" y1="6" x2="4" y2="18" {...S} />
      <line x1="20" y1="6" x2="20" y2="18" {...S} />
      <line x1="4" y1="12" x2="20" y2="12" {...S} />
      <line x1="12" y1="9" x2="12" y2="15" {...REF} />
    </>
  ),
  "bim.tagAll": (
    <>
      <path d="M5 12L9 7h10v10H9l-4-5z" {...S} />
      <circle cx="10.5" cy="12" r="1.2" {...REF} />
    </>
  ),
  "bim.autoCd": (
    <>
      <rect x="4" y="4" width="12" height="15" {...S} />
      <polyline points="8,4 8,2 20,2 20,16 16,16" {...REF} />
      <path d="M7 9h6M7 13h4" {...S} />
      <circle cx="15" cy="15" r="2.2" {...S} />
    </>
  ),
  "bim.traceWalls": (
    <>
      <rect x="3" y="4" width="18" height="16" {...S} />
      <line x1="3" y1="11" x2="11" y2="11" {...S} />
      <line x1="15" y1="11" x2="21" y2="11" {...S} />
      <path d="M11 11 A4 4 0 0 1 15 15" {...REF} />
    </>
  ),
  "view.sectionBox": (
    <>
      <polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" {...S} />
      <polyline points="4,10 12,14.5 20,10" {...REF} />
      <line x1="12" y1="14.5" x2="12" y2="21" {...REF} />
    </>
  ),
  "view.modelDiff": (
    <>
      <rect x="3" y="4" width="11" height="14" {...S} />
      <rect x="10" y="6" width="11" height="14" {...REF} />
      <path d="M7 10h3M14 13h3M15.5 11.5v3" {...S} />
    </>
  ),
  "file.webPresent": (
    <>
      <rect x="3" y="4" width="18" height="13" rx="1.5" {...S} />
      <polygon points="10,8 16,10.5 10,13" {...REF} />
      <line x1="8" y1="20" x2="16" y2="20" {...S} />
    </>
  ),
  "bim.layoutSolve": (
    <>
      <rect x="3" y="4" width="18" height="16" {...S} />
      <line x1="3" y1="11" x2="21" y2="11" {...REF} />
      <line x1="10" y1="4" x2="10" y2="11" {...S} />
      <line x1="14" y1="11" x2="14" y2="20" {...S} />
    </>
  ),
  "bim.codeCheck": (
    <>
      <path d="M12 3l8 3.5v5.5c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6.5L12 3z" {...S} />
      <polyline points="8.5,12 11,14.5 16,9.5" {...REF} />
    </>
  ),
  "file.siteImport": (
    <>
      <path d="M3 18l5-8 4 5 3-4 6 7H3z" {...S} />
      <circle cx="17" cy="6" r="2.2" {...REF} />
    </>
  ),
  "bim.energyAudit": (
    <>
      <polygon points="13,2 5,14 11,14 10,22 19,10 13,10" {...S} />
    </>
  ),
  "bim.mepRoute": (
    <>
      <polyline points="3,6 10,6 10,18 21,18" {...S} />
      <circle cx="3" cy="6" r="1.5" {...REF} />
      <circle cx="21" cy="18" r="1.5" {...REF} />
    </>
  ),
  "bim.acousticCheck": (
    <>
      <path d="M4 10v4h4l5 4V6l-5 4H4z" {...S} />
      <path d="M16 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11" {...REF} />
    </>
  ),
  "bim.dataLink": (
    <>
      <rect x="3" y="4" width="18" height="16" {...S} />
      <line x1="3" y1="9" x2="21" y2="9" {...REF} />
      <line x1="9" y1="9" x2="9" y2="20" {...REF} />
      <line x1="15" y1="9" x2="15" y2="20" {...REF} />
    </>
  ),
  "bim.modelQa": (
    <>
      <circle cx="11" cy="11" r="7" {...S} />
      <line x1="16.2" y1="16.2" x2="21" y2="21" {...S} />
      <polyline points="8,11.2 10.2,13.4 14.2,9" {...REF} />
    </>
  ),
  "bim.section": (
    <>
      <line x1="3" y1="12" x2="21" y2="12" strokeDasharray="3 2" {...S} />
      <polygon points="7,6 10,12 4,12" {...S} />
      <polygon points="17,18 20,12 14,12" {...S} />
    </>
  ),
  "bim.elevation": (
    <>
      <polygon points="12,3 17,9 7,9" {...S} />
      <rect x="5" y="9" width="14" height="11" {...S} />
      <line x1="5" y1="15" x2="19" y2="15" {...REF} />
    </>
  ),
  "bim.clash": (
    <>
      <rect x="4" y="7" width="10" height="10" {...S} />
      <rect x="10" y="7" width="10" height="10" {...REF} />
      <line x1="11" y1="9" x2="13" y2="15" {...S} />
      <line x1="13" y1="9" x2="11" y2="15" {...S} />
    </>
  ),
  "bim.ifcOut": (
    <>
      <rect x="4" y="6" width="11" height="14" {...S} />
      <path d="M12 12h9m-3-3l3 3-3 3" {...S} />
    </>
  ),
  "bim.ifcIn": (
    <>
      <rect x="9" y="6" width="11" height="14" {...S} />
      <path d="M12 12H3m3-3l-3 3 3 3" {...S} />
    </>
  ),
  "bim.dwgSheet": (
    <>
      <rect x="4" y="4" width="14" height="16" {...S} />
      <path d="M8 14l4-4 4 4" {...S} />
      <line x1="12" y1="10" x2="12" y2="18" {...S} />
    </>
  ),
  "bim.specInit": (
    <>
      <path d="M6 4h9l4 4v12H6z" {...S} />
      <polyline points="15,4 15,8 19,8" {...S} />
      <line x1="9" y1="12" x2="16" y2="12" {...S} />
      <line x1="9" y1="16" x2="14" y2="16" {...S} />
    </>
  ),
  "bim.specAssign": (
    <>
      <rect x="4" y="5" width="9" height="12" {...S} />
      <path d="M13 11h7m-3-3l3 3-3 3" {...S} />
    </>
  ),
  "bim.keynote": (
    <>
      <polygon points="4,7 14,7 18,12 14,17 4,17" {...S} />
      {dot(8, 12)}
    </>
  ),
  "bim.specAudit": (
    <>
      <path d="M5 4h11v16H5z" {...S} />
      <polyline points="8,12 10.5,14.5 15,9.5" {...S} />
    </>
  ),
  "bim.specOut": (
    <>
      <path d="M5 4h10v16H5z" {...S} />
      <path d="M12 12h9m-3-3l3 3-3 3" {...S} />
    </>
  ),
  "bim.specIn": (
    <>
      <path d="M9 4h10v16H9z" {...S} />
      <path d="M12 12H3m3-3l-3 3 3 3" {...S} />
    </>
  ),
  "bim.specPdf": (
    <>
      <path d="M6 4h9l4 4v12H6z" {...S} />
      <polyline points="15,4 15,8 19,8" {...S} />
      <path d="M8 14h8m-8 3h5" {...S} />
    </>
  ),
  "bim.scanToBim": (
    <>
      <rect x="4" y="5" width="16" height="14" {...REF} />
      {dot(7, 9)}
      {dot(12, 8)}
      {dot(17, 10)}
      {dot(9, 15)}
      {dot(15, 14)}
    </>
  ),
  "bim.frameAssembly": (
    <>
      <rect x="4" y="5" width="16" height="14" {...S} />
      <line x1="9" y1="5" x2="9" y2="19" {...S} />
      <line x1="15" y1="5" x2="15" y2="19" {...S} />
      <line x1="9" y1="10" x2="15" y2="10" {...REF} />
    </>
  ),
  "bim.idsCheck": (
    <>
      <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" {...S} />
      <polyline points="9,12 11,14 15.5,9.5" {...REF} />
    </>
  ),
  "bim.solarPv": (
    <>
      <polygon points="4,15 8,7 20,7 16,15" {...S} />
      <line x1="12" y1="7" x2="10" y2="15" {...REF} />
      <line x1="6" y1="11" x2="18" y2="11" {...REF} />
      <line x1="12" y1="15" x2="12" y2="20" {...S} />
    </>
  ),
  "view.iesLight": (
    <>
      <path d="M9 5h6l-1 4h-4z" {...S} />
      <path d="M10 9l-5 10h14l-5-10" {...REF} />
      <circle cx="12" cy="14" r="2" {...S} />
    </>
  ),
  "draw3d.scatter": (
    <>
      <circle cx="8" cy="9" r="3" {...S} />
      <line x1="8" y1="12" x2="8" y2="18" {...S} />
      <circle cx="16" cy="11" r="2.5" {...REF} />
      <line x1="16" y1="13.5" x2="16" y2="18" {...REF} />
    </>
  ),
  "bim.rebar": (
    <>
      <rect x="5" y="5" width="14" height="14" {...REF} />
      <line x1="8" y1="4" x2="8" y2="20" {...S} />
      <line x1="16" y1="4" x2="16" y2="20" {...S} />
      <line x1="4" y1="9" x2="20" y2="9" {...S} />
      <line x1="4" y1="15" x2="20" y2="15" {...S} />
    </>
  ),
  "bim.sprinkler": (
    <>
      <line x1="12" y1="4" x2="12" y2="9" {...S} />
      <circle cx="12" cy="11" r="2" {...S} />
      <path d="M7 17a7 7 0 0 1 10 0" {...REF} />
      <path d="M4.5 19.5a10 10 0 0 1 15 0" {...REF} />
    </>
  ),
  "view.sightline": (
    <>
      <circle cx="6" cy="12" r="2" {...S} />
      <path d="M8 11l12-6M8 12h12M8 13l12 6" {...REF} />
      <path d="M18 6a8 8 0 0 1 0 12" {...S} />
    </>
  ),
  "bim.acousticRay": (
    <>
      <polyline points="4,15 11,6 16,14 20,9" {...S} />
      <circle cx="4" cy="15" r="1.5" {...S} />
      <path d="M14 18a4 4 0 0 0 6 0" {...REF} />
    </>
  ),
  "bim.steelConn": (
    <>
      <rect x="5" y="5" width="14" height="14" rx="1" {...S} />
      {dot(8.5, 8.5)}
      {dot(15.5, 8.5)}
      {dot(8.5, 15.5)}
      {dot(15.5, 15.5)}
    </>
  ),
  "bim.digitalTwin": (
    <>
      <rect x="5" y="8" width="14" height="11" {...S} />
      <path d="M9 5a4 4 0 0 1 6 0" {...REF} />
      <polyline points="8,14 10.5,14 12,11 13.5,16 15,14 17,14" {...S} />
    </>
  ),
  "bim.auralize": (
    <>
      <path d="M5 10v4h3l4 3V7l-4 3H5z" {...S} />
      <path d="M15 9.5a3.5 3.5 0 0 1 0 5" {...S} />
      <path d="M17.5 7.5a6.5 6.5 0 0 1 0 9" {...REF} />
    </>
  ),
  "bim.craneReach": (
    <>
      <line x1="7" y1="20" x2="7" y2="5" {...S} />
      <line x1="4" y1="7" x2="20" y2="7" {...S} />
      <line x1="7" y1="5" x2="18" y2="7" {...REF} />
      <line x1="16" y1="7" x2="16" y2="14" {...S} />
      <rect x="14" y="14" width="4" height="3" {...S} />
    </>
  ),
  "bim.clashSolve": (
    <>
      <line x1="4" y1="12" x2="9" y2="12" {...S} />
      <path d="M9 12v4h6v-4" {...S} />
      <line x1="15" y1="12" x2="20" y2="12" {...S} />
      <rect x="10" y="6" width="4" height="4" {...REF} />
    </>
  ),
  "view.groundStyle": (
    <>
      <polygon points="3,17 12,13 21,17 12,21" {...S} />
      <line x1="7" y1="17" x2="17" y2="17" {...REF} />
      <circle cx="17" cy="7" r="2.5" {...REF} />
    </>
  ),
  "view.surfaceProbe": (
    <>
      <circle cx="12" cy="10" r="3" {...S} />
      <line x1="12" y1="3" x2="12" y2="5.5" {...REF} />
      <line x1="12" y1="13" x2="12" y2="20" {...S} />
      <line x1="8" y1="20" x2="16" y2="20" {...S} />
    </>
  ),
  "tools.sceneAudit": (
    <>
      <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" {...S} />
      <polyline points="9,12 11.2,14.2 15.5,9.8" {...S} />
    </>
  ),
  "bim.roofGen": (
    <>
      <polyline points="3,13 12,5 21,13" {...S} />
      <polyline points="6,11 6,19 18,19 18,11" {...REF} />
      <line x1="12" y1="5" x2="12" y2="13" {...REF} />
    </>
  ),
  "bim.topoSite": (
    <>
      <path d="M3 17c3-4 6-4 9 0s6 4 9 0" {...S} />
      <path d="M3 12c3-4 6-4 9 0s6 4 9 0" {...REF} />
      <rect x="9" y="13" width="6" height="4" {...S} />
    </>
  ),
  "bim.autoSection": (
    <>
      <line x1="3" y1="12" x2="21" y2="12" {...REF} />
      <rect x="6" y="7" width="3" height="10" {...S} />
      <rect x="15" y="7" width="3" height="10" {...S} />
      <line x1="9" y1="7" x2="15" y2="7" {...S} />
    </>
  ),
  "bim.elevator": (
    <>
      <rect x="5" y="3" width="14" height="18" {...S} />
      <line x1="5" y1="3" x2="19" y2="21" {...REF} />
      <line x1="19" y1="3" x2="5" y2="21" {...REF} />
      <polyline points="10,11 12,8 14,11" {...S} />
      <polyline points="10,14 12,17 14,14" {...S} />
    </>
  ),
  "bim.autoFooting": (
    <>
      <rect x="8" y="4" width="8" height="8" {...REF} />
      <rect x="4" y="12" width="16" height="4" {...S} />
      <line x1="7" y1="16" x2="7" y2="21" {...S} />
      <line x1="12" y1="16" x2="12" y2="21" {...S} />
      <line x1="17" y1="16" x2="17" y2="21" {...S} />
    </>
  ),
  "bim.penetrationAudit": (
    <>
      <rect x="7" y="4" width="10" height="16" {...REF} />
      <circle cx="12" cy="12" r="4" {...S} />
      <line x1="3" y1="12" x2="8" y2="12" {...S} />
      <line x1="16" y1="12" x2="21" y2="12" {...S} />
    </>
  ),
  "bim.skylight": (
    <>
      <polyline points="3,13 12,5 21,13" {...REF} />
      <polygon points="8,11 16,11 14,17 10,17" {...S} />
      <line x1="12" y1="11" x2="12" y2="17" {...S} />
    </>
  ),
  "bim.roomFitout": (
    <>
      <rect x="3" y="4" width="18" height="16" {...REF} />
      <rect x="7" y="9" width="10" height="6" {...S} />
      <line x1="9" y1="7" x2="11" y2="7" {...S} />
      <line x1="13" y1="7" x2="15" y2="7" {...S} />
    </>
  ),
  "bim.balcony": (
    <>
      <line x1="4" y1="4" x2="4" y2="20" {...REF} />
      <rect x="4" y="15" width="16" height="3" {...S} />
      <rect x="4" y="9" width="15" height="6" {...S} />
      <line x1="9" y1="9" x2="9" y2="15" {...REF} />
      <line x1="14" y1="9" x2="14" y2="15" {...REF} />
    </>
  ),
  "bim.autoDetail": (
    <>
      <rect x="3" y="3" width="18" height="18" {...REF} />
      <circle cx="10" cy="10" r="4" {...S} />
      <line x1="13" y1="13" x2="19" y2="19" {...S} />
      <line x1="6" y1="18" x2="12" y2="18" {...S} />
    </>
  ),
};

/**
 * The glyph for a command, or null when it has none.
 *
 * ⚠⚠ **`panel.*` is RESOLVED, not listed.** §11.4's nine panels each already
 * carry an `icon` in `panels.ts` that the activity rail draws, so writing nine
 * more glyphs here would put two pictures of the Layers panel in one
 * application and let them drift. Deriving it means a tenth panel gets its
 * palette icon the day it is added rather than the day somebody notices.
 *
 * ⚠ The literal table still WINS, so a panel whose command wants a different
 * glyph can have one by saying so.
 */
export function commandIcon(id: string): ReactNode | null {
  const own = COMMAND_ICONS[id];
  if (own) return own;
  if (id.startsWith("panel.")) {
    const panel = ACTIVITY_PANELS.find((p) => `panel.${p.id}` === id);
    if (panel) return PANEL_PATHS[panel.icon] ?? null;
  }
  return null;
}

/**
 * A `size`×`size` box carrying the command's glyph, or an EMPTY one when it has
 * none.
 *
 * ⚠⚠ **It returned `null`, and the space above says why that looked right: "a
 * command with no icon shows its label alone, and the ribbon lays out fine
 * either way." It does not, and turning the ribbon on by default is what made
 * anyone look.** `.ribbon-btn` is a column of [icon, label] and
 * `.ribbon-panel-body` aligns to `flex-start`, so a button with no icon is
 * shorter than its neighbours and its label rides up to the TOP of the panel.
 * The Draw tab — the first thing a drafter now sees on launch — had Hatch Edit,
 * Table, Edit Table and Edit Table Cell floating a row above every other label,
 * and "Edit Table Cell" wrapping out past the panel's edge.
 *
 * **The claim was true of the LAYOUT and false of the ALIGNMENT.** Nothing
 * overflowed and nothing threw; four buttons simply looked broken. Reserving the
 * box is what the sentence had always meant — the label goes where the other
 * labels are, and a panel of mixed buttons reads as one row.
 *
 * ⚠ Deliberately NOT a fallback glyph. `COMMAND_ICONS`' own rule stands: a dot
 * repeated forty times teaches nothing and reads as broken. An empty box is
 * absent, which is what it is.
 */
export function CommandIcon({ id, size = 20 }: { id: string; size?: number }) {
  const glyph = commandIcon(id);
  if (!glyph) {
    return <span aria-hidden="true" style={{ display: "block", width: size, height: size }} />;
  }
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {glyph}
    </svg>
  );
}
