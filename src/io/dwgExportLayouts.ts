import { isDefaultSheetPaper, type Layout, type ViewportEntityFields, type PaperSize } from "../engine/scene/layout";
import {
  DWG_VIEWPORT_STATUS,
  type DwgLayoutBody,
  type DwgRawRef,
  type DwgViewportBody,
  type DwgViewportRefs,
} from "./dwgLayout";

/**
 * **§9's SHEETS IN A DWG** — what `exportDwg` writes for each layout, and the
 * values it does not choose, each the reference application's own.
 *
 * ## ⛔⛔ THE SHAPE, AND WHERE EACH PART COMES FROM
 *
 * Written only when a sheet HOLDS something (`dwgSheetsToWrite`) — a drawing
 * whose sheets are empty writes exactly the file it always did (its bytes are
 * what four re-saves by the reference application are compared against).
 * Otherwise:
 *
 * | part | as the reference application writes it | measured on |
 * |---|---|---|
 * | a `Model` LAYOUT naming `*Model_Space` | handle 34 (`0x22`) | the library and corpus drawings number it so |
 * | a LAYOUT per sheet, `0x52`, no class row | every field Draft does not set is the reference application's FRESH layout's | the 4 `Layout1`s it made in its re-saves of Draft's DWGs, identical in every field |
 * | `ACAD_LAYOUT`'s entries in name order, soft owners (code 2) | `Layout1`, `Model`; `11x17`, `24x36`, `Model` | all 6 committed drawings |
 * | each sheet's BLOCK_HEADER named `*Paper_Space` — ALL of them | the first sheet's at handle 35, `BLOCK CONTROL`'s paper space | 3 drawings with two sheets: both headers `*Paper_Space`, byte for byte |
 * | ⚠⚠ a non-active sheet's BLOCK named `*Paper_Space0`, `*Paper_Space1`… | the HEADER bare, the BLOCK numbered — `*D`'s rule again | the library's `*Paper_Space0`, `basement.dwg`'s `*Paper_Space14` |
 * | the first sheet's entities entmode 1, no owner; another's entmode 0, owned by its header | as the corpus's 4 VIEWPORTs and every paper-space INSERT | `basement.dwg` |
 * | a non-active sheet's header, LAYOUT, BLOCK and ENDBLK in that handle order | header + 2 the BLOCK, owner spelled `12:2` | the library, 2 of 2 |
 * | the paper's OWN view first in a sheet with windows; the LAYOUT's last active viewport and viewport list naming it | status `0xC8020`, layer `0`, its centre its view centre, its height its view height | all 5 own views in the corpus |
 */

/* ------------------------------------------------------------------ *
 * Which sheets go out
 * ------------------------------------------------------------------ */

/**
 * ⛔⛔ **WHETHER A DRAWING'S SHEETS ARE WRITTEN — all of them, or none.**
 *
 * They are written when ANY sheet holds an object; then every sheet goes out,
 * empty ones included, in tab order. When every sheet is EMPTY none is: the
 * file is exactly the one Draft always wrote, and the recipient's program
 * supplies its own default layout — as the reference application did, making
 * `Layout1`, in all four of its re-saves of Draft's DWGs.
 *
 * ⚠ **Why not always.** `createDrawing` gives every new drawing an empty
 * `Sheet 1` (§13.1a), so "always" would change every DWG Draft writes — and
 * the four reference re-saves are compared against the committed sample of a
 * drawing that has exactly that sheet. An empty starting sheet carries nothing
 * a default layout does not.
 *
 * ⚠ **Not silent.** Empty sheets that are anything but that untouched starting
 * sheet ARE something — a named set, a chosen paper — so dropping them is
 * counted (`emptyDropped`, `dwgExport.degraded.sheetsEmpty`).
 */
export function dwgSheetsToWrite(layouts: readonly Layout[]): { write: boolean; emptyDropped: number } {
  if (layouts.some((l) => l.space.count > 0)) return { write: true, emptyDropped: 0 };
  return { write: false, emptyDropped: dwgIsStartingSheet(layouts) ? 0 : layouts.length };
}

/**
 * Is this exactly the sheet `createDrawing` starts a drawing with, untouched —
 * one sheet, `Sheet 1`, the default paper, nothing set? `dwgExportLayouts.test.ts`
 * holds this to `createDrawing` itself, so the two cannot drift apart.
 */
export function dwgIsStartingSheet(layouts: readonly Layout[]): boolean {
  if (layouts.length !== 1) return false;
  const [l] = layouts as [Layout];
  return (
    l.name === "Sheet 1" &&
    l.space.count === 0 &&
    // ⚠ The default paper of whichever units the drawing was made in — ARCH-D,
    // or ISO A1 on a metric drawing (`DEFAULT_SHEET_PAPER`, ruled 2026-10-21).
    isDefaultSheetPaper(l.paper) &&
    l.pageSetup === undefined &&
    l.settings === undefined &&
    l.plotStyleTable === undefined
  );
}

/* ------------------------------------------------------------------ *
 * LAYOUT
 * ------------------------------------------------------------------ */

/**
 * The plot-settings and layout fields of a sheet the reference application
 * CREATED — the
 * `Layout1` of each of its four re-saves of Draft's DWGs, which agree on every
 * field (`dwgExportLayouts.test.ts` holds this table to them).
 *
 * ⚠⚠ **No printer, no media, no page setup — the reference application's own
 * spelling of a sheet nobody has set up.** Draft's paper goes in the LIMITS
 * (groups 10 and 11), which are in the drawing's own units — where `dwgImport`
 * reads a sheet's paper back from. Writing a millimetre media size with no
 * device to name it would be a combination no file here holds; whether the
 * reference application shows the limits as the paper is on
 * `docs/formats/DWG_WRITER_GAPS.md` item 13's checklist.
 */
const FRESH_SHEET: Omit<DwgLayoutBody, "name" | "tabOrder" | "limitsMin" | "limitsMax" | "extentsMin" | "extentsMax"> = {
  pageSetupName: "",
  printerConfig: "",
  plotFlags: 688,
  margins: [0, 0, 0, 0],
  paperWidth: 0,
  paperHeight: 0,
  paperSize: "",
  plotOrigin: [0, 0],
  paperUnits: 0,
  plotRotation: 0,
  plotType: 5,
  windowMin: [0, 0],
  windowMax: [0, 0],
  realWorldUnits: 1,
  drawingUnits: 1,
  styleSheet: "",
  scaleType: 16,
  scaleFactor: 1,
  paperImageOrigin: [0, 0],
  shadePlotMode: 0,
  shadePlotResolution: 2,
  shadePlotDpi: 300,
  flags: 1,
  ucsOrigin: [0, 0, 0],
  insertionBase: [0, 0, 0],
  ucsXAxis: [1, 0, 0],
  ucsYAxis: [0, 1, 0],
  elevation: 0,
  orthoViewType: 0,
};

/**
 * The `Model` LAYOUT the reference application created in each of its four
 * re-saves — identical in every field. ⚠ Its limits are the usual default
 * 12 × 9, which every
 * `Model` layout measured carries (10 of 10).
 */
export const DWG_MODEL_LAYOUT_BODY: DwgLayoutBody = {
  ...FRESH_SHEET,
  plotFlags: 1712,
  plotType: 0,
  scaleType: 0,
  name: "Model",
  tabOrder: 0,
  limitsMin: [0, 0],
  limitsMax: [12, 9],
  extentsMin: [0, 0, 0],
  extentsMax: [0, 0, 0],
};

/** A sheet's LAYOUT body: the reference fresh sheet, with Draft's name, tab and paper. */
export function dwgSheetLayoutBody(
  name: string,
  tabOrder: number,
  paper: PaperSize,
  extents: { min: readonly [number, number, number]; max: readonly [number, number, number] },
): DwgLayoutBody {
  return {
    ...FRESH_SHEET,
    name,
    tabOrder,
    limitsMin: [0, 0],
    limitsMax: [paper.width, paper.height],
    extentsMin: extents.min,
    extentsMax: extents.max,
  };
}

/**
 * The name a sheet is written under.
 *
 * ⚠ A layout name may not hold `<>/\":;?*|,=`` ` — the documented rule for
 * named objects, the set `dwgExport.ts` cleans block names by — and `Model`
 * is the model tab's. Each forbidden character becomes `_`; a clash, `Model`
 * included, gains `_2`, `_3`…, compared case-insensitively as the dictionary
 * does. INFERRED, not measured: no sheet name in the corpus holds one.
 */
export function dwgLayoutName(wanted: string, used: Set<string>): string {
  const cleaned = wanted.replace(/[<>/\\":;?*|,=`]/g, "_").trim() || "Layout";
  let name = cleaned;
  for (let k = 2; used.has(name.toLowerCase()); k++) name = `${cleaned}_${k}`;
  used.add(name.toLowerCase());
  return name;
}

/* ------------------------------------------------------------------ *
 * VIEWPORT
 * ------------------------------------------------------------------ */

/**
 * Every VIEWPORT field Draft does not hold, as all ten in the corpus carry it
 * (`basement.dwg`, `Amalagtive_template.dwt`, `6200-004 GUEST ROOM.dwg`) — no
 * field below varies across them.
 */
const VIEWPORT_CONSTANTS = {
  viewTarget: [0, 0, 0],
  viewDirection: [0, 0, 1],
  twistAngle: 0,
  lensLength: 50,
  frontClip: 0,
  backClip: 0,
  snapAngle: 0,
  snapBase: [0, 0],
  snapSpacing: [0.5, 0.5],
  gridSpacing: [0.5, 0.5],
  circleZoom: 1000,
  gridMajor: 5,
  frozenLayerCount: 0,
  styleSheet: "",
  renderMode: 0,
  ucsAtOrigin: false,
  ucsPerViewport: true,
  ucsOrigin: [0, 0, 0],
  ucsXAxis: [1, 0, 0],
  ucsYAxis: [0, 1, 0],
  ucsElevation: 0,
  ucsOrthoViewType: 0,
  shadePlotMode: 0,
  useDefaultLights: true,
  defaultLightingType: 1,
  brightness: 0,
  contrast: 0,
  // ⚠ 0xC2333333 as the file's signed `BL` — the same word on all ten.
  ambientColor: { index: 0, rgb: -1036831949, flags: 0 },
} as const satisfies Partial<DwgViewportBody>;

/** A window's status: the corpus's `0x88020`, plus Draft's lock and on/off. */
export function dwgViewportStatus(v: Pick<ViewportEntityFields, "locked" | "on">): number {
  const S = DWG_VIEWPORT_STATUS;
  return (
    S.UCS_ICON |
    S.ALWAYS |
    S.ADAPTIVE_GRID |
    (v.locked ? S.LOCKED : 0) |
    (v.on ? 0 : S.OFF)
  );
}

/**
 * A Draft viewport as §20.4.38's body — the plan window `dwgViewportEntity`
 * reads back: the paper rectangle, the model point at its centre as the VIEW
 * CENTRE (with the target at the origin, as all ten corpus viewports), and the
 * scale as the model height shown, `height / scale`.
 */
export function dwgViewportBody(v: ViewportEntityFields): DwgViewportBody {
  return {
    ...VIEWPORT_CONSTANTS,
    center: [v.center.x, v.center.y, 0],
    width: v.width,
    height: v.height,
    viewHeight: v.height / v.scale,
    viewCenter: [v.target.x, v.target.y],
    statusFlags: dwgViewportStatus(v),
  };
}

/**
 * A sheet's OWN view — the VIEWPORT every activated sheet carries before its
 * windows, which `dwgImport` recognises (and skips) by its view being its
 * rectangle at scale 1. ⚠ INFERRED: its extent is the paper. The corpus's five
 * are each the view last zoomed to, which nothing in Draft records.
 */
export function dwgPaperViewBody(paper: PaperSize): DwgViewportBody {
  const S = DWG_VIEWPORT_STATUS;
  return {
    ...VIEWPORT_CONSTANTS,
    center: [paper.width / 2, paper.height / 2, 0],
    width: paper.width,
    height: paper.height,
    viewHeight: paper.height,
    viewCenter: [paper.width / 2, paper.height / 2],
    statusFlags: S.UCS_ICON | S.ALWAYS | S.ADAPTIVE_GRID | S.GRID_BEYOND_LIMITS,
  };
}

const nul = (code: number): DwgRawRef => ({ code, value: 0 });

/**
 * The references after the layer, all null, in the corpus's codes — but for
 * the VISUAL STYLE, which all ten name (`5:9f`, a VISUALSTYLE) and which this
 * writer cannot: it writes no VISUALSTYLE objects (`omitted: "visualStyles"`).
 */
export const DWG_VIEWPORT_REFS: DwgViewportRefs = {
  frozenLayers: [],
  clipBoundary: nul(5),
  namedUcs: nul(5),
  baseUcs: nul(5),
  background: nul(4),
  visualStyle: nul(5),
  shadePlot: nul(4),
  sun: nul(3),
};

/** Why a Draft viewport is not written — WHOLE OR NOT AT ALL. */
export type DwgViewportRefusal = "viewportBoundary" | "viewportView" | "viewportOverrides" | "viewportEmpty";

/**
 * ⛔ Whether a viewport can go out WHOLE.
 *
 * - **a non-rectangular boundary** needs a clip entity and §20.4.38's clip
 *   handle — no viewport in any file here is clipped;
 * - **a 3D view** needs a view direction, a target and a visual style — every
 *   viewport here is a plan, and no VISUALSTYLE is written;
 * - **per-viewport layer overrides** are §9's VPOVERRIDES, which a DWG keeps
 *   in a frozen-layer list and in xdata on the LAYER that nothing here writes;
 * - **no area or no scale** is a window onto nothing.
 *
 * Written as a rectangle, in plan, with every layer shown, each would show the
 * recipient MORE than the drafter's sheet does — so it is not written, and the
 * save says which.
 */
export function dwgViewportRefusal(v: ViewportEntityFields): DwgViewportRefusal | null {
  if (!(v.width > 0) || !(v.height > 0) || !(v.scale > 0) || !Number.isFinite(v.height / v.scale)) {
    return "viewportEmpty";
  }
  if (v.boundary && v.boundary.length >= 3) return "viewportBoundary";
  if (v.view) return "viewportView";
  if (v.layerOverrides && Object.keys(v.layerOverrides).length) return "viewportOverrides";
  return null;
}
