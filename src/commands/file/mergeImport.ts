import { t, tPlural } from "../../i18n/t";
import { importDxf, type DxfImportResult } from "../../io/dxfImport";
import { decodeTextDxf, importBinaryDxf, isBinaryDxf } from "../../io/dxfBinary";
import { hatchesLackingPattern } from "../../io/hatchPatternLoss";
import type { DwgImportResult } from "../../io/dwgImport";
import type { DwgSolidRefusal } from "../../io/dwgSolids";
import { AddEntitiesCommand } from "../../engine/commands/entityCommands";
import { AddLayoutCommand } from "../../engine/commands/layoutCommands";
import type { CommandDef } from "../types";
import { materialLossList, type MaterialLoss } from "../../io/acadMaterial";
import type { Material } from "../../engine/scene/material";
import type { Entity } from "../../engine/scene/entity";
import type { BlockDefinition } from "../../engine/scene/block";
import { defaultDimStyles, type DimStyle } from "../../engine/scene/dimStyle";
import { defaultTextStyles, type TextStyle } from "../../engine/scene/textStyle";
import { primaryFamily } from "../../engine/export/fontFamily";
import type { StringKey } from "../../i18n/catalog";
import { groupKey, groupNames, isGrouped } from "../../engine/scene/group";

/**
 * ⚠⚠ **Narrowed to the four members this file actually touches**, from the whole
 * `CommandContext` it used to name. Not tidiness: **OPEN needs to merge a DXF
 * into a document that has no command session yet** — a freshly created tab has
 * a drawing and a history and nothing to prompt with — and the full context
 * could not be honestly constructed for it. Every existing caller passes a real
 * context and still satisfies this.
 */
/**
 * ⚠⚠ **`summary: false` is what lets OPEN say "Opened" instead of "Imported".**
 *
 * The merges end with *"Imported 22 entities, 3 layers."* — right for `DXFIN`
 * and `DWGIN`, and wrong for `OPEN`, where the drafter did not import anything.
 * It was ruled 2026-09-08 that every OPEN door reports the same way, through
 * `file.echo.opened`, so the doors suppress this line and say that one.
 *
 * ⚠ A FLAG rather than a second merge: the ordering these functions enforce —
 * layers, then blocks, then entities — is the part that breaks silently, and a
 * copy made to change one sentence is a copy that will drift on the ordering.
 *
 * ⚠ Suppressing the SUMMARY does not suppress the LOSS reports. Everything
 * `mergeImport` says about what it dropped is said either way; only the count
 * of what arrived is the door's to phrase.
 */
export interface MergeOptions {
  readonly summary?: boolean;
}

export type Ctx = Pick<
  Parameters<CommandDef["run"]>[0],
  "drawing" | "echo" | "history" | "nextId"
>;

/**
 * Merge DXF text into the current drawing, reporting what was lost (spec.md §13.2).
 *
 * **Extracted from `dxfCommands.ts` rather than copied into the DWG path**, and the
 * reason is the one `transferCommands.ts` already records: a second
 * implementation arriving through a convenience. A DWG comes in as DXF, so the
 * merge is character-for-character the same work — layers before entities, blocks
 * before the references that name them, everything through history so a wrong
 * import is one Ctrl+Z away. Two copies of that ordering is two places for it to
 * drift, and the drift would show up as a block reference that renders as nothing.
 *
 * `source` names where the text came from, so the history entry and the report
 * read "DWG import" rather than "DXF import" for a converted file — the drafter
 * chose a DWG and should see that word.
 */
export function mergeDxf(ctx: Ctx, text: string, source: string, opts?: MergeOptions): boolean {
  return mergeDxfResult(ctx, importDxf(text, () => ctx.nextId()), source, opts);
}

/**
 * Async worker-backed DXF merge: runs parsing in the background Compute Worker
 * when available in browsers/Tauri, keeping synchronous behavior in Node tests.
 */
export async function mergeDxfAsync(
  ctx: Ctx,
  text: string,
  source: string,
  opts?: MergeOptions,
): Promise<boolean> {
  const { canUseComputeWorker, importDxfAsync } = await import("../../engine/workers/computeClient");
  if (!canUseComputeWorker()) return mergeDxf(ctx, text, source, opts);
  const res = await importDxfAsync(text, () => ctx.nextId());
  return mergeDxfResult(ctx, res, source, opts);
}

/**
 * Async worker-backed DWG parse & merge when Web Workers are available.
 */
export async function mergeDwgAsync(
  ctx: Ctx,
  bytes: Uint8Array,
  source: string,
  opts?: MergeOptions,
): Promise<boolean> {
  const { importDwgAsync } = await import("../../engine/workers/computeClient");
  const parsed = await importDwgAsync(bytes, () => ctx.nextId());
  if (!parsed) return false;
  return mergeDwg(ctx, parsed, source, opts);
}

/**
 * ⚠⚠ **Merge a DXF whose ENCODING is not known yet — the content router for
 * `.dxf`, in the one place a test can reach it.**
 *
 * A `.dxf` is either line-pair text or the same group codes written as binary
 * behind a 22-byte sentinel, and the extension does not say which. The decision
 * belongs to the bytes.
 *
 * ⚠ **It lives HERE rather than in `importFormats.ts` deliberately.** The row up
 * there can only get bytes from Tauri, so a branch written inside it runs in
 * NEITHER harness: not in vitest, which has no desktop, and not in the browser
 * preview, which has no filesystem. Wiring that nothing can execute is wiring
 * nothing has checked. As a function over bytes it is driven directly by
 * `dxfBinary.test.ts`, and the row above is left as the read and this call.
 */
export function mergeDxfBytes(
  ctx: Ctx,
  bytes: Uint8Array,
  source: string,
  path: string,
  opts?: MergeOptions,
): boolean {
  if (isBinaryDxf(bytes)) {
    return mergeDxfResult(ctx, importBinaryDxf(bytes, () => ctx.nextId()), source, opts);
  }
  /**
   * ⛔⛔ **By the file's own era, since 0.6.7 — `decodeTextDxf`.** This decoded
   * EVERY text DXF as strict UTF-8, to keep the refusal the desktop's
   * `std::fs::read_to_string` had; but only R2007 and later ARE UTF-8. An
   * R2000 file in its own `$DWGCODEPAGE` with one `±` in it was refused whole,
   * and the drafter read the engine's *"Type error"*. A malformed R2007+ file
   * is still refused — with a sentence, not a lenient decode into replacement
   * characters.
   */
  const decoded = decodeTextDxf(bytes);
  if ("refused" in decoded) {
    ctx.echo(
      t(decoded.refused === "notUtf8" ? "fileImport.refuse.dxfNotUtf8" : "fileImport.refuse.dxfEncodingUnknown", { path }),
      "error",
    );
    return false;
  }
  return mergeDxf(ctx, decoded.text, source, opts);
}

/**
 * The same merge, for a drawing somebody else already read.
 *
 * ⚠⚠ **A binary DXF is not text, and this is the whole of what it needed.** Its
 * tokeniser hands bytes to the SAME `dxfImport`, so what comes back is an
 * ordinary `DxfImportResult` and every line of the merge and the loss reporting
 * below applies unchanged. A `mergeBinaryDxf` would have been a copy of the
 * layer-then-block-then-entity ordering this function's own comment exists to
 * warn about copying.
 */
export function mergeDxfResult(
  ctx: Ctx,
  result: DxfImportResult,
  source: string,
  opts?: MergeOptions,
): boolean {
  if (!result.entities.length && !result.blocks.length) {
    ctx.echo(t("mergeImport.refuse.noGeometry"), "error");
    /**
     * ⛔ **The census, in the case that needs it most.** This branch returned
     * before `reportLosses` below, so a DXF of nothing but unsupported types
     * said *"no geometry"* and named none of them — *the reader knew what it
     * refused and only said so when it also succeeded.* Same shape in all four
     * import paths; fixed as a family.
     */
    for (const [type, count] of result.unsupported) {
      ctx.echo(t("mergeImport.echo.unsupported", { type, count }), "error");
    }
    echoDwgSolidRefusals(ctx, result, "error");
    return false;
  }

  // ⛔ Text styles, then dimension styles (which name one), before ANYTHING that names either.
  result = landTextStyles(ctx, result);
  result = landDimStyles(ctx, result);

  // Layers and blocks FIRST: an entity naming either must find it there, and the
  // associativity pass runs as soon as the entities are added.
  for (const layer of result.layers) {
    if (!ctx.drawing.layer(layer.id)) ctx.drawing.addLayer(layer);
  }
  for (const block of result.blocks) ctx.drawing.setBlock(block);
  // ⚠ Beside the layers and blocks and for their reason: an `image` placement
  // names a definition and has to find it there. A placement whose definition is
  // missing draws a frame nobody can repair.
  for (const def of result.imageDefs) ctx.drawing.setImageDef(def);
  landMaterials(ctx, result);

  /**
   * §7.6's pattern definitions, beside the layers and blocks and for the same
   * reason: a hatch names a pattern and has to find it.
   *
   * ⛔ **MERGED, not set.** This module's whole posture is merge-rather-than-
   * replace, and `setPatternDefinitions` replaces the map — so handing it the
   * import's patterns alone would delete the drafter's own. The drawing's go
   * FIRST because the store keeps the first of a repeated name: a pattern the
   * drafter already has beats an incoming file's reading of the same name, which
   * is the same precedence layers and blocks get two lines up.
   */
  if (result.patterns.length) {
    ctx.drawing.setPatternDefinitions([...ctx.drawing.patternDefinitions(), ...result.patterns]);
  }

  const groups = renameClashingGroups(ctx, result);

  // MERGED into the current drawing rather than replacing it, and through history.
  ctx.history.execute(new AddEntitiesCommand(ctx.drawing, groups.entities, `${source} import`));

  /**
   * §9's SHEETS, each with its own geometry (spec.md §13.2).
   *
   * ⚠⚠ **ADDED ALONGSIDE, and RENAMED on collision.** This module's whole
   * posture is merge-rather-than-replace, and `addLayout` de-duplicates by name —
   * so a file whose sheet is called "Layout1" arriving in a drawing that already
   * has one would pile a foreign title block on top of the drafter's, in paper
   * coordinates, where it looks like the sheet was always that messy. A suffixed
   * name is obvious and costs nothing.
   *
   * ⚠ **Through `AddLayoutCommand`, not `addLayout`.** Creating a sheet outside
   * undo is the defect §13.1b's page setup already had once — Ctrl+Z left the
   * sheet behind and §18's version log never heard about it.
   *
   * ⚠⚠ **And the entities name their SPACE.** `AddEntitiesCommand` without one
   * writes to whatever space is on screen, so importing while the model was
   * current put every border and title block in the middle of the building.
   */
  for (const sheet of groups.layouts) {
    let name = sheet.name;
    for (let n = 2; ctx.drawing.layoutByName(name); n++) name = `${sheet.name} (${n})`;
    const add = new AddLayoutCommand(ctx.drawing, name, sheet.paper);
    ctx.history.execute(add);
    const made = add.made;
    if (made && sheet.entities.length) {
      ctx.history.execute(
        new AddEntitiesCommand(ctx.drawing, sheet.entities, `${source} sheet`, made.id),
      );
    }
  }

  if (opts?.summary !== false)
    echoSummary(ctx, result.entities.length, result.blocks.length, result.layouts.length, result.layers.length);

  /**
   * §7.7's groups — the two things about them that are not what the file said.
   * Notices: every object arrived, and only a NAME or a second membership did
   * not. The renames name both spellings, because "Doors (2)" at the GROUP
   * prompt is otherwise a name the drafter never chose.
   */
  if (groups.renamed.length) {
    ctx.echo(
      tPlural("fileImport.echo.groupRenamed", groups.renamed.length, {
        names: groups.renamed
          .map(([name, next]) => t("fileImport.echo.groupRenamedPair", { name, next }))
          .join(t("plot.sheets.join")),
      }),
    );
  }
  if (result.groupMembershipsDropped) {
    ctx.echo(tPlural("fileImport.echo.groupMembershipsDropped", result.groupMembershipsDropped));
  }

  /**
   * ⚠⚠ **HIDDEN IS NOT DISCOVERABLE, SO IT IS ANNOUNCED.**
   *
   * 57% to 76% of the real drawings are entities the file marks hidden — the
   * template is the worst of the three, so **every drawing started from it
   * inherits a majority-hidden state.** Until today Draft drew all of them; now
   * it draws none of them, and a drafter who opened the same file yesterday
   * would see a far sparser drawing with no explanation.
   *
   * ⚠ **A NOTICE, not an error.** Nothing is lost, nothing failed, and this
   * fires on nearly every file a drafter opens — a line saying "error" on every
   * import teaches a drafter to ignore the line that matters.
   */
  if (result.hiddenCount) {
    ctx.echo(tPlural("fileImport.echo.hidden", result.hiddenCount));
  }
  echoUnknownPatterns(ctx, result.unknownPatterns);
  /**
   * ⛔ The meshes' three notices (`DxfImportResult.meshes`). Notices, not
   * errors: every body arrived, in its place and colour, and each sentence says
   * the one thing about it that is not what the file said.
   */
  if (result.meshes.smoothed) ctx.echo(tPlural("fileImport.echo.meshSmoothed", result.meshes.smoothed));
  if (result.meshes.facesJoined) ctx.echo(tPlural("fileImport.echo.facesJoined", result.meshes.facesJoined));
  if (result.meshes.hiddenEdges) ctx.echo(tPlural("fileImport.echo.meshHiddenEdges", result.meshes.hiddenEdges));
  echoDwgSolidRefusals(ctx, result);

  // Each loss on its own line: a single summary invites skimming, and §13.2's rule
  // is that the drafter actually reads it.
  if (result.skipped) ctx.echo(t("mergeImport.echo.malformedSkipped", { entities: tPlural("count.entities", result.skipped) }), "error");
  /**
   * ⛔ **The causes BESIDE the total, never instead of it.** The sentence above
   * is the one a drafter already reads, and replacing a familiar number with an
   * unfamiliar breakdown is a worse message even when it carries more.
   *
   * ⚠ One line each, on the rule three lines up: *a single summary invites
   * skimming, and §13.2's rule is that the drafter actually reads it.* And a
   * cause is what they can act on — *"1 unreadable number"* names a place to
   * look, where *"3 malformed"* names none.
   */
  for (const [cause, count] of result.skippedCauses) {
    ctx.echo(t("mergeImport.echo.malformedCause", { cause, count }), "error");
  }
  /**
   * ⚠ §13.2's third loss channel, and the one that used to go unmentioned. A
   * spline given only control points cannot be stored as §5.8's fit-point curve,
   * so it is evaluated and resampled — accurate to about a thousandth of its own
   * size, and still not what the file said.
   *
   * ⚠ Reported as a NOTICE rather than an error: unlike a skipped record, the
   * geometry is there and usable. What the drafter needs to know is that
   * re-exporting will not give the original control points back.
   */
  // ⚠ Beside `approximated` and shaped like it: a §13.2 degradation that is
  // neither "could not represent" nor "was broken", so it gets its own complete
  // sentence rather than a row in `unsupported`, whose frame says "Not imported"
  // about objects that WERE imported with one property defaulted.
  if (result.colorIndexed) {
    ctx.echo(tPlural("fileImport.echo.colorIndexed", result.colorIndexed));
  }
  /**
   * ⚠⚠ **REPORTED HERE THOUGH IT FAILS AT PAINT**, which is the unusual part and
   * is the design rather than a convenience. Decoding is lazy, so the failure
   * happens on the first frame — **in a renderer with no text channel at all**:
   * `drawPlaceholderFrame` takes a colour, not a string. *There is nowhere at
   * the point of failure to say anything.* The FORMAT, though, is knowable from
   * the extension without decoding a byte, and knowable at the moment the
   * drafter has just opened the file and is reading this list.
   *
   * ⚠ **A notice rather than an error.** The placements are right, the files
   * were found, and the geometry is exactly what the drawing says — what is
   * missing is the picture inside a frame that is in the correct place.
   *
   * ⚠⚠ **`count` is FILES.** `imageFormatUnsupported` is built from the
   * definition table, one entry per `IMAGEDEF`, so ten placements of one scan
   * are one name and one repair. Counting placements would report ten problems
   * with a single fix.
   */
  if (result.imageFormatUnsupported.length) {
    ctx.echo(
      tPlural("fileImport.echo.imageFormatUnsupported", result.imageFormatUnsupported.length, {
        names: result.imageFormatUnsupported.join(t("plot.sheets.join")),
      }),
    );
  }
  /**
   * ⚠⚠ §7c — and the sentence says the reference shows MORE, not that something
   * is missing. **An absent thing gets noticed; a thing showing too much looks
   * like the drawing.** That is why this lands ahead of the reader that will
   * retire it: the silence is the defect, the reading is the feature.
   */
  /**
   * §7f. ⚠⚠ **A guess that gets SAVED becomes a fact in the drafter's own
   * file** — so it is said at import, and `XrefSource.modeDefaulted` carries it
   * in the drawing thereafter. **This echo is the prompt; the panel is the
   * record.**
   *
   * ⛔ **AND IT NO LONGER FIRES.** Since 2026-09-19 `dwgImport` reads
   * `xrefOverlaid` instead of defaulting to overlay, and `dxfImport` never
   * assumed a mode, so `xrefModeAssumed` is 0 from both doors — see the field's
   * own note in `dwgImport.ts`. Kept because the guess is retired on six
   * references from one office, not proved impossible.
   */
  if (result.xrefModeAssumed) {
    ctx.echo(tPlural("fileImport.echo.xrefModeAssumed", result.xrefModeAssumed));
  }
  if (result.clippedReferences) {
    ctx.echo(tPlural("fileImport.echo.xclipDropped", result.clippedReferences));
  }
  if (result.mtextFormatting) {
    // ⚠ A notice rather than an error, unlike the wrap above: the words are
    // unchanged and only their size and colour are gone, which is the same
    // class as a colour falling back to its layer.
    ctx.echo(tPlural("fileImport.echo.mtextFormatting", result.mtextFormatting));
  }
  // ⚠ A notice: the number and the dimension line are the file's, and only one
  // extension line's start moved. The DWG path echoes the same key.
  if (result.dimensionsApproximated) {
    ctx.echo(tPlural("fileImport.echo.dimensionsApproximated", result.dimensionsApproximated));
  }
  // ⚠ A notice: the polyline is there, in its place; only its taper is not (`polylineWidthOf`, fix/093). Both readers.
  if (result.polylineWidthsVarying) {
    ctx.echo(tPlural("fileImport.echo.polylineWidths", result.polylineWidthsVarying));
  }
  /**
   * §7.2. ⛔⛔ **A REFUSAL THAT IS REACHABLE, which is the whole point of the
   * option chosen here.** These linetypes draw solid, exactly as they did
   * before — the change is that the drafter is TOLD, and told WHICH of two
   * things happened, because *"Draft does not have this linetype"* and *"Draft
   * cannot hold linetypes that draw text"* send a person to two different
   * places.
   *
   * ⚠⚠ **A complex linetype that quietly draws solid is the rejected option
   * with extra steps.** Importing `GAS_LINE`'s dashes and dropping its label
   * would draw a gas line and a sewer line identically and label neither —
   * plausible output rather than obviously wrong output, which screenshots fine
   * and looks like the feature working.
   */
  if (result.linetypeUndefined) {
    ctx.echo(tPlural("fileImport.echo.linetypeUndefined", result.linetypeUndefined));
  }
  if (result.linetypeComplex) {
    ctx.echo(tPlural("fileImport.echo.linetypeComplex", result.linetypeComplex));
  }
  /**
   * §9. ⛔⛔ **BOTH READERS OR NEITHER, and the DXF half had to be BUILT to keep
   * that true.** `dxfImport` did not read VIEWPORT's group 331 at all, so this
   * key could not have been rendered by one path without the other — which is
   * the rule three functions up, and the reason the read landed in the same
   * commit as the sentence.
   *
   * ⚠ The count is DISTINCT LAYERS across every viewport, not one per viewport.
   */
  if (result.viewportFrozenLayers) {
    ctx.echo(tPlural("fileImport.echo.viewportFrozenLayers", result.viewportFrozenLayers));
  }

  /**
   * ⚠⚠ **An ERROR, unlike the two above.** A dynamic block that arrives with no
   * way to switch its geometry is not a reduced version of itself — it is a
   * block the drafter has to rebuild, and the line has to read that way.
   */
  if (result.blockVisibilityStates) {
    ctx.echo(
      tPlural("fileImport.echo.blockVisibilityStates", result.blockVisibilityStates),
      "error",
    );
  }
  /**
   * ⚠ A plain notice: the object is there and is the right size TODAY. What it
   * has lost is the rescaling, which a drafter meets later and in a viewport.
   */
  if (result.annotative) {
    ctx.echo(tPlural("fileImport.echo.annotative", result.annotative));
  }
  if (result.approximated) {
    ctx.echo(tPlural("mergeImport.echo.approximated", result.approximated));
  }
  for (const [type, count] of result.unsupported) {
    ctx.echo(t("mergeImport.echo.unsupported", { type, count }), "error");
  }
  return true;
}

/**
 * What was imported, as one line — shared by both readers.
 *
 * ⚠ **EXTRACTED rather than copied when the DWG path arrived.** A second
 * summary is a second place for the counts to disagree about what "imported"
 * includes, and this module's header already records that argument.
 *
 * ⚠⚠ **`Imported` and the full stop are ENGLISH, in code.** That is a
 * §13.2-class defect and it is PRE-EXISTING — it shipped on the DXF path and is
 * moved here unchanged rather than duplicated, so there is now exactly one place
 * to fix it. **It needs a catalogue key, which belongs to whoever owns the
 * catalogue.**
 *
 * ⚠⚠ **IT ECHOES rather than RETURNING THE STRING, and that is not a style
 * choice.** Written as a function returning the sentence, this file left the
 * echo ratchet's view — `drafterFacingCensus.test.ts` counts by CALL FORM, so a
 * literal handed to `ctx.echo` is measured and the same literal handed to
 * `return` is not. Extracting it therefore moved a known-bad English string out
 * of the instrument watching it, which is the one thing an extraction must not
 * do. **The census caught it; nothing else would have.**
 */
/**
 * ⚠⚠ **A HATCH WHOSE PATTERN DRAFT DOES NOT HAVE PRINTS AS A SOLID BLACK BLOB.**
 * 219 of 329 hatches across the five real drawings do — `STEEL` 183,
 * `PLASTI` 16, `CMU_SOLIDER_STACKED_C` 2 — and `Amalagtive_template.dxf` is the
 * worst of them proportionally, so every drawing started from it inherits it.
 *
 * ⚠ **An ERROR, on `attributesCollapsed`'s model.** A drafter who does not
 * notice gets a printed sheet with black rectangles where their masonry was.
 *
 * ⚠⚠ **ONE function called from BOTH paths**, which is this file's own standing
 * rule: *"Both readers or neither — a key rendered by one path and not the other
 * is invisible to every guard here."* The counter behind it is likewise a single
 * walk shared by the two readers.
 */
/**
 * §20.3 codes for objects the importer BUILDS by another route.
 *
 * ⚠⚠ **Every one of these was being reported to a drafter as not imported while
 * it was sitting in their drawing.** Measured across the three real DWGs: 108, 558
 * and 78 `LAYER` objects reported lost against 108, 558 and 78 layers built —
 * **the same layers, counted twice and described wrongly the second time.**
 *
 * ⚠ The counter was never wrong. `unmapped` means *"read but not turned into an
 * ENTITY"*, which is literally true of a layer: it becomes a LAYER. **The
 * sentence built on it is what was false**, and the comment above the loop it
 * fed had reasoned carefully about exactly that hazard while the code beneath it
 * performed it.
 */
const BUILT_BY_ANOTHER_ROUTE = new Set([
  0x33, // LAYER        -> result.layers
  0x31, // BLOCK HEADER -> result.blocks
  0x04, // BLOCK        -> the definition's opening record
  0x05, // ENDBLK       -> its closing one
  0x39, // LTYPE        -> linetypes
  0x35, // STYLE        -> text styles
  0x45, // DIMSTYLE     -> dimension styles
  0x52, // LAYOUT       -> result.layouts
]);

/**
 * §20.3 codes a drafter cannot act on, and that correspond to no Draft feature.
 *
 * ⚠ **DICTIONARY alone is 6,980 objects across the three drawings** — over half
 * of everything in the bucket. A drafter told "6,980 dictionaries not imported"
 * learns that this panel is noise, and then misses the line that is true.
 *
 * ⛔ **`SORTENTSTABLE`, `SPATIAL_FILTER`, `DIMASSOC` and `PLOTSETTINGS` are NOT
 * here, deliberately.** Draft has draw order, xref clipping, associative
 * dimensions and plotting, and the importer builds none of them from these
 * records — **checked, not assumed: none of the four appears anywhere in
 * `dwgImport.ts`.** They are real losses and they stay in the report. Hiding
 * them inside the fix for a false statement would have been the more expensive
 * mistake.
 */
const INERT_TYPES = new Set([
  0x2a, // DICTIONARY
  0x43, // APPID
  0x4f, // XRECORD
  0x49, // MLINESTYLE
  /**
   * ⚠ §20.3's nine `* CONTROL OBJ` records — the table headers. There is exactly
   * ONE of each per drawing and they contain nothing; the records they own are
   * `LAYER`, `LTYPE` and the rest, which are excluded above because Draft builds
   * them. **Reporting the header as a loss while importing its contents is the
   * same false statement one level up.**
   */
  0x30, 0x32, 0x34, 0x38, 0x3c, 0x3e, 0x40, 0x42, 0x44,
  0x06, // SEQEND — a polyline's terminator, not a thing in the drawing
  0x41, // VPORT — the viewport-configuration table record, not §9's viewport
  /**
   * ⚠⚠ `ACDBPLACEHOLDER` is a FIXED type and was first written into the class-
   * NAME list below, where it could never match — the name lookup only covers
   * codes from 500 up, so the rule read correctly and did nothing. **A filter
   * entry that cannot fire looks exactly like one that does**, and only counting
   * the lines afterwards showed it.
   */
  0x50,
]);

/**
 * Class NAMES — for the codes at 500 and up, which are assigned per drawing.
 *
 * ⚠⚠ **This has to match on the name and never the number.** `MULTILEADER` is
 * 514 in all three real drawings, and that is a fact about those drawings
 * rather than about the format. A number here reads a different type in the next
 * file, silently.
 */
const INERT_CLASS_NAMES = [
  // ⚠ `AECS_` as well as `AEC_` — the structural-member set uses the longer
  // prefix, and a regex written from the first list missed 20 of them.
  /^AECS?_/, // Architectural Desktop display properties — ~40 kinds, 3 each
  /^BLOCK.*(PARAMETER|ACTION|GRIP|COMPONENT)$/, // dynamic-block machinery
  /OBJECTCONTEXTDATA_CLASS$/, // per-scale annotation copies
  /^ACDB_BLOCKREPRESENTATION_DATA$/,
  /^(ACDBDICTIONARYWDFLT|WIPEOUTVARIABLES)$/, // a defaulted dictionary; a settings object
  /**
   * ⚠ MATERIAL is READ from R2007 on (`readDwgMaterial`), so it reaches
   * `unmapped` only when the reader refuses it — and the files that do that are
   * 2000 and 2004 saves, which the reference application writes the three defaults
   * into in a layout nobody has measured (`docs/internal/MATERIALS_SCOPE.md` §8.6). Still inert,
   * so every 2000/2004 import does not warn about the reference application's own
   * `Global`. ⚠⚠ The price, stated rather than solved: a REAL material in such a
   * file is lost without a word.
   */
  /^(SCALE|VISUALSTYLE|MATERIAL|DICTIONARYVAR|ACAD_EVALUATION_GRAPH)$/,
  /^ACDB_DYNAMICBLOCKPURGEPREVENTER_VERSION$/,
  /^ACDBASSOCNETWORK$/,
];

/**
 * What a drafter is actually told, largest first.
 *
 * ⚠ A REPORTING filter and not a change to what is measured: `unmapped` still
 * carries every type, because it is the honest half of the result and the thing
 * a census is run against. **What was wrong was the sentence, not the count.**
 */
function reportableUnmapped(result: DwgImportResult): [number, number][] {
  return [...result.unmapped]
    .filter(([type]) => !BUILT_BY_ANOTHER_ROUTE.has(type) && !INERT_TYPES.has(type))
    .filter(([type]) => {
      const name = result.unmappedNames.get(type);
      return !name || !INERT_CLASS_NAMES.some((re) => re.test(name));
    })
    .sort((a, b) => b[1] - a[1]);
}

/** What `landDimStyles` reads and rewrites — both readers' results carry it. */
interface WithDimStyles {
  entities: Entity[];
  blocks: BlockDefinition[];
  layouts: { entities: Entity[] }[];
  dimStyles: DimStyle[];
  dimStyleLosses: Map<string, number>;
}

/** Two styles' settings, ignoring which id and spelling of the name each has. */
const sameDimSettings = (a: DimStyle, b: DimStyle): boolean => {
  const norm = (s: DimStyle) => JSON.stringify(Object.entries({ ...s, id: "", name: "" }).sort(([x], [y]) => (x < y ? -1 : 1)));
  return norm(a) === norm(b);
};

/**
 * ⛔⛔ **The file's DIMENSION STYLES into the drawing** (0.6.7), both doors,
 * before anything that names one — and the result back with each dimension
 * naming the style it lands on.
 *
 * ⚠⚠ **A style the drawing already has by that NAME (any case) WINS** —
 * `landMaterials`' and the layers' precedence, and `applyImportedBlock`'s for
 * styles: importing a second drawing must not restyle the drafter's own
 * dimensions. Its dimensions use the drawing's style, and when the two differ
 * the drafter is told which (`dimStylesKept`).
 *
 * ⚠ **The one exception is a style there is nothing to protect in**: one still
 * exactly as Draft ships it and used by no dimension — `Standard` in the fresh
 * tab IMPORT opens. The file's takes its place (keeping its id), or every
 * drawing would come in on Draft's `Standard` rather than its own.
 */
function landDimStyles<R extends WithDimStyles>(ctx: Ctx, result: R): R {
  const existing = ctx.drawing.dimStyles();
  const byName = new Map(existing.map((s) => [s.name.toLowerCase(), s]));
  const used = new Set<string>();
  for (const e of [...ctx.drawing.everyEntity(), ...ctx.drawing.blocks().flatMap((b) => b.entities)]) {
    if (e.type === "dimension") used.add(e.styleId);
  }
  const shipped = new Map(defaultDimStyles().map((s) => [s.id, s]));
  const replaced = new Map<string, DimStyle>();
  const added: DimStyle[] = [];
  const kept: string[] = [];
  const remap = new Map<string, string>();
  for (const s of result.dimStyles) {
    const have = byName.get(s.name.toLowerCase());
    if (!have) {
      // ⚠ An id the drawing uses for another NAME would be two styles in one slot.
      let id = s.id;
      for (let n = 2; existing.some((x) => x.id === id) || added.some((x) => x.id === id); n++) id = `${s.id} (${n})`;
      if (id !== s.id) remap.set(s.id, id);
      added.push({ ...s, id });
      continue;
    }
    if (have.id !== s.id) remap.set(s.id, have.id);
    const pristine = shipped.get(have.id);
    if (pristine && !used.has(have.id) && sameDimSettings(have, pristine) && have.name === pristine.name) {
      replaced.set(have.id, { ...s, id: have.id });
      continue;
    }
    if (!sameDimSettings(have, s)) kept.push(s.name);
  }
  if (replaced.size || added.length) {
    ctx.drawing.setDimStyles([...existing.map((s) => replaced.get(s.id) ?? s), ...added]);
  }
  if (result.dimStyleLosses.size) {
    const settings = [...result.dimStyleLosses]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .map(([name, count]) => t("fileImport.dimStyleLoss.item", { name, count }))
      .join(t("mergeImport.list.separator"));
    ctx.echo(tPlural("fileImport.echo.dimStyleLosses", result.dimStyleLosses.size, { settings }));
  }
  if (kept.length) {
    ctx.echo(tPlural("fileImport.echo.dimStylesKept", kept.length, { names: kept.join(t("mergeImport.list.separator")) }));
  }
  if (!remap.size) return result;
  const restyle = (e: Entity): Entity =>
    e.type === "dimension" && remap.has(e.styleId) ? ({ ...e, styleId: remap.get(e.styleId)! } as Entity) : e;
  return {
    ...result,
    entities: result.entities.map(restyle),
    blocks: result.blocks.map((b) => ({ ...b, entities: b.entities.map(restyle) })),
    layouts: result.layouts.map((l) => ({ ...l, entities: l.entities.map(restyle) })),
  };
}

/** What `landTextStyles` reads and rewrites — both readers' results carry it. */
interface WithTextStyles extends WithDimStyles {
  textStyles: TextStyle[];
  textStyleLosses: Map<string, number>;
  fontSubstitutions: Map<string, { face: string; styles: number }>;
}

/** Two text styles' settings, ignoring which id and spelling of the name each has. */
const sameTextSettings = (a: TextStyle, b: TextStyle): boolean => {
  const norm = (s: TextStyle) => JSON.stringify(Object.entries({ ...s, id: "", name: "" }).sort(([x], [y]) => (x < y ? -1 : 1)));
  return norm(a) === norm(b);
};

/** `textStyleImport`'s loss words, each as the drafter reads it. */
const TEXT_STYLE_LOSS_KEYS: Readonly<Record<string, StringKey>> = {
  VERTICAL: "fileImport.textStyleLoss.vertical",
  BACKWARDS: "fileImport.textStyleLoss.backwards",
  "UPSIDE-DOWN": "fileImport.textStyleLoss.upsideDown",
  BIGFONT: "fileImport.textStyleLoss.bigFont",
};

/**
 * ⛔⛔ **The file's TEXT STYLES into the drawing** (0.6.7), both doors, before
 * the dimension styles (which name one, `DIMTXSTY`) and before anything else
 * that names one — and the result back with every text and every dimension
 * style naming the style it lands on.
 *
 * ⚠⚠ `landDimStyles`' rule, for its reasons: **a style the drawing already has
 * by that NAME (any case) WINS**, its texts use the drawing's, and when the two
 * differ the drafter is told which (`textStylesKept`) — except a style still
 * exactly as Draft ships it that nothing draws with (no text, no dimension
 * through its style, no table), which the file's replaces, keeping its id.
 */
function landTextStyles<R extends WithTextStyles>(ctx: Ctx, result: R): R {
  const existing = ctx.drawing.textStyles();
  const byName = new Map(existing.map((s) => [s.name.toLowerCase(), s]));
  const used = new Set<string>();
  for (const e of [...ctx.drawing.everyEntity(), ...ctx.drawing.blocks().flatMap((b) => b.entities)]) {
    if (e.type === "text") used.add(e.styleId);
    else if (e.type === "dimension") {
      used.add(e.overrides?.textStyleId ?? ctx.drawing.dimStyle(e.styleId).textStyleId);
    } else if (e.type === "table") {
      // ⚠ A table names text styles in its style's tiers and in its cells; any of them is "used".
      const named = JSON.stringify([e, ctx.drawing.tableStyle(e.styleId)]).matchAll(/"textStyleId":"((?:[^"\\]|\\.)*)"/g);
      for (const m of named) used.add(JSON.parse(`"${m[1]}"`) as string);
    }
  }
  const shipped = new Map(defaultTextStyles().map((s) => [s.id, s]));
  const replaced = new Map<string, TextStyle>();
  const added: TextStyle[] = [];
  const kept: string[] = [];
  const remap = new Map<string, string>();
  for (const s of result.textStyles) {
    const have = byName.get(s.name.toLowerCase());
    if (!have) {
      // ⚠ An id the drawing uses for another NAME would be two styles in one slot.
      let id = s.id;
      for (let n = 2; existing.some((x) => x.id === id) || added.some((x) => x.id === id); n++) id = `${s.id} (${n})`;
      if (id !== s.id) remap.set(s.id, id);
      added.push({ ...s, id });
      continue;
    }
    if (have.id !== s.id) remap.set(s.id, have.id);
    const pristine = shipped.get(have.id);
    if (pristine && !used.has(have.id) && sameTextSettings(have, pristine) && have.name === pristine.name) {
      replaced.set(have.id, { ...s, id: have.id });
      continue;
    }
    if (!sameTextSettings(have, s)) kept.push(s.name);
  }
  if (replaced.size || added.length) {
    ctx.drawing.setTextStyles([...existing.map((s) => replaced.get(s.id) ?? s), ...added]);
  }
  if (result.textStyleLosses.size) {
    const settings = [...result.textStyleLosses]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .map(([word, count]) => {
        const key = TEXT_STYLE_LOSS_KEYS[word];
        return t("fileImport.dimStyleLoss.item", { name: key ? t(key) : word, count });
      })
      .join(t("mergeImport.list.separator"));
    ctx.echo(tPlural("fileImport.echo.textStyleLosses", result.textStyleLosses.size, { settings }));
  }
  if (result.fontSubstitutions.size) {
    // ⚠ Per FONT, most-used first: the face named is the stack's first family, the one asked for.
    const fonts = [...result.fontSubstitutions]
      .sort((a, b) => b[1].styles - a[1].styles || (a[0] < b[0] ? -1 : 1))
      .map(([font, { face, styles }]) => t("fileImport.fontSubstitution.item", { font, face: primaryFamily(face), count: styles }))
      .join(t("mergeImport.list.separator"));
    ctx.echo(tPlural("fileImport.echo.fontSubstitutions", result.fontSubstitutions.size, { fonts }));
  }
  if (kept.length) {
    ctx.echo(tPlural("fileImport.echo.textStylesKept", kept.length, { names: kept.join(t("mergeImport.list.separator")) }));
  }
  if (!remap.size) return result;
  const to = (id: string | undefined): string | undefined => (id !== undefined && remap.has(id) ? remap.get(id)! : id);
  const restyle = (e: Entity): Entity => {
    if (e.type === "text" && remap.has(e.styleId)) return { ...e, styleId: remap.get(e.styleId)! } as Entity;
    if (e.type === "dimension" && e.overrides?.textStyleId !== undefined && remap.has(e.overrides.textStyleId)) {
      return { ...e, overrides: { ...e.overrides, textStyleId: to(e.overrides.textStyleId) } } as Entity;
    }
    return e;
  };
  return {
    ...result,
    entities: result.entities.map(restyle),
    blocks: result.blocks.map((b) => ({ ...b, entities: b.entities.map(restyle) })),
    layouts: result.layouts.map((l) => ({ ...l, entities: l.entities.map(restyle) })),
    // ⚠ A dimension style names its text style too — and `landDimStyles` runs next.
    dimStyles: result.dimStyles.map((d) => ({
      ...d,
      textStyleId: to(d.textStyleId)!,
      ...(d.subStyles
        ? {
            subStyles: Object.fromEntries(
              Object.entries(d.subStyles).map(([k, o]) => [
                k,
                o && o.textStyleId !== undefined ? { ...o, textStyleId: to(o.textStyleId) } : o,
              ]),
            ),
          }
        : {}),
    })),
  };
}

function echoUnknownPatterns(ctx: Ctx, unknownPatterns: Map<string, number>): void {
  const count = hatchesLackingPattern(unknownPatterns);
  if (!count) return;
  // ⚠ MOST-USED FIRST. `STEEL` at 87 is the pattern to go and look at; the
  // single custom one is a footnote, and alphabetical order would lead with it.
  const names = [...unknownPatterns.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => name)
    // ⚠ The same keyed separator as the summary below: a variable-length list's
    // punctuation belongs to the LANGUAGE, not to this file.
    .join(t("mergeImport.list.separator"));
  ctx.echo(tPlural("fileImport.echo.unknownHatchPattern", count, { names }), "error");
}

/**
 * ⛔⛔ **"Imported" WAS ENGLISH, on every import, in every language.**
 *
 * Driven in a French build on 2026-09-08: **`Imported 36 entités, 2 définitions
 * de bloc, 1 calque.`** The COUNTS were keyed and the verb and the commas were
 * not, because the sentence was a template literal assembled here.
 *
 * ⚠⚠ **`proseInTemplates.test.ts` exists for exactly this class and was written
 * FOR this verb** — its founding case is `` `Imported ${n} entity/entities` ``.
 * It missed this one because keying the noun left only ONE word outside the
 * holes, and the guard required two. *Making the countable half translatable is
 * what hid the half that was not.* The guard's threshold is now one word.
 *
 * ⚠ **The separator is a KEY** for the reason `amdr.list.separator` already
 * records: the list is VARIABLE length, so it cannot be part of a fixed
 * sentence, and the character between items belongs to the language.
 *
 * ⚠ French says *"Importation : {parts}."* rather than a past participle,
 * because `importés` would have to agree with whichever noun happened to land
 * last — a sentence whose grammar depends on the DATA is one no catalogue can
 * hold.
 */
/**
 * §7.7's groups, landing in a drawing that may already use their names.
 *
 * ⛔ **RENAMED on collision, as sheets are — the ruling on Q11, 2026-10-03.**
 * Identity is the NAME (§7.7), so an incoming `Doors` beside the drawing's own
 * `Doors` would otherwise JOIN it: picking one existing door would then select
 * the imported ones too, and UNGROUP would dissolve both. **Nothing that already
 * exists changes**; the incoming group takes the next free `Doors (2)`,
 * `Doors (3)`, … — free against the drawing AND against the file's own names, so
 * a file that already holds a `Doors (2)` is not merged into either.
 *
 * Compared case-insensitively (`groupKey`), as §7.7 compares names; checked
 * against every space, because a group's name is the DRAWING's, not a sheet's.
 *
 * ⚠ **An UNNAMED group is not renamed, it is NAMED.** The file gave it no name
 * (`DxfImportResult.unnamedGroups`), so `Group1` is the reader's invention and
 * "Group1 → Group1 (2)" would report a name nobody chose. It takes the next free
 * `GroupN` instead, as GROUP's own Enter does, and nothing is said.
 *
 * Returns new entity objects for the renamed members — the importer's own are
 * left as they were — and the `[from, to]` pairs of the NAMED groups, in the
 * file's order.
 */
function renameClashingGroups(
  ctx: Ctx,
  result: DxfImportResult,
): { entities: Entity[]; layouts: DxfImportResult["layouts"]; renamed: [string, string][] } {
  const incoming = groupNames([...result.entities, ...result.layouts.flatMap((l) => l.entities)]);
  const existing = new Set(groupNames(ctx.drawing.everyEntity()).map(groupKey));
  const clashes = incoming.filter((name) => existing.has(groupKey(name)));
  if (!clashes.length) return { entities: result.entities, layouts: result.layouts, renamed: [] };

  const taken = new Set([...existing, ...incoming.map(groupKey)]);
  const next = new Map<string, string>();
  const renamed: [string, string][] = [];
  const unnamed = new Set(result.unnamedGroups.map(groupKey));
  for (const name of clashes) {
    const generated = unnamed.has(groupKey(name));
    let candidate = name;
    for (let n = 2; taken.has(groupKey(candidate)); n++) candidate = generated ? `Group${n}` : `${name} (${n})`;
    taken.add(groupKey(candidate));
    next.set(groupKey(name), candidate);
    if (!generated) renamed.push([name, candidate]);
  }
  const rename = (e: Entity): Entity => {
    const to = isGrouped(e) ? next.get(groupKey(e.group)) : undefined;
    return to === undefined ? e : { ...e, group: to };
  };
  return {
    entities: result.entities.map(rename),
    layouts: result.layouts.map((l) => ({ ...l, entities: l.entities.map(rename) })),
    renamed,
  };
}

function echoSummary(ctx: Ctx, entities: number, blocks: number, sheets: number, layers: number): void {
  const parts = [
    tPlural("count.entities", entities),
    ...(blocks ? [tPlural("count.blockDefinitions", blocks)] : []),
    ...(sheets ? [tPlural("count.sheets", sheets)] : []),
    tPlural("count.layers", layers),
  ];
  ctx.echo(t("mergeImport.echo.imported", { parts: parts.join(t("mergeImport.list.separator")) }));
}

/**
 * ⛔⛔ **The MATERIAL table, and what it could not carry** — both doors, one
 * function, so a drawing saved as DWG and as DXF says the same sentences
 * (`docs/internal/MATERIALS_SCOPE.md` §8).
 *
 * ⚠ BEFORE the entities, for the layers' reason: an entity names one by id.
 * ⚠ Outside the undo step, as the layers and blocks are — undoing an import
 * removes its objects and leaves the definitions (`mergeThreeDm`'s note).
 *
 * ⚠⚠ **A material the drawing already has WINS**, the layers' and patterns'
 * precedence two lines up: a material's id is its name (`acadMaterialId`), and
 * every drawing from the reference application has a `Global` — importing a second
 * drawing must not overwrite the drafter's with its own reading of the same name.
 */
function landMaterials(
  ctx: Ctx,
  result: {
    materials: readonly Material[];
    materialLosses: ReadonlySet<MaterialLoss>;
  },
): void {
  for (const m of result.materials) {
    if (!ctx.drawing.material(m.id)) ctx.drawing.setMaterial(m);
  }
  if (result.materials.length) {
    ctx.echo(tPlural("fileImport.echo.acadMaterials", result.materials.length), "info");
  }
  if (result.materialLosses.size) {
    ctx.echo(t("fileImport.echo.acadMaterialLosses", { what: materialLossList(result.materialLosses) }), "error");
  }
  // ⚠ A layer's own material used to be counted here and reported as lost —
  // Draft layers held none until 0.6.6. Both doors now land it on the layer
  // (`Layer.material`), so there is nothing left to say about it.
}

/**
 * Merge a NATIVELY READ DWG into the current drawing (spec.md §13.2).
 *
 * ⚠⚠ **THIS FUNCTION IS WHY THE DWG READER EXISTS, AND IT DID NOT EXIST UNTIL
 * NOW.** `importDwg` had NO CALLER anywhere in the application: twenty entity
 * types, three drawings and an oracle were reachable from the tests and from
 * nothing else. A DWG could only be opened by converting it through an EXTERNAL
 * program first, and on a machine without one the import simply failed. **Every
 * claim about what "the DWG import" produced was a claim about a reader nobody
 * could run.**
 *
 * ⚠ **A second function rather than a second implementation.** It shares
 * `echoSummary` and repeats `mergeDxf`'s ORDER exactly — layers, then blocks,
 * then entities, all through history — because that ordering is the part that
 * breaks silently: a block reference added before its definition renders as
 * nothing at all. The two cannot be one function because the readers return
 * different shapes and report different losses; they can and do share the
 * ordering and the summary.
 *
 * ⚠ **Sheets too, as of `readDwgLayout`.** They were absent while LAYOUT was
 * thought to need §5.8's class list; it has a fixed §20.3 code and never did.
 */
/**
 * ⛔ The 3D solids and surfaces that were NOT placed, one sentence per reason
 * (`dwgSolids.ts`). Said on BOTH branches of `mergeDwg` AND of `mergeDxfResult`:
 * a drawing that is nothing but refused solids is the case that most needs
 * telling why — and the two doors share the reasons and the sentences, so a
 * drawing saved both ways is told the same thing.
 */
function echoDwgSolidRefusals(
  ctx: Ctx,
  result: { solids: { refused: ReadonlyMap<DwgSolidRefusal, number> } },
  level?: "error",
): void {
  for (const [why, count] of result.solids.refused) {
    const key = DWG_SOLID_REFUSAL_KEYS[why];
    if (level) ctx.echo(tPlural(key, count), level);
    else ctx.echo(tPlural(key, count));
  }
}

/**
 * ⚠ Each reason's key written OUT, not built from the reason's name: a key
 * assembled from parts is one no guard can find, and a reason renamed in
 * `dwgSolids.ts` must fail here rather than print a raw key.
 */
const DWG_SOLID_REFUSAL_KEYS: Record<DwgSolidRefusal, string> = {
  surfaces: "fileImport.echo.dwgSolidsRefused.surfaces",
  curves: "fileImport.echo.dwgSolidsRefused.curves",
  structure: "fileImport.echo.dwgSolidsRefused.structure",
  notStored: "fileImport.echo.dwgSolidsRefused.notStored",
  mesh: "fileImport.echo.dwgSolidsRefused.mesh",
};

export function mergeDwg(ctx: Ctx, result: DwgImportResult, source: string, opts?: MergeOptions): boolean {
  if (!result.entities.length && !result.blocks.length) {
    ctx.echo(t("mergeImport.refuse.noGeometry"), "error");
    echoDwgSolidRefusals(ctx, result, "error");
    /**
     * ⛔ **The census, in the case that needs it most** — `mergeDxf`'s branch and
     * for its reasons. ⚠⚠ **NOT `result.unsupported`: a `DwgImportResult` has no
     * such field**, and writing one cost a `tsc` error rather than a silent
     * wrong answer. The DWG census is `reportableUnmapped` over §20.3 type
     * CODES, named where a name is known — the same pair `reportLosses` uses
     * below, so the empty case and the successful one say the same words.
     */
    for (const [type, count] of reportableUnmapped(result)) {
      const name = result.unmappedNames.get(type);
      ctx.echo(t("mergeImport.echo.unsupported", { type: name ?? `0x${type.toString(16)}`, count }), "error");
    }
    return false;
  }

  // ⛔ `mergeDxfResult`'s text and dimension styles, first and for its reason.
  result = landTextStyles(ctx, result);
  result = landDimStyles(ctx, result);
  if (result.dimStylesUnread) {
    ctx.echo(tPlural("fileImport.echo.dimStylesUnread", result.dimStylesUnread), "error");
  }

  // ⚠ `mergeDxf`'s order, and for its reasons: an entity naming a layer or a
  // block must find it already there.
  for (const layer of result.layers) {
    if (!ctx.drawing.layer(layer.id)) ctx.drawing.addLayer(layer);
  }
  for (const block of result.blocks) ctx.drawing.setBlock(block);

  /**
   * ⚠ `mergeDxf`'s pattern merge, on the other door and for its reasons. Both
   * readers normalise through one converter, so one drawing saved two ways
   * carries the same definitions — and a drafter who opens the DWG gets what the
   * DXF would have given them.
   *
   * ⛔ MERGED, not set: the setter replaces the whole map, so the drawing's own
   * go first and an import cannot delete a pattern it never mentioned.
   */
  if (result.patterns.length) {
    ctx.drawing.setPatternDefinitions([...ctx.drawing.patternDefinitions(), ...result.patterns]);
  }
  // ⚠ `mergeDxfResult`'s call, on the other door: before the entities, and the
  // same sentences, so one drawing saved both ways says the same thing.
  landMaterials(ctx, result);

  ctx.history.execute(new AddEntitiesCommand(ctx.drawing, result.entities, `${source} import`));

  if (opts?.summary !== false)
    echoSummary(ctx, result.entities.length, result.blocks.length, result.layouts.length, result.layers.length);

  /**
   * ⚠ The same sentence the DXF path echoes, from the same fact in the other
   * format: §20.2's invisibility field, which this reader has returned since it
   * was written and nothing ever read. **Both readers or neither** — a key
   * rendered by one path and not the other is invisible to every guard here.
   */
  if (result.hiddenCount) {
    ctx.echo(tPlural("fileImport.echo.hidden", result.hiddenCount));
  }
  echoUnknownPatterns(ctx, result.unknownPatterns);
  echoDwgSolidRefusals(ctx, result);
  /**
   * ⛔⛔ **BOTH READERS OR NEITHER, and until 2026-09-10 this was NEITHER for a
   * reason worse than silence.** The DXF path has echoed this since §8.2; the
   * DWG path could not, because `dwgTextEntity` never reduced MTEXT at all — it
   * passed the markup through as the text, so from the reader's point of view
   * nothing had been lost. **It was not a loss, it was a corruption**, and no
   * loss counter is the right instrument for that.
   *
   * ⚠ Now that the reader parses, the DWG path loses exactly what the DXF path
   * loses and says so in the same words — same key, same predicate, no new
   * string. *A key rendered by one path and not the other is invisible to every
   * guard here*, which is this function's own rule a few lines up.
   */
  if (result.mtextFormatting) {
    ctx.echo(tPlural("fileImport.echo.mtextFormatting", result.mtextFormatting));
  }
  // ⚠ Both readers or neither: the DXF path's sentence, from the same predicate.
  if (result.dimensionsApproximated) {
    ctx.echo(tPlural("fileImport.echo.dimensionsApproximated", result.dimensionsApproximated));
  }
  // ⚠ A notice: the polyline is there, in its place; only its taper is not (`polylineWidthOf`, fix/093). Both readers.
  if (result.polylineWidthsVarying) {
    ctx.echo(tPlural("fileImport.echo.polylineWidths", result.polylineWidthsVarying));
  }
  /**
   * §7.2. ⛔⛔ **A REFUSAL THAT IS REACHABLE, which is the whole point of the
   * option chosen here.** These linetypes draw solid, exactly as they did
   * before — the change is that the drafter is TOLD, and told WHICH of two
   * things happened, because *"Draft does not have this linetype"* and *"Draft
   * cannot hold linetypes that draw text"* send a person to two different
   * places.
   *
   * ⚠⚠ **A complex linetype that quietly draws solid is the rejected option
   * with extra steps.** Importing `GAS_LINE`'s dashes and dropping its label
   * would draw a gas line and a sewer line identically and label neither —
   * plausible output rather than obviously wrong output, which screenshots fine
   * and looks like the feature working.
   */
  if (result.linetypeUndefined) {
    ctx.echo(tPlural("fileImport.echo.linetypeUndefined", result.linetypeUndefined));
  }
  /**
   * §13.2. ⛔⛔ **THE VERSION IS NAMED AND THE LIMIT IS STATED — a warning, not
   * a refusal.** Draft does not turn pre-R2010 files away; the reader has a path
   * for them that nothing has ever exercised. *Untested is not broken*, so a
   * refusal would convert a possibly-correct import into a certain failure.
   *
   * ⚠ **DWG only, and that is not an asymmetry.** DXF carries its version in
   * the header as text and this reader's pre-R2010 branching is a DWG binary
   * concern — there is no matching path on the DXF side to be silent about.
   */
  if (result.untestedVersion) {
    ctx.echo(
      t("fileImport.echo.untestedVersion", {
        version: result.untestedVersion.code,
        release: result.untestedVersion.release,
      }),
    );
  }

  /**
   * ⚠ No `linetypeComplex` here, and it is the READER rather than the format:
   * §20.4.56 carries the element types and `dwgImport`'s table walk reads only
   * the LTYPE record's NAME. Until it parses the dashes, a DWG's complex
   * linetypes are counted in the sentence above with the rest.
   */
  /**
   * §9. ⛔⛔ **BOTH READERS OR NEITHER, and the DXF half had to be BUILT to keep
   * that true.** `dxfImport` did not read VIEWPORT's group 331 at all, so this
   * key could not have been rendered by one path without the other — which is
   * this function's own rule, and the reason the read landed in the same commit
   * as the sentence.
   *
   * ⚠ The count is DISTINCT LAYERS across every viewport, not one per viewport.
   */
  if (result.viewportFrozenLayers) {
    ctx.echo(tPlural("fileImport.echo.viewportFrozenLayers", result.viewportFrozenLayers));
  }

  /**
   * ⚠ An object whose preamble did not parse is the DXF path's "malformed and
   * skipped" exactly — the same fact about the same kind of damage — so it
   * reports through the same sentence rather than inventing a second one.
   */
  if (result.unreadable) {
    ctx.echo(
      t("mergeImport.echo.malformedSkipped", {
        entities: tPlural("count.objects", result.unreadable),
      }),
      "error",
    );
  }

  /**
   * ⚠⚠ **§20.3's OWN type codes, not a translation of them.** The 3DM row's
   * rule — *"The 3DM authoring application's OWN type names, not a translation of
   * them"* — applies to a number as much as to a word: `0x4e` is what the file says
   * and what the specification is indexed by, and inventing an English name for a
   * record Draft does not import would be naming something we cannot describe.
   *
   * ⚠ Largest first. `unmapped` is dominated by a few types, and a drafter
   * reading four lines should meet the one that cost them most in the first.
   *
   * ⚠⚠ **STILL ON `unsupported`, AND NOT ON THE KEY WRITTEN FOR IT.**
   * `mergeImport.echo.dwgUnsupported` landed reading *"could not be read and
   * are not in the drawing"* — **which is what `unreadable` means, not what
   * `unmapped` means.** These records WERE read, correctly and completely;
   * Draft has no equivalent for them. Telling a drafter their file could not be
   * read is a false statement about somebody else's drawing, and §13.2's whole
   * posture is that the loss report is the honest part.
   *
   * ⚠ So this keeps the accurate sentence — *Not imported: 0x4e (19) — not
   * supported* — and the code stays bare, which is still opaque and still wants
   * a key. **The key it wants says "Draft has no equivalent for", not "could
   * not be read".**
   */
  for (const [type, count] of reportableUnmapped(result)) {
    const name = result.unmappedNames.get(type);
    ctx.echo(
      t("mergeImport.echo.unsupported", { type: name ?? `0x${type.toString(16)}`, count }),
    );
  }

  /**
   * §9's SHEETS, added alongside and renamed on collision — `mergeDxf`'s rule
   * and for its reasons, which is why this repeats its shape rather than its
   * words: through `AddLayoutCommand` so Ctrl+Z takes the sheet with it, and
   * with the entities NAMING their space so a title block does not land in the
   * middle of the building.
   *
   * ⚠⚠ **This replaces a loss note that lived about an hour.** Twelve block
   * references were dropped and reported as *"not supported"*; a counter was
   * added to say so truthfully, and carrying the sheets makes the loss stop
   * existing. **Fix first, then see what needs saying.**
   */
  for (const sheet of result.layouts) {
    let name = sheet.name;
    for (let n = 2; ctx.drawing.layoutByName(name); n++) name = `${sheet.name} (${n})`;
    const add = new AddLayoutCommand(ctx.drawing, name, sheet.paper);
    ctx.history.execute(add);
    const made = add.made;
    if (made && sheet.entities.length) {
      ctx.history.execute(
        new AddEntitiesCommand(ctx.drawing, sheet.entities, `${source} sheet`, made.id),
      );
    }
  }

  /**
   * ⚠⚠ **THE SENTENCE, NOT THE NUMBER.** `dwgImport.ts` drafted this line where
   * it counted the loss, and its argument is that *"21 attributes collapsed"*
   * means nothing to a drafter: **a title block keeps the first of its shared
   * revision rows and loses the rest.** That names the case they will meet.
   *
   * ⚠ This is a loss in Draft's ENTITY MODEL and not in the reader — a DWG lets
   * one INSERT carry several attributes with the same tag, and `attributes` is a
   * `Record<string, string>`. All 119 are read correctly and 21 have nowhere to
   * go. **An error, because rows the drafter HAD are gone.**
   */
  if (result.attributesCollapsed) {
    ctx.echo(tPlural("mergeImport.echo.attributesCollapsed", result.attributesCollapsed), "error");
  }

  /**
   * ⚠ Zero in all three real drawings, and reported anyway. The reference
   * application refuses a self-referential block, so a non-zero count means either
   * a damaged file **or a wrong ownership resolution in this reader** — very
   * different things, which is exactly why it must not stay silent. ⚠⚠ The drafter
   * is told the first half only: *a drawing cannot contain itself* is what it means
   * to them, and the second half is ours to investigate, not theirs to read.
   */
  if (result.cyclicReferences) {
    ctx.echo(tPlural("mergeImport.echo.cyclicReferences", result.cyclicReferences), "error");
  }
  return true;
}
