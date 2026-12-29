import { useSettingsStore } from "../../state/settingsStore";
import { materialLossSentence } from "../../io/acadMaterial";
import { t, tPlural } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { threeDmHasSomethingToWrite } from "../../io/threeDmContent";
// ⚠ A type-only route would not do: `hasDwgContent` is called before the
// chooser, so it must be present at that moment rather than lazily imported
// with the writer inside `write`.
import { hasDwgContent } from "../../io/dwgContent";
// ⚠ Value import, not type-only, for `hasDwgContent`'s reason above: the
// refusal is asked BEFORE the chooser, so it must be present at that moment
// rather than arriving lazily with the writer inside `write`.
import { hasStepContent } from "../../io/stepContent";
import { hasMeshBodies } from "../../engine/export/meshContent";
import type { MeshExport } from "../../engine/export/mesh";
import { writeFileBytes, writeTextFile } from "../../ipc/commands";
import type { CommandContext } from "../types";
import type { Drawing } from "../../engine/scene/drawing";
import { errorText } from "../errorText";

/**
 * Every format SAVE AS can write, as DATA.
 *
 * ⚠⚠ **This exists so that adding a file type stops meaning adding a command and
 * a menu entry.** The reason given: there should be a dropdown to pick the
 * file extension, so that adding support for further file types does not mean
 * adding more menus. The chooser already takes its formats as
 * data; this is the other end of that, and the two together mean a new writer is
 * one entry in this array.
 *
 * ⚠ **The per-format commands STAY.** `DXFOUT`, `STLOUT` and `OBJOUT` are not
 * replaced by this and must not be: §11.1's rule is that every action is
 * reachable by TYPING, and "export a DXF" is an action a drafter names directly.
 * What changes is that they are no longer the ONLY door — Save As now reaches
 * the same writers. Both routes run the same function, so they cannot drift.
 *
 * ⚠ **`.amdr` is deliberately NOT here.** It is not an export: it sets
 * `filePath`, marks the drawing saved and appends §18's version log, and a
 * registry entry that only wrote bytes would look like a save and quietly stop
 * recording history. `SAVEAS` keeps its own path for the drawing's own format
 * and consults this only when the chosen extension is something else.
 */
export interface SaveFormat {
  /** What a drafter calls it, and what the dropdown shows. */
  label: string;
  /** Lower-case, no dot. */
  extension: string;
  /**
   * Write it, and REPORT — the echoes are part of the format, not decoration.
   * Returns false when nothing was written, so a caller can stay silent about
   * a success that did not happen.
   */
  write(ctx: CommandContext, path: string): Promise<boolean>;
  /**
   * Why this format cannot be written from the drawing as it stands, or null.
   *
   * ⚠⚠ **Its own member so a caller can ask BEFORE opening the save dialog.**
   * `STLOUT` refuses an empty drawing without asking where to put nothing —
   * behaviour that was correct in the second writer this file replaced, and
   * would have been lost by delegating without it. `write` asks again, so a
   * caller that forgets is still safe.
   */
  refusal?(ctx: CommandContext): string | null;
  /**
   * **The typed command that exports this format** — §11.1's rule that every
   * action is reachable by NAME.
   *
   * ⚠⚠ It lives here so `EXPORT` can derive its whole menu from this array
   * instead of keeping its own. It used to hold two hand-written lists of its
   * own — a keyword list and a keyword-to-command map — beside this one, three
   * inventories of "what Draft can write" with nothing comparing them.
   */
  command: string;
}

/** Give `path` this extension if it does not already end in one. */
function withExtension(path: string, extension: string): string {
  return new RegExp(`\\.${extension}$`, "i").test(path) ? path : `${path}.${extension}`;
}

/**
 * A mesh format's writer.
 *
 * ⚠ **The emptiness check comes FIRST, before anything is written.** An empty
 * STL is a worse answer than no file, and the existing commands already refuse
 * on those grounds — this keeps that refusal rather than reproducing half of it.
 *
 * ⛔⛔ **It takes the EXPORTER, not a closure over it, and that is the fix for a
 * real drift.** This read `meshFormat("STL", "stl", (ctx) => exportStl(ctx.drawing))`
 * while `STLOUT` called `exportStl(drawing, drawing.name)` — so Save As wrote
 * `solid amalgative` and the typed command wrote `solid basement`: **the same
 * act, two different files.** A per-format closure is a place the name can be
 * forgotten once per format. Passing the exporter itself means the name is
 * supplied HERE, once, and no call site can omit it.
 */
function meshFormat(
  label: string,
  extension: string,
  command: string,
  loadExporter: () => Promise<(drawing: Drawing) => MeshExport>,
): SaveFormat {
  // ⚠ ONE condition and ONE sentence, asked by the command before the dialog and
  // again by the writer. `hasMeshBodies` is the exporter's own selection rule,
  // not a second reading of it.
  const refusal = (ctx: CommandContext): string | null =>
    hasMeshBodies(ctx.drawing) ? null : t("export.refuse.noSolids", { format: extension.toUpperCase() });
  return {
    label,
    extension,
    command,
    refusal,
    async write(ctx, path) {
      const no = refusal(ctx);
      if (no) {
        ctx.echo(no, "error");
        return false;
      }
      // ⚠ No name is passed, deliberately: the exporter DEFAULTS to the
      // drawing's own, so there is no argument here for a future edit to forget.
      const exporter = await loadExporter();
      const { text, report } = exporter(ctx.drawing);
      try {
        await writeTextFile(withExtension(path, extension), text);
      } catch (err) {
        ctx.echo(t("export.refuse.failed", { format: extension.toUpperCase(), error: errorText(err) }), "error");
        return false;
      }
      ctx.echo(
        t("export.echo.meshWritten", {
          solids: tPlural("count.solids", report.solids),
          triangles: tPlural("count.triangles", report.triangles),
        }),
      );
      // Each loss on its own line, as DXFOUT's are: a single summary invites
      // skimming, and being read is the whole point of §13.2's rule.
      for (const note of report.degraded) ctx.echo(note, "error");
      return true;
    },
  };
}

/**
 * Each short reason `threeDmExport.ts` counts, as the sentence a drafter reads.
 *
 * ⚠⚠ **The writer counts CODES and this maps them to sentences**, which is the
 * DXF R12 block's arrangement and exists for the same reason: a geometry module
 * that built English would have to be given a language, and the losses would
 * then be untranslatable in exactly the files that travel furthest.
 *
 * ⚠ Keys are written out literally rather than built from the reason, because
 * `i18n.test.ts` requires every catalogue key to appear quoted somewhere under
 * `src/` — a key assembled as `` `export.threeDm.${reason}` `` is invisible to
 * it, and would be reported as unused right up until it was deleted.
 */
const THREE_DM_LOSS: Readonly<Record<string, StringKey>> = {
  splineFit: "export.threeDm.splineFit",
  splineNurbs: "export.threeDm.splineNurbs",
  ellipseArc: "export.threeDm.ellipseArc",
  solidMesh: "export.threeDm.solidMesh",
  surfaceMesh: "export.threeDm.surfaceMesh",
  polylineBulge: "export.threeDm.polylineBulge",
  // ⚠ Counts OBJECTS, not layers — it is the entities that were misfiled — so
  // it belongs here rather than in the table below.
  layerMissing: "export.threeDm.layerMissing",
  // ⚠ Objects again — the object was written, its material reference was not.
  materialMissing: "export.threeDm.materialMissing",
};

/**
 * The reasons whose count is a number of LAYERS.
 *
 * ⚠⚠ **A second map rather than a second placeholder, because the COUNT WORD is
 * the thing that differs.** `result.approximated` is one map of reason → number
 * and the reasons are not all about objects: three of them are about the layer
 * table. Rendering `layerFrozen` through `count.objects` would say *"2 objects"*
 * about two layers — a sentence that is grammatical, plausible and wrong, which
 * is the class this whole writer is arranged to avoid.
 *
 * ⚠ Keys written out literally for `THREE_DM_LOSS`'s reason: a key assembled
 * from the reason is invisible to `i18n.test.ts` and reported as unused.
 */
const THREE_DM_LAYER_LOSS: Readonly<Record<string, StringKey>> = {
  layerFrozen: "export.threeDm.layerFrozen",
  layerColor: "export.threeDm.layerColor",
  layerSettings: "export.threeDm.layerSettings",
  layerMaterialMissing: "export.threeDm.layerMaterialMissing",
};

/**
 * `.3dm`, the one BINARY format in this table.
 *
 * ⚠⚠ **`writeFileBytes`, not `writeTextFile`** — a `.3dm` is an openNURBS
 * archive. Handing it through the text door would UTF-8 it on the way out and
 * produce a file the 3DM authoring application cannot open, with no error
 * anywhere on this side.
 *
 * ⚠ **The loader is reached by `await import(...)` and must stay that way.**
 * `rhino3dm.wasm` is 2.66 MB; `lazyDeps.test.ts` fails if any module names the
 * loader statically. `threeDmExport` itself is imported normally — it names no
 * package, exactly as `threeDmImport` does not.
 */
const THREE_DM: SaveFormat = {
  label: "3DM",
  extension: "3dm",
  command: "file.threedmout",
  // ⚠ ONE condition, asked before the dialog and again by the writer — the
  // ordering `meshFormat` above documents, and for the same reason.
  //
  // ⚠ Objects OR materials (decided 2026-10-03, Q4): a drawing holding only a
  // material library writes that library, and says so below.
  refusal: (ctx) =>
    threeDmHasSomethingToWrite(ctx.drawing) ? null : t("export.refuse.noThreeDmContent"),
  async write(ctx, path) {
    const no = THREE_DM.refusal?.(ctx);
    if (no) {
      ctx.echo(no, "error");
      return false;
    }
    const { loadThreeDmWriter } = await import("../../io/threeDmLoader");
    const { exportThreeDm } = await import("../../io/threeDmExport");
    // ⛔ The drawing's unit, which the file DECLARES — the STEP row's seam and
    // its reason. Until 2026-09-23 every `.3dm` claimed millimetres.
    const unit = useSettingsStore.getState().units.baseUnit;
    const result = exportThreeDm(ctx.drawing, await loadThreeDmWriter(), unit);
    if (!result.bytes) {
      ctx.echo(t("export.refuse.failed", { format: "3DM", error: "openNURBS produced no archive" }), "error");
      return false;
    }
    try {
      await writeFileBytes(withExtension(path, "3dm"), result.bytes);
    } catch (err) {
      ctx.echo(t("export.refuse.failed", { format: "3DM", error: errorText(err) }), "error");
      return false;
    }
    // ⚠⚠ A materials-only file is a LIBRARY, and saying "Exported 0 objects"
    // about it would read as a failed export of a drawing the drafter knows
    // holds something. The sentence names what the file does hold.
    ctx.echo(
      result.objects === 0
        ? tPlural("export.echo.threeDmMaterialsOnly", ctx.drawing.materials().length)
        : tPlural("export.echo.threeDmWritten", result.objects, {
            layers: tPlural("count.layers", result.layers),
          }),
    );
    /**
     * ⚠⚠ Each loss on its OWN line, as DXFOUT's and the mesh writers' are — and
     * all three channels, not just the interesting one. §13.2's rule is that a
     * loss is reported once, where it happened; a drafter who skims a summary
     * has still been told, and one who is given only the approximations does not
     * learn that their text never left at all.
     */
    for (const [what, count] of result.unsupported) {
      ctx.echo(t("export.threeDm.notWritten", { what, count }), "error");
    }
    for (const [what, count] of result.skipped) {
      ctx.echo(t("export.threeDm.couldNotWrite", { what, count }), "error");
    }
    for (const [reason, count] of result.approximated) {
      const key = THREE_DM_LOSS[reason];
      if (key) {
        ctx.echo(t(key, { objects: tPlural("count.objects", count) }), "error");
        continue;
      }
      const layerKey = THREE_DM_LAYER_LOSS[reason];
      if (layerKey) ctx.echo(t(layerKey, { layers: tPlural("count.layers", count) }), "error");
    }
    // ⚠ What the MATERIALS could not carry, by name (`docs/internal/MATERIALS_SCOPE.md` §8).
    if (result.materialLosses.size) {
      ctx.echo(materialLossSentence("export.threeDm.materials", result.materialLosses), "error");
    }
    return true;
  },
};

/**
 * DWG, written by Draft's own writer — spec.md §13.2.
 *
 * ## ⚠⚠ NINE THOUSAND LINES OF WRITER EXISTED AND NOTHING COULD REACH IT
 *
 * The container, both CRCs, the object map, eleven sections, sixteen entity
 * types and all four symbol tables were each verified byte-for-byte against real
 * drawings from the reference application — and `saveFormats.ts` offered a
 * drafter dxf, 3dm, stl and obj. **This row is the whole difference between that
 * work existing and being usable.**
 *
 * ⚠ `writeFileBytes`, not `writeTextFile`, for the reason 3DM records above: a
 * DWG is binary, and the text door would UTF-8 it on the way out and produce a
 * file nothing can open, with no error on this side.
 *
 * ⚠⚠ **`omitted` is reported even on a clean export**, unlike the other three
 * channels. It names parts of a DWG this writer does not produce at all —
 * layouts, viewports, dimension styles — and those are properties of the WRITER
 * rather than of the drawing, so a drafter whose drawing happens to contain none
 * of them is still told. That is deliberate: this writer has not been accepted
 * by the reference application yet, and a silent export would let someone
 * believe it had.
 */
const DWG: SaveFormat = {
  label: "DWG",
  extension: "dwg",
  command: "file.dwgout",
  // ⚠ Asked BEFORE the chooser, exactly as 3DM's and the mesh formats' are —
  // `meshCommands.ts` records having lost that ordering once to a delegation.
  refusal: (ctx) => (hasDwgContent(ctx.drawing) ? null : t("export.refuse.noDwgContent")),
  async write(ctx, path) {
    const no = DWG.refusal?.(ctx);
    if (no) {
      ctx.echo(no, "error");
      return false;
    }
    const [{ exportDwg, dwgExportDegraded }, { canUseComputeWorker, exportDwgAsync }] = await Promise.all([
      import("../../io/dwgExport"),
      import("../../engine/workers/computeClient"),
    ]);
    /**
     * ⛔ Until 2026-09-19 the writer declared §9's `INSUNITS 1` — INCHES, the
     * template's — for every drawing, so a millimetre drawing arrived in
     * the reference application claiming inches and every insertion-scale
     * decision downstream was off by 25.4. ⚠ Worse than the DXF sibling above,
     * which declared NO unit: an absence is "no opinion" and `1` is a wrong
     * assertion.
     */
    /**
     * ⛔⛔ **And the three fields beside it, missed by that fix.** Every DWG
     * Draft wrote still carried `LUNITS 4` — Architectural — whatever the
     * drafter had set, while Draft's own default is `decimal`. Found
     * 2026-09-20 by opening one in the reference application's 2027 release:
     * `-0'-0 11/32"` on a file declaring no unit at all.
     *
     * ⚠ The WHOLE settings object, not `lengthType` alone: `LUPREC` is
     * the DWG header's one overloaded precision field and needs `decimalPlaces`
     * or `fractionDenominator` depending on the format. See `displayUnitsCodes`.
     */
    const units = useSettingsStore.getState().units;
    const result =
      canUseComputeWorker() && ctx.drawing.modelSpace().count >= 250
        ? await exportDwgAsync(ctx.drawing, { unit: units.baseUnit, units })
        : exportDwg(ctx.drawing, { unit: units.baseUnit, units });
    if (!result.bytes) {
      ctx.echo(t("export.refuse.failed", { format: "DWG", error: "the writer produced no file" }), "error");
      return false;
    }
    try {
      await writeFileBytes(withExtension(path, "dwg"), result.bytes);
    } catch (err) {
      ctx.echo(t("export.refuse.failed", { format: "DWG", error: errorText(err) }), "error");
      return false;
    }
    ctx.echo(
      tPlural("export.echo.dwgWritten", result.entities, {
        layers: tPlural("count.layers", result.layers),
      }),
    );
    // ⚠ Each loss on its own line, as DXFOUT's and 3DM's are. §13.2: a loss is
    // reported once, where it happened.
    for (const line of dwgExportDegraded(result)) ctx.echo(line, "error");
    return true;
  },
};

/**
 * Each short reason `stepExport.ts` counts whose count is a number of OBJECTS.
 *
 * ⚠ Keys written out literally for `THREE_DM_LOSS`'s reason: a key assembled as
 * `` `export.step.${reason}` `` is invisible to `i18n.test.ts`, which requires
 * every catalogue key to appear QUOTED somewhere under `src/`, and would be
 * reported as unused right up until it was deleted.
 */
const STEP_LOSS: Readonly<Record<string, StringKey>> = {
  splineFit: "export.step.splineFit",
  polylineWidth: "export.step.polylineWidth",
  // ⚠ Counts OBJECTS, not layers — it is the curves that were misfiled.
  layerMissing: "export.step.layerMissing",
};

/**
 * ⚠⚠ The reasons whose count is a number of ENTITIES rather than objects.
 *
 * **A region becomes one curve per loop**, so a drawing with two regions and
 * three holes between them is 2 entities and 5 objects. Rendering it through
 * `count.objects` would say *"5 objects were written as their boundary curves"*
 * about two regions — grammatical, plausible and wrong, which is the class this
 * whole writer is arranged to avoid.
 */
const STEP_ENTITY_LOSS: Readonly<Record<string, StringKey>> = {
  regionBoundary: "export.step.regionBoundary",
  solidFaceted: "export.step.solidFaceted",
  surfaceFaceted: "export.step.surfaceFaceted",
};

/** The reasons whose count is a number of LAYERS. */
const STEP_LAYER_LOSS: Readonly<Record<string, StringKey>> = {
  layerAppearance: "export.step.layerAppearance",
};

/**
 * STEP, ISO 10303-21 text — spec.md §13.2.
 *
 * ## ⚠⚠ DRAFT HAS READ STEP SINCE THE CONVERTER SHIPPED AND COULD NOT WRITE IT
 *
 * A supplier's machined part came in and nothing went back out, so a drafter's
 * model could not return to the CAD system it arrived from. This row is the
 * other half.
 *
 * ⚠ **Text, so `writeTextFile`** — the opposite of the 3DM and DWG rows above,
 * and the reason is the same fact seen from the other side: a part 21 file is
 * characters and handing it through the binary door would be the wrong tool for
 * it in exactly the way the text door is wrong for an archive.
 *
 * ⚠⚠ **`wireframeOnly` is echoed on EVERY run, clean or not**, as the DWG row's
 * omissions are and for the identical reason: it names something true of the
 * WRITER rather than of the drawing — this file carries curves and points and
 * no solids — so a drafter whose drawing happens to contain no solids is still
 * told what they are sending. **No file this writer produces has been opened by
 * another CAD system**, and a silent export would let someone conclude
 * otherwise.
 */
const STEP: SaveFormat = {
  label: "STEP",
  extension: "step",
  command: "file.stepout",
  // ⚠ Asked BEFORE the chooser, exactly as 3DM's, DWG's and the mesh formats'
  // are — the ordering `meshCommands.ts` records having lost once already.
  refusal: (ctx) => (hasStepContent(ctx.drawing) ? null : t("export.refuse.noStepContent")),
  async write(ctx, path) {
    const no = STEP.refusal?.(ctx);
    if (no) {
      ctx.echo(no, "error");
      return false;
    }
    const { exportStep } = await import("../../io/stepExport");
    /**
     * ⚠⚠ **The drawing's unit, read HERE and passed in.** `stepExport.ts` is a
     * geometry module and reaching into the settings store from one would make
     * it untestable without a store; the DXF row above reads `dxfVersion` at
     * this same seam for the same reason.
     *
     * ⚠ The unit is DECLARED in the file and the coordinates are NOT converted
     * into it — see `exportStep`'s header. Reading it twice is how an artefact
     * and the only sentence describing it diverge, which the DXF row records.
     */
    const unit = useSettingsStore.getState().units.baseUnit;
    const result = exportStep(ctx.drawing, unit);
    if (!result.text) {
      ctx.echo(t("export.refuse.failed", { format: "STEP", error: "the writer produced no file" }), "error");
      return false;
    }
    try {
      await writeTextFile(withExtension(path, "step"), result.text);
    } catch (err) {
      ctx.echo(t("export.refuse.failed", { format: "STEP", error: errorText(err) }), "error");
      return false;
    }
    ctx.echo(
      tPlural("export.echo.stepWritten", result.objects, {
        layers: tPlural("count.layers", result.layers),
      }),
    );
    // ⚠ Each loss on its own line, as DXFOUT's, 3DM's and DWG's are. §13.2: a
    // loss is reported once, where it happened — and all the channels, not just
    // the interesting one, or a drafter given only the approximations never
    // learns that their text did not leave at all.
    if (result.solids === 0 && result.surfaces === 0) {
      ctx.echo(t("export.step.wireframeOnly"), "error");
    }
    if (result.unitAssumed) ctx.echo(t("export.step.unitAssumed"), "error");
    for (const [what, count] of result.unsupported) {
      ctx.echo(t("export.step.notWritten", { what, count }), "error");
    }
    for (const [what, count] of result.skipped) {
      ctx.echo(t("export.step.couldNotWrite", { what, count }), "error");
    }
    for (const [reason, count] of result.approximated) {
      const key = STEP_LOSS[reason];
      if (key) {
        ctx.echo(t(key, { objects: tPlural("count.objects", count) }), "error");
        continue;
      }
      const entityKey = STEP_ENTITY_LOSS[reason];
      if (entityKey) {
        ctx.echo(t(entityKey, { entities: tPlural("count.entities", count) }), "error");
        continue;
      }
      const layerKey = STEP_LAYER_LOSS[reason];
      if (layerKey) ctx.echo(t(layerKey, { layers: tPlural("count.layers", count) }), "error");
    }
    return true;
  },
};

function binaryMeshFormat(
  label: string,
  extension: string,
  command: string,
  load: () => Promise<(d: Drawing) => {
    bytes: Uint8Array;
    report: { solids: number; triangles: number; degraded: string[] };
  }>,
): SaveFormat {
  return {
    label,
    extension,
    command,
    refusal: (ctx) =>
      hasMeshBodies(ctx.drawing) ? null : t("export.refuse.noSolids", { format: label }),
    async write(ctx, path) {
      if (!hasMeshBodies(ctx.drawing)) {
        ctx.echo(t("export.refuse.noSolids", { format: label }), "error");
        return false;
      }
      const writer = await load();
      const { bytes, report } = writer(ctx.drawing);
      try {
        await writeFileBytes(withExtension(path, extension), bytes);
      } catch (err) {
        ctx.echo(t("export.refuse.failed", { format: label, error: errorText(err) }), "error");
        return false;
      }
      ctx.echo(
        t("export.echo.meshWritten", {
          solids: tPlural("count.solids", report.solids),
          triangles: tPlural("count.triangles", report.triangles),
        }),
      );
      for (const note of report.degraded) ctx.echo(note, "error");
      return true;
    },
  };
}

const IGES_TYPES = new Set(["line", "circle", "arc", "point", "polyline", "spline", "surface"]);

function hasIgesGeometry(drawing: Drawing): boolean {
  for (const e of drawing.modelSpace().all()) {
    if (IGES_TYPES.has(e.type) && drawing.visible(e)) return true;
  }
  return false;
}

export const SAVE_FORMATS: readonly SaveFormat[] = [
  {
    label: "DXF",
    extension: "dxf",
    command: "file.dxfout",
    async write(ctx, path) {
      // §13.2's version, from the setting DXFVERSION owns rather than from a
      // prompt: which release a drafter needs is a property of who they exchange
      // files with, not of the drawing in front of them.
      /**
       * ⚠⚠ **ONE read, used for BOTH the write and the sentence about it.**
       * The message used to name the version in its own words -- the catalogue
       * string said "to DXF R12" -- so it went on saying R12 after R2000 became
       * the default, while the writer produced R2000. *The artefact was right
       * and the only sentence describing it was wrong.* Reading the setting
       * twice would let them diverge again for a different reason.
       */
      const version = useSettingsStore.getState().drafting.dxfVersion;
      /**
       * ⚠⚠ **The drawing's UNIT, read here for the reason STEP's row reads its
       * own here** — `engine/export/dxf.ts` is a geometry module and a store
       * read from one makes it untestable without a store.
       *
       * ⛔ Until 2026-09-19 the writer sent `$INSUNITS 0` — unitless — for every
       * drawing, so a millimetre drawing left as a file that declared no unit
       * and nothing said so. Draft's own importer maps `0` back to unitless, so
       * the round trip agreed with itself and only a recipient could see it.
       */
      const unit = useSettingsStore.getState().units.baseUnit;
      const { exportDxf } = await import("../../engine/export/dxf");
      // ⛔ And the display units a dimension style's numbers are written from (`exportDxf`'s `units`).
      const { text, report } = exportDxf(ctx.drawing, version, unit, useSettingsStore.getState().units);
      try {
        await writeTextFile(withExtension(path, "dxf"), text);
      } catch (err) {
        ctx.echo(t("export.refuse.dxfFailed", { error: errorText(err) }), "error");
        return false;
      }
      ctx.echo(t("export.echo.dxfWritten", { entities: tPlural("count.entities", report.entityCount), version }));
      for (const note of report.degraded) ctx.echo(note, "error");
      return true;
    },
  },
  meshFormat("STL", "stl", "file.stlout", () => import("../../engine/export/mesh").then((m) => m.exportStl)),
  meshFormat("OBJ", "obj", "file.objout", () => import("../../engine/export/mesh").then((m) => m.exportObj)),
  meshFormat("PLY", "ply", "file.plyout", () => import("../../engine/export/plyExport").then((m) => m.exportPly)),
  meshFormat("USDA", "usda", "file.usdout", () => import("../../engine/export/usdExport").then((m) => m.exportUsda)),
  meshFormat("SAT", "sat", "file.satout", () => import("../../io/acisSatWrite").then((m) => m.exportSat)),
  binaryMeshFormat("GLB", "glb", "file.glbout", () =>
    import("../../engine/export/gltfExport").then((m) => m.exportGlb),
  ),
  binaryMeshFormat("3MF", "3mf", "file.threemfout", () =>
    import("../../io/threeMfIo").then((m) => (d) => m.export3mf(d)),
  ),
  {
    label: "IGES",
    extension: "igs",
    command: "file.igesout",
    refusal: (ctx) =>
      hasIgesGeometry(ctx.drawing) ? null : t("export.refuse.noIgesGeometry"),
    async write(ctx, path) {
      const entities = [...ctx.drawing.modelSpace().all()].filter(
        (e) => IGES_TYPES.has(e.type) && ctx.drawing.visible(e),
      );
      if (entities.length === 0) {
        ctx.echo(t("export.refuse.noIgesGeometry"), "error");
        return false;
      }
      const { exportIges } = await import("../../io/igesIo");
      const text = exportIges(entities);
      try {
        await writeTextFile(withExtension(path, "igs"), text);
      } catch (err) {
        ctx.echo(t("export.refuse.failed", { format: "IGES", error: errorText(err) }), "error");
        return false;
      }
      ctx.echo(tPlural("export.echo.igesWritten", entities.length));
      return true;
    },
  },
  THREE_DM,
  DWG,
  STEP,
];

/** The format that writes `extension`, or undefined for the drawing's own. */
export function saveFormatFor(extension: string): SaveFormat | undefined {
  const want = extension.toLowerCase();
  return SAVE_FORMATS.find((f) => f.extension === want);
}
