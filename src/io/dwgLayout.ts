import { DwgBits } from "./convert/dwgBits";
import type { DwgBitWriter } from "./convert/dwgBitWriter";
import { dwgFormat, readDwgObjectHead, readDwgStringStreamSpan, type DwgFormatArg } from "./convert/dwg";

/**
 * §20.4.84's LAYOUT and §20.4.38's VIEWPORT — every field, read and written.
 *
 * ## ⛔⛔ THE ORACLE IS THE REAL FILES' OWN BYTES, NOT DRAFT'S READER
 *
 * Both records are re-encoded BIT FOR BIT from the objects the real files hold
 * (`dwgExportLayouts.test.ts`) — CRC included where the source is a whole file:
 *
 * - **LAYOUT** — the 8 the reference application CREATED in its four re-saves
 *   of Draft's DWGs (`fixtures/dwg/refapp-resaved-*`: a `Model` and a
 *   `Layout1` each, made by it because Draft wrote none), the 6 in the two
 *   AC1032 library drawings, and the 8 of `basement.dwg`, the template (both
 *   AC1032) and `6200-004 GUEST ROOM.dwg` (AC1024) in
 *   `draft-fixtures/dwg-layouts-real.json` — 22 records, with and without EED, an
 *   extension dictionary, a page setup, a printer and a viewport list.
 * - **VIEWPORT** — the 4 in `basement.dwg` (`draft-fixtures/dwg-viewports-real.json`):
 *   one paper space's own view and one drafter's window on each of two sheets,
 *   one sheet active (entmode 1) and one not (entmode 0, an owner).
 *
 * ## ⚠⚠ WHAT THE MEASUREMENT CORRECTED IN THE SPECIFICATION
 *
 * **§20.4.84's `Viewport count` is a `BL`, not an `RL`.** Read as an `RL` it
 * gave 17,079,716 on a sheet with two viewports, and `readDwgLayout` stopped
 * returning it for that reason. Read as a `BL`, all 26 LAYOUTs in the ten
 * AC1032 drawings on this machine land EXACTLY on their string stream — `10`
 * (zero) on 24, `01 00000010` (two) on the two whose handle stream then lists
 * two viewports — and the handle stream holds exactly eight references, plus
 * one for an extension dictionary, plus one per counted viewport, on all 26.
 *
 * ⚠ **The R2013+ object bit after the XDictionary flag is "has data storage
 * data" here, and it is measured to mean exactly that**: it is set on every
 * LAYOUT that has a record in `AcDb:AcDsPrototype_1b` keyed by its handle
 * (the `Model` layout's thumbnail PNG, in all four re-saves) and clear on every
 * one that has none. Draft writes no data storage section, so it writes 0.
 */

/** §2.13's reference, exactly as spelled — code and value, never resolved. */
export interface DwgRawRef {
  readonly code: number;
  readonly value: number;
}

const ref = (code: number, value: number): DwgRawRef => ({ code, value });

/** §20.4.84's LAYOUT — the PLOTSETTINGS fields and the layout's own, in file order. */
export interface DwgLayoutBody {
  /* ---- the embedded PLOTSETTINGS ---- */
  /** Group 1 of PLOTSETTINGS — the named page setup. A `TV`. */
  pageSetupName: string;
  /** Group 2 — the printer or `.pc3`. A `TV`. */
  printerConfig: string;
  /** Group 70. */
  plotFlags: number;
  /** Groups 40–43, millimetres: left, bottom, right, top. */
  margins: readonly [number, number, number, number];
  /** Groups 44 and 45 — millimetres, stated portrait. */
  paperWidth: number;
  paperHeight: number;
  /** Group 4 — the media name. A `TV`. */
  paperSize: string;
  /** Groups 46, 47. */
  plotOrigin: readonly [number, number];
  /** Group 72 — 0 inches, 1 millimetres, 2 pixels. */
  paperUnits: number;
  /** Group 73 — 0, 1 = 90°, 2 = 180°, 3 = 270°. */
  plotRotation: number;
  /** Group 74. */
  plotType: number;
  windowMin: readonly [number, number];
  windowMax: readonly [number, number];
  /** Groups 142, 143. */
  realWorldUnits: number;
  drawingUnits: number;
  /** Group 7 — the plot style table. A `TV`. */
  styleSheet: string;
  /** Group 75. */
  scaleType: number;
  /** Group 147. */
  scaleFactor: number;
  /** Groups 148, 149. */
  paperImageOrigin: readonly [number, number];
  /** Groups 76, 77, 78 — R2004+. */
  shadePlotMode: number;
  shadePlotResolution: number;
  shadePlotDpi: number;
  /* ---- the layout's own ---- */
  /** Group 1 — the tab's name. A `TV`, and the LAST string. */
  name: string;
  /** Group 71. */
  tabOrder: number;
  /** Group 70. */
  flags: number;
  ucsOrigin: readonly [number, number, number];
  /** Groups 10, 11 — ⚠ `RD`s, and in the drawing's own units. */
  limitsMin: readonly [number, number];
  limitsMax: readonly [number, number];
  insertionBase: readonly [number, number, number];
  ucsXAxis: readonly [number, number, number];
  ucsYAxis: readonly [number, number, number];
  elevation: number;
  orthoViewType: number;
  extentsMin: readonly [number, number, number];
  extentsMax: readonly [number, number, number];
}

/** §20.4.84's handle stream after the owner, reactors and extension dictionary. */
export interface DwgLayoutRefs {
  /** R2004+, hard pointer. */
  plotView: DwgRawRef;
  /** R2007+, soft pointer. */
  visualStyle: DwgRawRef;
  /** Group 330 — the `*Model_Space` or `*Paper_Space` BLOCK_HEADER. */
  paperSpaceBlock: DwgRawRef;
  /** Group 331. */
  lastActiveViewport: DwgRawRef;
  /** Group 346. */
  baseUcs: DwgRawRef;
  /** Group 345. */
  namedUcs: DwgRawRef;
  /** R2004+ — as many as the `BL` count says. */
  viewports: readonly DwgRawRef[];
}

/** Everything a LAYOUT holds after the object head. */
export interface DwgLayoutRecord {
  /** The R2013+ data-storage bit — see the module header. */
  hasDsData: boolean;
  body: DwgLayoutBody;
  refs: DwgLayoutRefs;
}

/** The five `TV`s, in the order the string stream holds them. */
export function dwgLayoutStrings(body: DwgLayoutBody): string[] {
  return [body.pageSetupName, body.printerConfig, body.paperSize, body.styleSheet, body.name];
}

/**
 * Writes §20.4.84's fields after the object head — the data stream — and
 * returns the strings, in stream order. ⚠ R2007+ only: every `TV` is in the
 * string stream, so no string is written here.
 */
export function writeDwgLayoutBody(w: DwgBitWriter, body: DwgLayoutBody, viewportCount: number): string[] {
  w.bs(body.plotFlags);
  for (const m of body.margins) w.bd(m);
  w.bd(body.paperWidth);
  w.bd(body.paperHeight);
  w.bd2(body.plotOrigin);
  w.bs(body.paperUnits);
  w.bs(body.plotRotation);
  w.bs(body.plotType);
  w.bd2(body.windowMin);
  w.bd2(body.windowMax);
  w.bd(body.realWorldUnits);
  w.bd(body.drawingUnits);
  w.bs(body.scaleType);
  w.bd(body.scaleFactor);
  w.bd2(body.paperImageOrigin);
  w.bs(body.shadePlotMode);
  w.bs(body.shadePlotResolution);
  w.bs(body.shadePlotDpi);
  w.bl(body.tabOrder);
  w.bs(body.flags);
  w.bd3(body.ucsOrigin);
  w.rd2(body.limitsMin);
  w.rd2(body.limitsMax);
  w.bd3(body.insertionBase);
  w.bd3(body.ucsXAxis);
  w.bd3(body.ucsYAxis);
  w.bd(body.elevation);
  w.bs(body.orthoViewType);
  w.bd3(body.extentsMin);
  w.bd3(body.extentsMax);
  // ⚠⚠ A `BL` — see the module header.
  w.bl(viewportCount);
  return dwgLayoutStrings(body);
}

/**
 * Reads one LAYOUT whole — every field this module writes, from the object's
 * bytes. Null when it is not an R2007+ LAYOUT, or when the read does not land
 * exactly on the string stream (the completeness boundary every field is held
 * to).
 *
 * @param typeCode §20.3's fixed `0x52` from R2004 on.
 */
export function readDwgLayoutRecord(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
  typeCode = 0x52,
): (DwgLayoutRecord & { handle: number; reactors: number; xdicMissing: boolean }) | null {
  const v = dwgFormat(fmt);
  if (!v.r2007) return null;
  const bits = new DwgBits(data);
  const head = readDwgObjectHead(bits, fmt);
  if (!head || head.type !== typeCode) return null;
  const self = bits.handle();
  if (self.code !== 0) return null;
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    if (length < 0 || length > 1 << 20) return null;
    bits.handle();
    for (let k = 0; k < length; k++) bits.rc();
  }
  const reactors = bits.bl();
  if (reactors < 0 || reactors > 1 << 16) return null;
  const xdicMissing = bits.b() === 1;
  const hasDsData = r2013Plus ? bits.b() === 1 : false;

  const plotFlags = bits.bs();
  const margins = [bits.bd(), bits.bd(), bits.bd(), bits.bd()] as const;
  const paperWidth = bits.bd();
  const paperHeight = bits.bd();
  const plotOrigin = bits.bd2();
  const paperUnits = bits.bs();
  const plotRotation = bits.bs();
  const plotType = bits.bs();
  const windowMin = bits.bd2();
  const windowMax = bits.bd2();
  const realWorldUnits = bits.bd();
  const drawingUnits = bits.bd();
  const scaleType = bits.bs();
  const scaleFactor = bits.bd();
  const paperImageOrigin = bits.bd2();
  const shadePlotMode = bits.bs();
  const shadePlotResolution = bits.bs();
  const shadePlotDpi = bits.bs();
  const tabOrder = bits.bl();
  const flags = bits.bs();
  const ucsOrigin = bits.bd3();
  const limitsMin = bits.rd2();
  const limitsMax = bits.rd2();
  const insertionBase = bits.bd3();
  const ucsXAxis = bits.bd3();
  const ucsYAxis = bits.bd3();
  const elevation = bits.bd();
  const orthoViewType = bits.bs();
  const extentsMin = bits.bd3();
  const extentsMax = bits.bd3();
  const viewportCount = bits.bl();
  if (viewportCount < 0 || viewportCount > 1 << 16) return null;

  const span = readDwgStringStreamSpan(data, fmt);
  if (!span || span.bits.position !== bits.position) return null;
  const strings: string[] = [];
  while (span.bits.position < span.end && strings.length < 5) strings.push(span.bits.tu());
  if (strings.length !== 5 || span.bits.position !== span.end) return null;
  const [pageSetupName, printerConfig, paperSize, styleSheet, name] = strings as [string, string, string, string, string];

  const hb = new DwgBits(data);
  hb.position = head.handlesAt;
  const next = (): DwgRawRef => {
    const r = hb.handle();
    return ref(r.code, r.value);
  };
  next(); // owner
  for (let i = 0; i < reactors; i++) next();
  if (!xdicMissing) next();
  const plotView = next();
  const visualStyle = next();
  const paperSpaceBlock = next();
  const lastActiveViewport = next();
  const baseUcs = next();
  const namedUcs = next();
  const viewports: DwgRawRef[] = [];
  for (let i = 0; i < viewportCount; i++) viewports.push(next());
  if (hb.exhausted || head.objectEnd - hb.position >= 8) return null;

  return {
    handle: self.value,
    reactors,
    xdicMissing,
    hasDsData,
    body: {
      pageSetupName,
      printerConfig,
      plotFlags,
      margins,
      paperWidth,
      paperHeight,
      paperSize,
      plotOrigin,
      paperUnits,
      plotRotation,
      plotType,
      windowMin,
      windowMax,
      realWorldUnits,
      drawingUnits,
      styleSheet,
      scaleType,
      scaleFactor,
      paperImageOrigin,
      shadePlotMode,
      shadePlotResolution,
      shadePlotDpi,
      name,
      tabOrder,
      flags,
      ucsOrigin,
      limitsMin,
      limitsMax,
      insertionBase,
      ucsXAxis,
      ucsYAxis,
      elevation,
      orthoViewType,
      extentsMin,
      extentsMax,
    },
    refs: { plotView, visualStyle, paperSpaceBlock, lastActiveViewport, baseUcs, namedUcs, viewports },
  };
}

/* ------------------------------------------------------------------ *
 * VIEWPORT
 * ------------------------------------------------------------------ */

/**
 * §20.4.38's group 90 — the status bits, as the format documents them.
 *
 * ⚠ Measured: every one of the ten VIEWPORTs in the corpus carries
 * `0x8000 | 0x80000 | 0x20` (`ALWAYS`, `ADAPTIVE_GRID`, `UCS_ICON`), and the
 * five paper spaces' own views add `0x40000` (`GRID_BEYOND_LIMITS`).
 * ⛔ `LOCKED` and `OFF` are set on NONE of them, so their values are the
 * format's documentation (the DXF reference's group 90, which `dxfImport.ts`
 * already reads `LOCKED` from) and not a measurement.
 */
export const DWG_VIEWPORT_STATUS = {
  UCS_ICON: 0x20,
  LOCKED: 0x4000,
  ALWAYS: 0x8000,
  OFF: 0x20000,
  GRID_BEYOND_LIMITS: 0x40000,
  ADAPTIVE_GRID: 0x80000,
} as const;

/** §2.11's `CMC` as R2004+ stores it: an index, an RGB word, and a flag byte. */
export interface DwgCmc {
  index: number;
  rgb: number;
  /** ⚠ 0 on every viewport measured; 1 and 2 add a name and a book, refused here. */
  flags: number;
}

/** §20.4.38's own fields, in file order — R2007+ (every `R2000+`/`R2004+`/`R2007+` row present). */
export interface DwgViewportBody {
  center: readonly [number, number, number];
  width: number;
  height: number;
  viewTarget: readonly [number, number, number];
  viewDirection: readonly [number, number, number];
  twistAngle: number;
  viewHeight: number;
  lensLength: number;
  frontClip: number;
  backClip: number;
  snapAngle: number;
  /** ⚠ `RD`s. */
  viewCenter: readonly [number, number];
  snapBase: readonly [number, number];
  snapSpacing: readonly [number, number];
  gridSpacing: readonly [number, number];
  circleZoom: number;
  gridMajor: number;
  /** How many frozen-layer handles follow in the handle stream. */
  frozenLayerCount: number;
  statusFlags: number;
  /** A `TV` — the stream's only string. */
  styleSheet: string;
  renderMode: number;
  ucsAtOrigin: boolean;
  ucsPerViewport: boolean;
  ucsOrigin: readonly [number, number, number];
  ucsXAxis: readonly [number, number, number];
  ucsYAxis: readonly [number, number, number];
  ucsElevation: number;
  ucsOrthoViewType: number;
  shadePlotMode: number;
  useDefaultLights: boolean;
  defaultLightingType: number;
  brightness: number;
  contrast: number;
  ambientColor: DwgCmc;
}

/** The references §20.4.38 appends after §20.4.2's common ones, in order. */
export interface DwgViewportRefs {
  frozenLayers: readonly DwgRawRef[];
  clipBoundary: DwgRawRef;
  namedUcs: DwgRawRef;
  baseUcs: DwgRawRef;
  background: DwgRawRef;
  visualStyle: DwgRawRef;
  shadePlot: DwgRawRef;
  sun: DwgRawRef;
}

/** {@link DwgViewportRefs} as the flat list the entity's handle stream ends with. */
export function dwgViewportTail(refs: DwgViewportRefs): DwgRawRef[] {
  return [
    ...refs.frozenLayers,
    refs.clipBoundary,
    refs.namedUcs,
    refs.baseUcs,
    refs.background,
    refs.visualStyle,
    refs.shadePlot,
    refs.sun,
  ];
}

/**
 * Writes §20.4.38's fields after the common entity data and returns the
 * strings. ⛔ Refuses a `CMC` with a name or a book: its strings would go in
 * the string stream between fields this writer has never seen ordered.
 */
export function writeDwgViewportBody(w: DwgBitWriter, body: DwgViewportBody): string[] {
  if (body.ambientColor.flags !== 0) {
    throw new Error(`a viewport ambient color with flags ${body.ambientColor.flags} names a color book — not measured`);
  }
  w.bd3(body.center);
  w.bd(body.width);
  w.bd(body.height);
  w.bd3(body.viewTarget);
  w.bd3(body.viewDirection);
  w.bd(body.twistAngle);
  w.bd(body.viewHeight);
  w.bd(body.lensLength);
  w.bd(body.frontClip);
  w.bd(body.backClip);
  w.bd(body.snapAngle);
  w.rd2(body.viewCenter);
  w.rd2(body.snapBase);
  w.rd2(body.snapSpacing);
  w.rd2(body.gridSpacing);
  w.bs(body.circleZoom);
  w.bs(body.gridMajor);
  w.bl(body.frozenLayerCount);
  w.bl(body.statusFlags);
  w.rc(body.renderMode);
  w.b(body.ucsAtOrigin ? 1 : 0);
  w.b(body.ucsPerViewport ? 1 : 0);
  w.bd3(body.ucsOrigin);
  w.bd3(body.ucsXAxis);
  w.bd3(body.ucsYAxis);
  w.bd(body.ucsElevation);
  w.bs(body.ucsOrthoViewType);
  w.bs(body.shadePlotMode);
  w.b(body.useDefaultLights ? 1 : 0);
  w.rc(body.defaultLightingType);
  w.bd(body.brightness);
  w.bd(body.contrast);
  w.bs(body.ambientColor.index);
  w.bl(body.ambientColor.rgb);
  w.rc(body.ambientColor.flags);
  return [body.styleSheet];
}

/**
 * Reads §20.4.38's fields from `bits`, which must stand just past the common
 * entity data (`readDwgCommonEntity`). R2007+ only.
 */
export function readDwgViewportBody(bits: DwgBits, data: Uint8Array, fmt: DwgFormatArg): DwgViewportBody | null {
  if (!dwgFormat(fmt).r2007) return null;
  const center = bits.bd3();
  const width = bits.bd();
  const height = bits.bd();
  const viewTarget = bits.bd3();
  const viewDirection = bits.bd3();
  const twistAngle = bits.bd();
  const viewHeight = bits.bd();
  const lensLength = bits.bd();
  const frontClip = bits.bd();
  const backClip = bits.bd();
  const snapAngle = bits.bd();
  const viewCenter = bits.rd2();
  const snapBase = bits.rd2();
  const snapSpacing = bits.rd2();
  const gridSpacing = bits.rd2();
  const circleZoom = bits.bs();
  const gridMajor = bits.bs();
  const frozenLayerCount = bits.bl();
  if (frozenLayerCount < 0 || frozenLayerCount > 1 << 20) return null;
  const statusFlags = bits.bl();
  const renderMode = bits.rc();
  const ucsAtOrigin = bits.b() === 1;
  const ucsPerViewport = bits.b() === 1;
  const ucsOrigin = bits.bd3();
  const ucsXAxis = bits.bd3();
  const ucsYAxis = bits.bd3();
  const ucsElevation = bits.bd();
  const ucsOrthoViewType = bits.bs();
  const shadePlotMode = bits.bs();
  const useDefaultLights = bits.b() === 1;
  const defaultLightingType = bits.rc();
  const brightness = bits.bd();
  const contrast = bits.bd();
  const ambientColor = bits.cmc();
  if (ambientColor.flags !== 0) return null;
  const span = readDwgStringStreamSpan(data, fmt);
  if (!span || span.bits.position !== bits.position) return null;
  const styleSheet = span.bits.tu();
  if (span.bits.position !== span.end) return null;
  return {
    center,
    width,
    height,
    viewTarget,
    viewDirection,
    twistAngle,
    viewHeight,
    lensLength,
    frontClip,
    backClip,
    snapAngle,
    viewCenter,
    snapBase,
    snapSpacing,
    gridSpacing,
    circleZoom,
    gridMajor,
    frozenLayerCount,
    statusFlags,
    styleSheet,
    renderMode,
    ucsAtOrigin,
    ucsPerViewport,
    ucsOrigin,
    ucsXAxis,
    ucsYAxis,
    ucsElevation,
    ucsOrthoViewType,
    shadePlotMode,
    useDefaultLights,
    defaultLightingType,
    brightness,
    contrast,
    ambientColor,
  };
}
