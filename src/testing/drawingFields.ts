import { createDrawing, type Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type Entity } from "../engine/scene/entity";
import { makeBlockRefFields } from "../engine/scene/block";
import { Layout, MODEL_SPACE, PAPER_SIZES } from "../engine/scene/layout";
import { EntitySpace } from "../engine/scene/entitySpace";
import { StyleTable } from "../engine/scene/styleTable";
import { BlockTable } from "../engine/scene/blockTable";
import { UcsState, WORLD_UCS } from "../engine/scene/ucs";
import { ViewState } from "../engine/scene/namedView";
import { PRESET_VIEWS } from "../engine/render3d/views";
import { pt } from "../engine/geometry/vec";
import { History } from "../engine/commands/history";
import { AddMaterialCommand, UpdateMaterialCommand } from "../engine/commands/materialCommands";
import { newMaterial } from "../engine/scene/materialEdit";

/**
 * **A drawing with every carried field populated, and a way to compare two
 * drawings field by field** -- moved here from `openCarriesEveryField.test.ts`
 * so that the other door that turns a file back into a live drawing, a crash
 * RESTORE (spec.md 13.3, `recovery/recoveryLifecycle.test.ts`), is measured
 * with the same fixture rather than a second one that could fall behind it.
 *
 * The CLASSIFICATION -- which fields are carried -- stays in that test file,
 * and the restore test reads it from there. One list.
 *
 * Test support only: nothing outside a test imports this.
 */

/**
 * A field's value as something `toEqual` can compare — **by what it HOLDS**,
 * because the containers carry closures and spatial indexes that differ between
 * any two instances holding the same drawing.
 *
 * ⚠ An unknown class THROWS rather than being compared structurally: a new
 * container type added to `Drawing` should arrive here as a question, not as a
 * comparison of its internals that passes or fails for the wrong reason.
 */
export function observe(v: unknown): unknown {
  if (v instanceof EntitySpace) return v.ordered();
  if (v instanceof Layout) {
    return {
      id: v.id,
      name: v.name,
      paper: v.paper,
      plotStyleTable: v.plotStyleTable,
      pageSetup: v.pageSetup,
      settings: v.settings,
      entities: v.space.ordered(),
    };
  }
  if (v instanceof StyleTable || v instanceof BlockTable) return observe(v.all());
  if (v instanceof UcsState || v instanceof ViewState) return observe(v.snapshot());
  if (v instanceof Map) return [...v.entries()].map(([k, x]) => [k, observe(x)]);
  if (Array.isArray(v)) return v.map(observe);
  if (v !== null && typeof v === "object") {
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) {
      throw new Error(`observe() cannot read a ${(v as object).constructor.name} — teach it`);
    }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, observe(x)]));
  }
  return v;
}

export const field = (d: Drawing, k: string): unknown => (d as unknown as Record<string, unknown>)[k];

/**
 * A drawing with something in EVERY carried field — and the check below that it
 * does is what keeps this fixture from becoming the thing that let images
 * through.
 *
 * ⚠⚠ **And something in every OPTIONAL SUB-field too** (2026-09-23): the
 * deep compare in `openCarriesEveryField.test.ts` sees exactly as far as this
 * fixture reaches, and a table populated only with its required fields proves
 * nothing about the rest. A new optional field on a carried type belongs here.
 */
/** The id of `populated()`'s panel-made material — named by the `walls` layer too. */
export const BRICK_ID = "5b0c2f0e-8d1a-4f6e-9a2b-3c4d5e6f7a81";

export function populated(): Drawing {
  const d = createDrawing();
  d.name = "Clinic";
  d.setAuthorTag("k7");
  d.restoreHandles(41);

  d.setLayers([
    ...d.layers(),
    {
      id: "walls",
      name: "Walls",
      color: "#ff0000",
      lineweight: 0.35,
      linetype: "Continuous",
      on: true,
      frozen: false,
      locked: false,
      plot: true,
      // ⚠ The four OPTIONAL layer fields — the ones `LayerRow` names one by
      // one, and the ones the cross-read fixture's `crossInput` adds by hand.
      // Same values, so a regeneration is unchanged by this.
      transparency: 0.5,
      plotStyle: "Screened",
      parent: "0",
      // ⚠ The Brick material made below, by the id it is made with — a layer
      // naming a material the table holds, as an import or the panel leaves it.
      material: BRICK_ID,
    },
  ]);
  d.setActiveLayer("walls");
  d.add(makeLine("m1", pt(0, 0), pt(10, 0), "0"));

  d.setTextStyles([
    ...d.textStyles(),
    { ...d.textStyles()[0]!, id: "Notes", name: "Notes", underline: true, bold: true, widthFactor: 0.8 },
  ]);
  d.setDimStyles([...d.dimStyles(), { ...d.dimStyles()[0]!, id: "Arch", name: "Arch" }]);
  const std = d.tableStyles()[0]!;
  d.setTableStyles([
    ...d.tableStyles(),
    { ...std, id: "Sched", name: "Sched", data: { ...std.data, height: 0.3, hAlign: "right", marginX: 0.1 } },
  ]);
  d.setPatternDefinitions([
    {
      name: "BRICKY",
      description: "test",
      lines: [
        { angle: 0, origin: pt(0, 0), deltaX: 0, deltaY: 1, dashes: [] },
        { angle: 90, origin: pt(0.5, 0.25), deltaX: 0.5, deltaY: 1, dashes: [0.5, -0.25] },
      ],
    },
  ]);
  d.setPlotStyleTables([
    {
      name: "mono",
      default: { name: "Normal", color: "#000000" },
      styles: [
        { name: "Screened", color: "#808080", screening: 50, lineweight: 0.25, linetype: "Dashed", plot: true },
      ],
    },
    /**
     * ⚠ A COLOUR-DEPENDENT table (added 2026-10-06), with a pen carrying EVERY
     * optional override and the table's own description — `ColorPenRow` names
     * them one by one, and a pen holding only its index proves nothing.
     */
    {
      kind: "color",
      name: "office.ctb",
      description: "Office pens",
      pens: [
        { aci: 1, color: "#000000", screening: 60, lineweight: 0.5, linetype: "Hidden", plot: true },
        { aci: 8, plot: false },
      ],
    },
  ]);
  // ⚠ The drawing's DEFAULT pen table — a carried field of its own.
  d.setDefaultPlotStyleTable("office.ctb");
  /**
   * ⚠ Every OPTIONAL answer a setup can carry — `placement`, `scaleLineweights`,
   * `window` and `stamp` — because `PlotSettingsRow` names them one by one and a
   * setup holding only the required five proves nothing about the rest.
   */
  d.savePageSetup({
    name: "Issue set",
    paperIs: "sheet",
    paperName: "ARCH-D",
    scaleMode: { kind: "custom", factor: 0.02 },
    areaId: "window",
    monochrome: true,
    placement: { centered: false, offsetX: 1.5, offsetY: 0.75 },
    scaleLineweights: true,
    window: { minX: 1, minY: 2, maxX: 30, maxY: 20 },
    // ⚠ EVERY sub-field of `PlotStamp` (ten), each off its default, because
    // the reader names them one by one too: one it forgets is stripped on OPEN,
    // and a stamp holding only some proves nothing about the rest.
    stamp: {
      enabled: true,
      drawingName: true,
      layoutName: true,
      date: true,
      login: true,
      paperSize: true,
      plotScale: true,
      corner: "top-right",
      height: 0.2,
      margin: 0.5,
    },
    /**
     * ⚠ EVERY answer a preset gained on 2026-10-06, each off its
     * default — `PlotSettingsRow` names them one by one too — and the DEFAULT
     * flag, which `PageSetupRow` alone carries.
     */
    ink: "gray",
    lineweights: false,
    printer: "Studio-HP",
    copies: 3,
    tray: "Tray2",
    margins: { top: 0.5, right: 1.25, bottom: 0.5, left: 0.75 },
    penTable: "office.ctb",
    default: true,
  });

  // §7.5c — ONE definition, placed, and the reason this file exists.
  d.setImageDef({ id: "img1", path: "/site/photo.jpg", size: { width: 800, height: 600 }, loaded: true });
  d.add({
    id: "pic1",
    type: "image",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    definitionId: "img1",
    at: pt(0, 0),
    u: pt(40, 0),
    v: pt(0, 30),
    brightness: 50,
    contrast: 50,
    fade: 0,
    shown: true,
  } as unknown as Entity);

  const c = (v: number) => ({ r: v, g: v, b: v, a: 1 });
  d.setMaterial({
    id: "mat-red",
    name: "Red",
    diffuse: { r: 1, g: 0, b: 0, a: 1 },
    ambient: c(0.5),
    emission: c(0),
    specular: c(1),
    reflection: c(1),
    transparent: c(1),
    shine: 12.5,
    transparency: 0.1,
    reflectivity: 0.2,
    indexOfRefraction: 1.4,
    fresnelIndexOfRefraction: 1.56,
    fresnelReflections: true,
    reflectionGlossiness: 0.3,
    refractionGlossiness: 0.4,
    disableLighting: false,
    pbr: {
      baseColor: { r: 0.9, g: 0.1, b: 0.1, a: 1 },
      metallic: 0.25,
      roughness: 0.6,
      specular: 0.5,
      specularTint: 0,
      subsurface: 0,
      subsurfaceScatteringColor: c(1),
      subsurfaceScatteringRadius: 1,
      anisotropic: 0,
      anisotropicRotation: 0,
      sheen: 0,
      sheenTint: 0.5,
      clearcoat: 0.1,
      clearcoatRoughness: 0.03,
      opacity: 1,
      opacityIor: 1.5,
      opacityRoughness: 0,
      emission: c(0),
    },
    textures: [
      {
        slot: "bump",
        path: "/site/brick-bump.png",
        enabled: true,
        repeat: { u: 2, v: 3 },
        offset: { u: 0.1, v: 0.2 },
        rotation: 15,
      },
    ],
  });

  /**
   * `docs/internal/MATERIALS_SCOPE.md` §9 — a material MADE and EDITED in the Materials
   * panel, through the panel's own commands, and assigned to a solid. The deep
   * compare then asks every panel-editable field, `source: "draft"` and the
   * object's reference to survive SAVE and OPEN — from both writers.
   *
   * ⚠ Every edited value differs from `newMaterial`'s default, or a field the
   * writer dropped would come back as the default and compare equal.
   */
  const panel = new History();
  const made = newMaterial(BRICK_ID, "Material1");
  panel.execute(new AddMaterialCommand(d, made));
  panel.execute(
    new UpdateMaterialCommand(d, made.id, {
      name: "Brick",
      diffuse: { r: 0.6, g: 0.2, b: 0.1, a: 1 },
      ambient: { r: 0.1, g: 0.05, b: 0.02, a: 1 },
      specular: { r: 0.2, g: 0.2, b: 0.2, a: 1 },
      emission: { r: 0.01, g: 0, b: 0, a: 1 },
      reflection: { r: 0.3, g: 0.3, b: 0.3, a: 1 },
      transparent: { r: 0.9, g: 0.8, b: 0.7, a: 1 },
      shine: 40,
      transparency: 0.25,
      reflectivity: 0.05,
      indexOfRefraction: 1.3,
      fresnelIndexOfRefraction: 1.7,
      fresnelReflections: true,
      reflectionGlossiness: 0.6,
      refractionGlossiness: 0.7,
      disableLighting: true,
    }),
  );
  d.add({
    id: "s1",
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: pt(20, 20),
    rotation: 0,
    primitive: { kind: "box", length: 4, width: 3, height: 2 },
    material: made.id,
  } as Entity);

  d.setBlock({
    id: "Door",
    name: "Door",
    basePoint: pt(0, 0),
    entities: [makeLine("d1", pt(0, 0), pt(3, 0), "0")],
    aligns: true,
  });
  d.add({
    id: "ref1",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("Door", pt(20, 20)),
  } as Entity);
  /**
   * ⚠ A §17.6 COMPONENT with an AUTHORED list and a stored kind (`.amsys`
   * §3.1, 2026-09-23) — the block table is CARRIED, and a table is only
   * proved as far as its fixture reaches. ⚠ Not in `fixtures/amdr-cross/
   * input.json`, which is regenerated with the Rust half; the desktop writer
   * holds `blocks` in its JSON blob whole, so nothing there names a field.
   *
   * ⚠ And a FORMULA (§3.1's `formula`, stored by id) on a second parameter.
   * ⚠⚠ **Until 2026-09-23 this fixture did NOT guard `copyParamSchema`'s
   * whitelist**, and it was measured: deleting the `formula` line from the
   * writer left every `openCarriesEveryField` test green, because they
   * compared the file with the DEFAULT and the reader with the live drawing —
   * never what came back with what went in, so a sub-field the writer dropped
   * vanished from both sides. That file now compares the reopened drawing
   * with THIS one, deeply — which is why every optional sub-field below is
   * populated: a field left out here is still a field nothing compares.
   */
  d.setBlock({
    id: "Ring",
    name: "Ring",
    basePoint: pt(0, 0),
    entities: [makeLine("r1", pt(0, 0), pt(1, 0), "0")],
    graph: {
      nodes: [
        { id: "n1", type: "number", params: { value: 5 }, at: { x: 40, y: 12 } },
        { id: "n2", type: "number", params: { value: 10 } },
      ],
      wires: [],
    },
    params: { "n1.value": 5, "n2.value": 10 },
    // ⚠ Every §3.1 field on one entry or another — `range` and `visible`
    // included — because `copyParamSchema` is a WHITELIST.
    paramSchema: {
      "n1.value": { name: "Radius", kind: "length", range: { min: 1, max: 50 }, visible: true },
      "n2.value": { name: "Diameter", kind: "length", formula: "2 * n1.value", visible: false },
    },
    explicitParams: true,
    configurations: [{ name: "Small", params: { "n1.value": 2 } }],
  });
  d.setNodeGraph({ nodes: [{ id: "n1", type: "number", params: { value: 5 } }], wires: [] });

  d.currentElevation = 3;
  d.currentThickness = 2;
  d.currentColor = "#00ff00";
  d.currentLinetype = "Dashed";
  d.currentLineweight = 0.5;
  d.currentPlotStyle = "Faint";
  d.currentHatch = { patternName: "SOLID", patternScale: 2, islandMode: "outer" };
  d.currentTextStyle = { ...d.currentTextStyle, styleId: "Notes", height: 2.5 };
  d.currentDimStyle = { styleId: "Arch" };
  d.annotationScale = 1 / 48;
  d.ltscale = 2;
  d.patternUnitScale = 25.4;
  d.gridLimits = { minX: 0, minY: 0, maxX: 100, maxY: 50, on: true };
  d.gapTolerance = 0.5;
  d.hatchConstruction = true;
  d.annoAllVisible = false;

  /**
   * ⛔ The `.amsys` record (*System Definition Spec* §2) — which makes this
   * drawing a SYSTEM DEFINITION, so its file is written as version 4.
   *
   * ⚠⚠ **Every optional field of every row, AND a field this build does not
   * know at every level** (`future`, `strong`, `members`, `param`), because the
   * reader passes unknown fields through rather than stripping them — §1's
   * opacity rule — and a fixture without them could not tell a reader that
   * strips from one that keeps.
   */
  d.setSystem({
    id: "3f6c2a10-8d1e-4c55-9b2a-7e0f4a1d9c33",
    meta: { name: "Casement", category: "opaque-category", version: 3, author: "Ada", description: "Fixture", future: 1 },
    parameters: [
      {
        id: "k7-90",
        name: "Width",
        kind: "length",
        scope: "type",
        default: 900,
        range: { min: 600, max: 1200 },
        formula: "k7-91 * 2",
        role: "width",
        visible: true,
        future: { unit: "mm" },
      },
      { id: "k7-91", name: "Half", kind: "length", scope: "instance", default: 450 },
    ],
    framework: {
      reference_planes: [{ id: "k7-92", name: "Left", strong: true }],
      reference_lines: [{ name: "Axis" }],
      dimensions: [{ from: "k7-92", param: "k7-90" }],
      future: [],
    },
    nested: [{ id: "a9e1b0c4-0000-4000-8000-000000000001", version: 2 }],
    host: { kind: "opaque", depth: 2 },
    representations: [{ id: "k7-94", view_kind: "plan_cut", members: ["p1"] }],
    future: "kept",
  } as unknown as Parameters<Drawing["setSystem"]>[0]);

  // ⚠ TILTED, with a height: `normal` and `origin.z` are both OPTIONAL in the
  // file and default to the plan, so a plan UCS proves nothing about them.
  d.ucs.set({
    ...WORLD_UCS,
    name: "Site",
    origin: { x: 5, y: 5, z: 2 },
    normal: { x: 0, y: -1, z: 0 },
    angle: 0.25,
  });
  d.ucs.save("Site");
  d.views.save({
    name: "north",
    target: { x: 10, y: 20, z: 0 },
    halfHeight: 50,
    azimuth: PRESET_VIEWS.sw.azimuth,
    elevation: PRESET_VIEWS.sw.elevation,
    visualStyle: "wireframe",
    ucs: d.ucs.current,
    space: MODEL_SPACE,
  });

  const sheet = d.addLayout("Plan", PAPER_SIZES["ARCH-C"].size, "layout:7");
  sheet.plotStyleTable = "mono";
  sheet.pageSetup = "Issue set";
  // ⚠ The sheet's OWN settings too ("Apply to Layout"), carrying the optional
  // answers — they win over `pageSetup`, and are read by the same row.
  sheet.settings = {
    paperIs: "plot",
    paperName: "ARCH-C",
    scaleMode: { kind: "fit" },
    areaId: "extents",
    // ⚠ TRUE, as `withInk(…, "mono")` writes it: the file derives this from
    // `ink`, so a fixture that disagreed would compare a value no writer makes.
    monochrome: true,
    placement: { centered: false, offsetX: 0.5, offsetY: 0.5 },
    scaleLineweights: true,
    stamp: { enabled: true, layoutName: true, corner: "bottom-right" },
    // ⚠ The sheet's own answers carry the 2026-10-06 fields too — the same
    // `PlotSettingsRow` reads them — with NONE as the pen table on purpose.
    ink: "mono",
    lineweights: true,
    margins: { top: 0.25, right: 0.25, bottom: 0.25, left: 0.25 },
    penTable: "",
  };
  d.setActiveSpace(sheet.id);
  d.add(makeLine("p1", pt(1, 1), pt(2, 2), "0"));
  // ⚠ The view it reopens at — on the SHEET it is saved on, so the case that
  // proves the space travels with it is the one in the fixture. Off-centre and
  // non-round, so a writer that dropped `centre.y` cannot agree with itself.
  d.savedView = { space: sheet.id, centre: { x: 12.5, y: -7.25 }, halfHeight: 18.75 };
  // ⚠ The last model-space plot window — non-round and off the origin, for
  // the same reason as the view above.
  d.lastPlotWindow = { minX: -3.5, minY: 1.25, maxX: 40.75, maxY: 22.5 };
  d.setAiCloudConsent(true);
  d.setConstraints([
    {
      id: "gc1",
      kind: "horizontal",
      a: { entityId: "p1", part: "start" },
      b: { entityId: "p1", part: "end" },
    },
  ]);
  return d;
}
