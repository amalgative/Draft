import { t, tPlural, type Params } from "../../i18n/t";
import { AddEntitiesCommand } from "../../engine/commands/entityCommands";
import { threeDmBaseUnit, type ThreeDmImportResult, type ThreeDmUnits } from "../../io/threeDmImport";
import { unitName } from "../../engine/units/units";
import type { BrepRefusal } from "../../io/threeDmBrep";
import type { StringKey } from "../../i18n/catalog";
import type { CommandContext } from "../types";

/**
 * What IMPORT does with a read `.3dm` — moved out of `importFormats.ts`'s row.
 *
 * ⚠⚠ **Moved so a test can reach it.** The row it came from runs only on the
 * desktop (`hasTauri()`), so every line of it ran in NEITHER harness — and the
 * material table is exactly the kind of thing a reader can produce perfectly
 * while the merge never hands it to the drawing. `threeDmMaterials.test.ts`
 * drives this function with the reader's real output.
 *
 * Returns whether anything landed.
 */
export function mergeThreeDm(ctx: CommandContext, result: ThreeDmImportResult): boolean {
  if (result.skipped.get("file")) {
    // ⚠ `sniff` already told the drafter what the bytes are if they used
    // OPEN; this is the case where the file IS a `.3dm` by name and header
    // and openNURBS still would not read it.
    ctx.echo(t("fileImport.refuse.notThreeDm"), "error");
    return false;
  }
  /**
   * ⛔⛔ **THE CENSUS IS REPORTED HERE TOO, AND USED NOT TO BE.**
   *
   * ⚠⚠ **The reader knows what it refused and said so ONLY when it also
   * SUCCEEDED.** This branch returned before the `unsupported` channel below,
   * so a model made entirely of things Draft cannot map produced *"contained
   * no geometry Draft can read"* — **while the count and the 3DM authoring
   * application's own type name for every one of them sat unused two lines
   * away.**
   *
   * ⛔ *The information exists, the channel exists, and it was withheld in
   * exactly the case where the drafter most needs it* — when the canvas is
   * empty and the only question is WHY. `v7_my_brep.3dm` could have said
   * **"Not imported: Brep (1)"** and said the model has nothing readable.
   *
   * ⚠ Found by driving. **Four import paths had this identical shape** — this
   * one, SVG below, and both `mergeImport` doors — so it is fixed as a family
   * rather than where it was noticed.
   *
   * ⚠⚠ **And the MATERIALS are named here for the same reason.** An import
   * that lands nothing lands no material either — the table travels with the
   * import, like the layers do — so a model of nothing but refused objects
   * says it left its materials behind rather than being silent about them.
   * `Material` is the 3DM format's word, as `Brep` is.
   *
   * ⚠ The example here used to be `v6_rhino_logo.3dm` — six Breps, six
   * materials, all refused. Its Breps arrive now, so it no longer reaches this
   * branch; the rule stands for any model that does.
   */
  if (!result.entities.length) {
    ctx.echo(t("fileImport.refuse.threeDmEmpty"), "error");
    // ⚠ The census rule, for the records that were MALFORMED as well — a model
    // whose only mesh names vertices it does not have says so, not only that
    // nothing came.
    for (const [what, count] of result.skipped) {
      ctx.echo(t("fileImport.echo.skipped", { what, count }), "error");
    }
    for (const [what, count] of result.unsupported) {
      ctx.echo(t("fileImport.echo.notImported", { what, count }), "error");
    }
    // ⚠ The census rule above, applied to the bodies too: a model of nothing
    // but refused Breps says WHY each was refused, not only that nothing came.
    echoRefusedBodies(ctx, result);
    if (result.materials.length) {
      ctx.echo(
        t("fileImport.echo.notImported", { what: "Material", count: result.materials.length }),
        "error",
      );
    }
    return false;
  }
  /**
   * Layers FIRST, so an entity naming one finds it — the SVG row's rule and
   * §7.1's convention: the name is the id.
   *
   * ⛔ **The reader's WHOLE layer, not `makeLayer(name)`.** Until 0.6.7 this
   * built each from its name alone, so every layer of every model arrived
   * white, on and unlocked — a layer hidden in the 3DM authoring application
   * drew here and plotted. ⚠ A layer the drawing already has keeps its own
   * settings, as a DXF import leaves an existing layer alone.
   */
  for (const layer of result.layers) {
    if (!ctx.drawing.layer(layer.id)) ctx.drawing.addLayer({ ...layer });
  }
  /**
   * The material table, BEFORE the entities, for the layers' reason: an entity
   * names one by id. ⚠ Outside the undo step, exactly as the layers above are
   * — undoing the import removes the objects and leaves the definitions, which
   * is what undoing a DXF import does with its layers and blocks too.
   */
  for (const m of result.materials) ctx.drawing.setMaterial(m);
  // ⛔ A7's receipt, before the count — the STEP row's order. See `unitReceipt`.
  ctx.echo(t(...unitReceiptKey(result.units)), "info");
  ctx.history.execute(
    new AddEntitiesCommand(ctx.drawing, result.entities, t("fileImport.use.threeDmLabel")),
  );
  ctx.echo(
    tPlural("fileImport.echo.threeDmImported", result.entities.length, {
      layers: result.layers.length
        ? t("fileImport.echo.threeDmOnLayers", {
            layers: tPlural("count.layers", result.layers.length),
          })
        : "",
    }),
  );
  if (result.materials.length) {
    ctx.echo(tPlural("fileImport.echo.threeDmMaterials", result.materials.length));
  }
  /**
   * ⛔ The BODIES — every one of which was refused until 2026-09-23.
   *
   * ⚠⚠ `threeDmBodies` is a RECEIPT, always and at `info`, on the STEP row's
   * ruling beside `stepSurfacesKept`: a fact stated every time is not a warning
   * worn out, and a conditional sentence would make its own absence mean
   * something. What follows it says WHICH triangles are drawn and what the
   * import changed; each fires only when true.
   */
  const b = result.breps;
  if (b.placed) {
    ctx.echo(tPlural("fileImport.echo.threeDmBodies", b.placed), "info");
    if (b.fromFileMesh) {
      ctx.echo(
        tPlural("fileImport.echo.threeDmFileMesh", b.fromFileMesh, {
          // ⚠ Two significant figures and a POINT in every language —
          // `numbersAndDates.test.ts`: a decimal comma is a coordinate here.
          deviation: String(Number(b.fileMeshDeviation.toPrecision(2))),
        }),
        "info",
      );
    }
    if (b.turnedOutward) ctx.echo(tPlural("fileImport.echo.threeDmTurnedOutward", b.turnedOutward), "info");
    if (b.facesOverTolerance) {
      ctx.echo(tPlural("fileImport.echo.threeDmCoarse", b.facesOverTolerance), "error");
    }
    if (b.planFromEdges) ctx.echo(tPlural("fileImport.echo.threeDmPlanFromEdges", b.planFromEdges), "error");
  }
  /**
   * ⛔ The MESHES — every one refused until 2026-09-23, including every solid
   * `3DMOUT` had written (D5). A receipt, always and at `info`, for the bodies'
   * reason: it says the triangles ARE the geometry, which is the distinction
   * from a Brep's receipt above and the one a drafter acts on.
   *
   * ⚠ The open-edge sentence is STL's and OBJ's own (`fileImport.lost.
   * meshOpenEdges`): the same weld decided it, so the same words say it.
   */
  const m = result.meshes;
  if (m.placed) {
    ctx.echo(
      tPlural("fileImport.echo.threeDmMeshes", m.placed, {
        triangles: tPlural("count.triangles", m.triangles),
      }),
      "info",
    );
    if (m.openEdges) ctx.echo(tPlural("fileImport.lost.meshOpenEdges", m.openEdges), "error");
    if (m.extras) ctx.echo(tPlural("fileImport.echo.threeDmMeshExtras", m.extras), "error");
  }
  /**
   * ⚠ The three channels in `mergeImport.ts`'s order — skipped, then
   * approximated, then unsupported — because the two readers report the same
   * channels and should read the same way.
   */
  for (const [what, count] of result.skipped) {
    ctx.echo(t("fileImport.echo.skipped", { what, count }), "error");
  }
  if (result.approximated) {
    ctx.echo(tPlural("fileImport.echo.threeDmFlattened", result.approximated));
  }
  /**
   * ⚠ What the material table carried that Draft's model does not. Each
   * sentence says what the drafter HAS as well as what is missing: the basic
   * fields of a render-linked material ARE kept, and saying only "not read"
   * would read as the whole material gone.
   */
  for (const [reason, count] of result.materialLosses) {
    const key = MATERIAL_LOSS[reason];
    if (key) ctx.echo(tPlural(key, count), "error");
  }
  /**
   * What the layer table carried that a Draft layer cannot hold. ⚠ The
   * linetype sentence is DXF's own: the same loss, counted the same way.
   */
  for (const [reason, count] of result.layerLosses) {
    const key = LAYER_LOSS[reason];
    if (key) ctx.echo(tPlural(key, count), "error");
  }
  if (result.linetypeUndefined) {
    ctx.echo(tPlural("fileImport.echo.linetypeUndefined", result.linetypeUndefined));
  }
  /**
   * ⚠⚠ **The 3DM authoring application's OWN type names, not a translation
   * of them.** A model reports `Not imported: Brep (412).` — the word the
   * drafter has in front of them in that application, rather than ours for the
   * same thing.
   */
  for (const [what, count] of result.unsupported) {
    ctx.echo(t("fileImport.echo.notImported", { what, count }), "error");
  }
  echoRefusedBodies(ctx, result);
  return true;
}

/**
 * ⛔ **What the model was drawn in, and what it became — `threeDmImport.ts`'s
 * A7, stated on EVERY import that lands anything.**
 *
 * ⚠⚠ Always, and `info`, on the STEP row's ruling (`importFormats.ts`): a
 * sentence that appeared only when the units differed would make its absence
 * mean "nothing happened" — which is exactly the case where a drafter needs to
 * know whether a conversion ran. ⚠ NOT said when nothing landed: nothing was
 * converted, and "Draft has converted it" would be false.
 *
 * ⚠ Which sentence is decided by the SAME fields the reader converted with, so
 * the receipt cannot describe a conversion other than the one applied.
 */
export function unitReceipt(u: ThreeDmUnits): string {
  return t(...unitReceiptKey(u));
}

/**
 * The receipt as a key and its values — what the merge echoes through `t(`
 * directly, so `echoInventory.test.ts` sees a keyed echo rather than a
 * string of unknown origin.
 */
function unitReceiptKey(u: ThreeDmUnits): [StringKey, Params?] {
  if (u.converted) {
    const fileUnit = threeDmBaseUnit(u.file);
    const drawingUnit = unitName(u.drawingUnit);
    /**
     * ⛔ **A factor of 1 is not a conversion.** A millimetre model in a
     * millimetre drawing was told *"Draft has converted it to millimeters"* —
     * describing work that did not happen (the 0.6.4 drive test). ⚠ Exact
     * equality is right: both figures are DEFINITIONS (`MM_PER_UNIT`), and the
     * same unit divided by itself is exactly 1.
     */
    if (fileUnit && u.factor === 1) {
      return ["fileImport.echo.threeDmUnitSame", { fileUnit: unitName(fileUnit) }];
    }
    return fileUnit
      ? ["fileImport.echo.threeDmUnit", { fileUnit: unitName(fileUnit), drawingUnit }]
      : [
          "fileImport.echo.threeDmUnitFactor",
          {
            // ⚠ A POINT in every language, as `threeDmFileMesh`'s deviation is.
            factor: String(Number(u.mmPerUnit!.toPrecision(12))),
            drawingUnit,
          },
        ];
  }
  if (u.mmPerUnit !== null) return ["fileImport.echo.threeDmUnitKept"];
  if (u.file === "CustomUnits") return ["fileImport.echo.threeDmUnitCustom"];
  return ["fileImport.echo.threeDmUnitUnknown"];
}

/**
 * Each body the reader refused, by the 3DM format's own type name AND the reason —
 * the `unsupported` channel's frame with the cause added, because "Not imported:
 * Brep (3)" alone was the whole of what a drafter was told for every Brep in every
 * model before 2026-09-23, and a reason is what they can act on.
 */
function echoRefusedBodies(ctx: CommandContext, result: ThreeDmImportResult): void {
  for (const [reason, byType] of result.breps.refused) {
    for (const [what, count] of byType) {
      ctx.echo(t(BODY_REFUSAL[reason], { what, count }), "error");
    }
  }
}

/** Written out, for `MATERIAL_LOSS`'s reason: every key quoted somewhere under `src/`. */
const BODY_REFUSAL: Readonly<Record<BrepRefusal, StringKey>> = {
  pole: "fileImport.echo.threeDmBrepPole",
  trim: "fileImport.echo.threeDmBrepTrim",
  surface: "fileImport.echo.threeDmBrepSurface",
  mesh: "fileImport.echo.threeDmBrepMesh",
};

/** `MATERIAL_LOSS`'s shape and reason, for `ThreeDmImportResult.layerLosses`. */
const LAYER_LOSS: Readonly<Record<string, string>> = {
  plotColor: "fileImport.echo.threeDmLayerPlotColor",
};

/**
 * Each reason code `threeDmImport.ts` counts in `materialLosses`, as the BASE
 * of a plural pair (`.one` / `.other`) — which is why it is a string and not a
 * `StringKey`: `tPlural` takes the base.
 *
 * ⚠ Written out literally rather than built from the code, for `saveFormats.ts`'s
 * `THREE_DM_LOSS` reason: `i18n.test.ts` requires every key quoted somewhere
 * under `src/`.
 */
const MATERIAL_LOSS: Readonly<Record<string, string>> = {
  renderContent: "fileImport.echo.threeDmMaterialRenderContent",
  layerMaterialMissing: "fileImport.echo.threeDmLayerMaterialMissing",
  objectDefaultMaterial: "fileImport.echo.threeDmObjectDefaultMaterial",
  textureMapping: "fileImport.echo.threeDmTextureMapping",
};
