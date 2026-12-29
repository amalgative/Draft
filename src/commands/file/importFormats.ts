import { unitAmount, unitName, unitScaleFactor, type BaseUnit } from "../../engine/units/units";
import { useSettingsStore } from "../../state/settingsStore";
import type { StringKey } from "../../i18n/catalog";
import { t, tPlural } from "../../i18n/t";
import type { MeshBodies, MeshLoss } from "../../io/meshImport";
import type { AiRefusal } from "../../io/aiImport";
import { loadKernel } from "../../engine/scene/boolean";
import { makeLayer } from "../../engine/scene/layer";
import { AddEntitiesCommand } from "../../engine/commands/entityCommands";
import { fontStackFor, primaryFamily } from "../../engine/export/fontFamily";
import { readFileBytes, readTextFile } from "../../ipc/commands";
import { convertHost } from "../../io/convert/host";
import { couldNotReadMessage } from "./readFailure";
import type { CommandContext } from "../types";

/**
 * Every format IMPORT can read, as DATA — the mirror of `saveFormats.ts`.
 *
 * ⚠⚠ **The same request that produced the Save dropdown**: a new file type
 * should not mean a new command and a new menu entry. Save As got that half
 * first; this is the other, and the shapes are deliberately identical so the
 * next person only has to learn one.
 *
 * ⚠ **The per-format commands STAY.** `DXFIN`, `DWGIN` and `SVGIN` are how a
 * drafter NAMES the action (§11.1), and they run these same functions — so the
 * two routes cannot drift about what an import does or what it reports, which
 * is exactly what a second implementation would eventually get wrong.
 *
 * ⚠ **`IDENTIFY` is not in here, and that is the interesting part.** It is the
 * fallback for a file this list cannot read: `.rvt`, `.skp`, a PDF pretending to
 * be an SVG. §13.2 makes describing-and-refusing a real answer, and the door
 * that tells a drafter so should be the door they already opened.
 */
export interface ImportFormat {
  /** What a drafter calls it, and what the chooser's filter shows. */
  label: string;
  /** Lower-case, no dot. Several, because DWG's router also reads DXF. */
  extensions: readonly string[];
  /**
   * Read it in, and REPORT. The echoes are part of the format.
   *
   * @returns `true` when anything LANDED in the drawing. Every `false` has
   * already said why on the command line.
   *
   * ⛔⛔ **IMPORT closes the tab it minted on `false`** (decided 2026-10-03: IMPORT
   * always opens a new tab), so this answer decides whether a refused file
   * leaves an empty `DrawingN` behind claiming something opened. ⚠ A RETURN
   * rather than an inference from the drawing afterwards: the SVG row can add a
   * text style and the AI row a layer before deciding there is nothing to
   * place, so "did the drawing change" and "did the file arrive" are different
   * questions — and the compiler makes every row answer this one.
   */
  importFrom(ctx: CommandContext, path: string): Promise<boolean>;
}

/**
 * What an unsupported thing is CALLED, for the drafter.
 *
 * ⚠⚠ `io/svgImport.ts` stays a pure parser: it emits TOKENS, and the two it
 * writes itself happen to read like English. Everything else in that map is a
 * raw SVG element name (`filter`, `mask`), which is canonical and falls through
 * untouched.
 *
 * ⚠ The alternative — resolving the catalogue inside the parser — would have
 * meant importing the translator into a file that binds `t` twice: once as a
 * regex match and once as the PARAMETER OF A CURVE. Renaming a mathematical `t`
 * to satisfy a naming guard is the tail wagging the dog; keeping identity in
 * `io/` and display here is the same split `PRESET_LABELS` needed.
 */
const REASON_KEY: Record<string, StringKey> = {
  "rounded rectangle corners": "fileImport.reason.roundedCorners",
  "elliptical arcs (sampled)": "fileImport.reason.ellipticalArcs",
};

const reasonLabel = (token: string): string =>
  REASON_KEY[token] ? t(REASON_KEY[token]) : token;

/**
 * Every way an `.ai` is refused, as the sentence the drafter reads.
 *
 * ⚠ A `Record` over the UNION, not a ternary: a refusal added to `AiRefusal`
 * without a sentence here fails `tsc`, where the old two-way ternary sent every
 * new reason to whichever key sat in its else-branch.
 */
const AI_REFUSAL: Readonly<Record<AiRefusal, StringKey>> = {
  empty: "fileImport.refuse.aiEmpty",
  notPdf: "fileImport.refuse.aiNotPdf",
  postscript: "fileImport.refuse.aiPostScript",
  encrypted: "fileImport.refuse.aiEncrypted",
  damaged: "fileImport.refuse.aiDamaged",
  noPage: "fileImport.refuse.aiNoPage",
};

/** Read a text file, reporting the failure the way every importer here does. */
async function readOr(ctx: CommandContext, path: string): Promise<string | null> {
  try {
    return await readTextFile(path);
  } catch (err) {
    ctx.echo(couldNotReadMessage(path, err), "error");
    return null;
  }
}

export const IMPORT_FORMATS: readonly ImportFormat[] = [
  {
    label: "DXF",
    extensions: ["dxf"],
    /**
     * ⚠⚠ **`.dxf` NAMES TWO ENCODINGS, SO THE BYTES DECIDE AND NOT THE NAME.**
     *
     * A DXF is either the line-pair text everybody pictures or the same group
     * codes written as binary behind a 22-byte sentinel — one extension, and
     * nothing in the name says which. So this row reads the file and asks it,
     * exactly as OPEN's door asks `sniff`.
     *
     * ⚠ Before this, a binary DXF did not reach a refusal that named the
     * format: the desktop read is `std::fs::read_to_string`, which fails on
     * bytes that are not UTF-8, so the drafter got an encoding error about a
     * file Draft could have read.
     */
    async importFrom(ctx, path) {
      /*
       * ⚠⚠ **ONE path for both builds now (W1).** The browser used to read TEXT
       * here through a picker, so a binary DXF could not arrive at all and the
       * browser's DXF import was a second implementation that no desktop test
       * ran. `readFileBytes` reads what the drafter chose, and `mergeDxfBytes`
       * decides the encoding identically in both.
       */
      let bytes: Uint8Array;
      try {
        bytes = await readFileBytes(path);
      } catch (err) {
        ctx.echo(couldNotReadMessage(path, err), "error");
        return false;
      }
      // ⚠ The routing and BOTH merges live in `mergeImport.ts`, where a test can
      // drive them without a file. What is left here is the read. The merge itself — layer/block ordering, history, and §13.2's
      // per-line loss reporting — is shared with the DWG path either way,
      // because a converted DWG arrives as exactly this text.
      // ⚠⚠ BEFORE reading, the DWG and STEP rows' rule and for their reason: a
      // mesh's or a solid's plan outline is projected by the manifold kernel,
      // and a body read while it is still loading draws nothing in plan.
      const [{ dxfHoldsModels }, { mergeDxfAsync, mergeDxfBytes }, { canUseComputeWorker }, { isBinaryDxf, decodeTextDxf }] = await Promise.all([
        import("../../io/dxfImport"),
        import("./mergeImport"),
        import("../../engine/workers/computeClient"),
        import("../../io/dxfBinary"),
      ]);
      const holdsModels = dxfHoldsModels(bytes);
      if (holdsModels) await loadKernel();
      if (!holdsModels && !isBinaryDxf(bytes) && canUseComputeWorker()) {
        const decoded = decodeTextDxf(bytes);
        if ("text" in decoded) return mergeDxfAsync(ctx, decoded.text, "DXF");
      }
      return mergeDxfBytes(ctx, bytes, "DXF", path);
    },
  },
  {
    label: "DWG",
    extensions: ["dwg"],
    async importFrom(ctx, path) {
      /**
       * ⚠⚠ **No browser refusal any more (W1).** It refused because the preview
       * "cannot spawn a converter" — true, and beside the point: Draft reads DWG
       * ITSELF (`io/dwgImport.ts`), in both builds. Since 2026-10-19 no build
       * looks for a converter at all (ruled: Draft never runs an outside program
       * to open a file), so a DWG Draft's reader refuses is refused alike in both.
       */
      /**
       * ⚠⚠ **The routing moved to `readDwg.ts` and is now SHARED with OPEN's
       * door.** Nine drafter-visible outcomes — converter present, converter
       * absent with a native read, a `.dwg` that is really a DXF, encrypted,
       * truncated, a generation too old for Draft's own reader — was the most
       * branch-heavy path in this file, and OPEN needed every one of them.
       * A second copy would have drifted within a week.
       */
      const { readDwgInto } = await import("./readDwg");
      return readDwgInto(ctx, path, convertHost());
    },
  },
  {
    label: "3DM",
    extensions: ["3dm"],
    async importFrom(ctx, path) {
      // ⚠ No browser refusal (W1): the 3DM library is WebAssembly and runs in a tab,
      // and `readFileBytes` reads the file the drafter chose.
      let bytes: Uint8Array;
      try {
        bytes = await readFileBytes(path);
      } catch (err) {
        ctx.echo(couldNotReadMessage(path, err), "error");
        return false;
      }
      /**
       * ⚠⚠ **A DYNAMIC `import()`, AND IT IS THE WHOLE COST OF THE FORMAT.**
       *
       * `rhino3dm.wasm` is 2,658,201 bytes — 1,026,656 gzipped — against a
       * 4.26 MB first load. Reached statically it is **+65% raw on every drafter
       * who never opens a 3DM model**; reached here it is fetched the first
       * time one does. `lazyDeps.test.ts` fails if any module names the loader
       * with a static edge.
       *
       * ⚠ `threeDmImport` itself is imported normally: it names no package and
       * is a few kilobytes of mapping. **The heavy thing is the library, not the
       * reader**, and pretending otherwise would put a second module behind a
       * dynamic import for no measured reason.
       */
      const { loadThreeDm } = await import("../../io/threeDmLoader");
      // ⚠⚠ BEFORE reading, the STEP row's rule and for its reason: a closed
      // Brep's plan outline is projected by the manifold kernel, and a body
      // read while it is still loading gets none.
      await loadKernel();
      // ⚠ Everything after the read lives in `mergeThreeDm.ts`, where a test can
      // drive it without a file.
      /**
       * ⛔ The DRAWING's unit, so the model arrives at the size a drafter
       * measures — A7, and the STEP row's rule. Until 2026-09-23 this call had
       * no unit to pass and a millimetre model landed 25.4× too big in the
       * default inch drawing. `mergeThreeDm` states the conversion.
       */
      const drawingUnit = useSettingsStore.getState().units.baseUnit;
      const [{ importThreeDm }, { mergeThreeDm }] = await Promise.all([
        import("../../io/threeDmImport"),
        import("./mergeThreeDm"),
      ]);
      return mergeThreeDm(
        ctx,
        importThreeDm(bytes, () => ctx.nextId(), await loadThreeDm(), path, drawingUnit),
      );
    },
  },
  {
    label: "SVG",
    extensions: ["svg"],
    async importFrom(ctx, path) {
      const text = await readOr(ctx, path);
      if (text === null) return false;
      /*
       * ⚠⚠ **STYLES FIRST, exactly like the layers below, and for the same reason:**
       * an entity naming one has to find it. The ruling of 2026-09-16 (spec.md
       * §13.2): an imported string REUSES a style that already names its font
       * family, and only creates one when none does.
       *
       * ⚠ The match is on `primaryFamily` BOTH SIDES — never the raw stack. A style
       * holds a CSS stack and an SVG names one family; comparing those directly
       * would never match anything.
       *
       * ⚠⚠ **The ruling's accepted cost, recorded where it happens:** the match is
       * FUZZY. Two styles differing only in height both name that family, so which
       * one a string lands in is not predictable from the file. That is the price
       * of not minting a style per import, and it is why the echo below SAYS which
       * style was chosen rather than leaving it to be noticed.
       */
      const styleChoice = new Map<string, string>();
      const resolveStyle = (family: string): string => {
        const base = ctx.drawing.textStyle("Standard");
        const want = primaryFamily(family);
        // ⚠ The file named no font. That is not a failure and not a new style —
        // it is the drawing's own default, which is what a drafter would expect.
        if (!want) return base.id;
        
        const key = want.toLowerCase();
        const hit = ctx.drawing.textStyles().find((s) => primaryFamily(s.font).toLowerCase() === key);
        if (hit) {
          styleChoice.set(want, hit.name);
          return hit.id;
        }
        
        /*
         * ⚠ A style whose NAME is taken by one naming a different font: suffix
         * rather than collide. `addTextStyle` returns false for a taken id rather
         * than throwing, so a collision would silently land every string in
         * somebody else's style.
         */
        let id = want;
        for (let n = 2; ctx.drawing.textStyles().some((s) => s.id === id); n++) id = `${want} (${n})`;
        ctx.drawing.addTextStyle({
          id,
          name: id,
          // ⚠ A STACK, never the bare family — the same rule `STYLE` uses, so an
          // imported style is indistinguishable from one a drafter made.
          font: fontStackFor(want, base.font),
          height: base.height,
          widthFactor: base.widthFactor,
          obliqueAngle: base.obliqueAngle,
          bold: false,
          italic: false,
          underline: false,
        });
        styleChoice.set(want, id);
        return id;
      };
      const { importSvg } = await import("../../io/svgImport");
      const result = importSvg(text, () => ctx.nextId(), resolveStyle);
      if (!result) {
        // ⚠ A refusal with a REASON: the commonest way here is an `.ai` or a
        // PDF, which §13.2 lists in the same row as SVG and this cannot read.
        ctx.echo(
          t("fileImport.refuse.notSvg"),
          "error",
        );
        return false;
      }
      // ⚠ Same shape as the `.3dm` branch above and fixed with it: an SVG of
      // nothing but unsupported records said "no geometry" while holding a census
      // of exactly what it refused. `reasonLabel` because SVG's keys are Draft's
      // own reasons, where the 3DM format's are the drafter's own type names.
      if (!result.entities.length) {
        ctx.echo(t("fileImport.refuse.svgEmpty"), "error");
        for (const [what, count] of result.unsupported) {
          ctx.echo(t("fileImport.echo.notImported", { what: reasonLabel(what), count }), "error");
        }
        return false;
      }
      // Layers FIRST, so an entity naming one finds it. A group's name is the
      // layer's id AND its name — this project's convention for every named
      // table (§7.1) — so re-importing does not make two layers called "Walls".
      for (const name of result.layers) {
        if (!ctx.drawing.layer(name)) ctx.drawing.addLayer(makeLayer(name));
      }
      ctx.history.execute(new AddEntitiesCommand(ctx.drawing, result.entities, t("fileImport.use.svgLabel")));
      /**
       * ⚠⚠ **This line was a HARDCODED ENGLISH SENTENCE with a slash-plural**
       * — `Imported ${n} entity/entities` — built by concatenation, with the
       * full stop added in JavaScript. Three separate rules at once: untranslated
       * text on a drafter's screen, a `(s)`-class plural this repository has a
       * guard family for, and **punctuation around a substituted value, which
       * belongs to the LANGUAGE and not to the code**.
       *
       * ⚠ **No instrument saw it.** It is absent from `i18n-tail.txt` entirely,
       * so the census does not reach a template literal in this file. Found by
       * reading the reader while adding the channel below.
       */
      ctx.echo(
        tPlural("fileImport.echo.svgImported", result.entities.length, {
          layers: result.layers.length
            ? t("fileImport.echo.svgOnLayers", {
                layers: tPlural("count.layers", result.layers.length),
              })
            : "",
        }),
      );
      /**
       * §13.2's approximated channel, which this importer did not have. DXF
       * gained one on 2026-09-02 and SVG did not, though both resample through
       * the same function — a fix applied to one instance rather than to the
       * pattern.
       */
      /**
       * §13.2's SECOND channel, which this importer did not have until
       * 2026-09-05. A `<rect width="abc">` or a `<circle r="-3">` produced no
       * entity and no report at all, so the import announced success and the
       * shape was simply gone.
       *
       * ⚠ Ordered BEFORE `approximated`, matching `mergeImport.ts`'s order for
       * the DXF path — skipped, then approximated, then unsupported. The two
       * readers report the same three channels and should read the same way.
       *
       * ⚠ An ERROR, unlike `approximated`: a broken record produced nothing,
       * and the drafter's file is missing geometry it asked for.
       */
      for (const [what, count] of result.skipped) {
        ctx.echo(t("fileImport.echo.skipped", { what: reasonLabel(what), count }), "error");
      }
      if (result.approximated) {
        ctx.echo(tPlural("fileImport.echo.approximated", result.approximated));
      }
      for (const [what, count] of result.unsupported) {
        ctx.echo(t("fileImport.echo.notImported", { what: reasonLabel(what), count }), "error");
      }
      return true;
    },
  },
  {
    label: "AI",
    extensions: ["ai"],
    /**
     * ⚠⚠ **A ROUTE INTO THE PDF READER, BECAUSE A MODERN `.ai` IS A PDF** —
     * measured on both real files before this row was written, and confirmed
     * against poppler, which renders the same six paths from each. `aiImport.ts`
     * carries the measurement and the three things a `.ai` has that a PDF does
     * not: artwork layers, a private artwork stream that is most of the file,
     * and a PostScript-era form Draft cannot read.
     *
     * ⛔ **This makes `importPdf` REACHABLE for the first time.** Its own
     * docblock recorded, on 2026-09-10, that no command called it and that
     * every test of it was guarding a door nobody opened. That is no longer
     * true through this row — but only through this row, so PDF itself is still
     * underlay-only and the note there still holds for `.pdf`.
     */
    async importFrom(ctx, path) {
      // ⚠ No browser refusal (W1): pdf.js runs in a tab, as the underlay's does.
      let bytes: Uint8Array;
      try {
        bytes = await readFileBytes(path);
      } catch (err) {
        ctx.echo(couldNotReadMessage(path, err), "error");
        return false;
      }
      /**
       * ⚠⚠ **DYNAMIC, and it is the whole cost of this format.** pdf.js is
       * `+37.8% gzip` on a first load that never opens one — `pdfjsLoader.ts`
       * carries the measurement and `lazyDeps.test.ts` fails if any module
       * reaches it with a static edge. `aiImport` itself names no package.
       */
      const [{ loadPdfjs }, { importAi }] = await Promise.all([
        import("../../io/pdfjsLoader"),
        import("../../io/aiImport"),
      ]);
      const read = await importAi(bytes, () => ctx.nextId(), ctx.drawing.activeLayer, await loadPdfjs());

      if (!read.ok) {
        ctx.echo(t(AI_REFUSAL[read.refusal]), "error");
        return false;
      }
      const result = read.value;

      // Layers FIRST, so an entity naming one finds it — the SVG and 3DM rows'
      // rule and §7.1's convention: the name is the id.
      for (const name of result.layers) {
        if (!ctx.drawing.layer(name)) ctx.drawing.addLayer(makeLayer(name));
      }
      ctx.history.execute(
        new AddEntitiesCommand(ctx.drawing, result.entities, t("fileImport.use.aiLabel")),
      );
      ctx.echo(
        tPlural("fileImport.echo.aiImported", result.entities.length, {
          layers: result.layers.length
            ? t("fileImport.echo.aiOnLayers", {
                layers: tPlural("count.layers", result.layers.length),
              })
            : "",
        }),
      );
      /**
       * ⚠⚠ **THE RECEIPT, ALWAYS AND AT `info`.** The STEP row's ruling: a fact
       * stated every time is a receipt rather than a warning worn out, and a
       * conditional sentence makes its own absence meaningful — which here
       * would be the case where a drafter most needs to be told, since an `.ai`
       * that arrives looking complete is exactly the one they will trust.
       */
      ctx.echo(
        t("fileImport.lost.aiPrivateArtwork", {
          // ⚠ Rounded to a whole percent at the point of DISPLAY, never in the
          // reader: `privateArtworkBytes` is an exact figure a test can pin
          // against an independent reading of the file, and rounding it there
          // would throw that away to save an arithmetic here.
          percent: Math.round((100 * result.privateArtworkBytes) / bytes.length),
        }),
        "info",
      );
      if (result.layersEmpty) {
        ctx.echo(tPlural("fileImport.echo.aiLayersEmpty", result.layersEmpty), "info");
      }
      // ⚠ An ERROR, unlike the two above: geometry is on a layer the drafter
      // did not choose and their own file has a name for.
      if (result.layersUnnamed) {
        ctx.echo(tPlural("fileImport.echo.aiLayersUnnamed", result.layersUnnamed), "error");
      }
      /**
       * ⚠ The shared three channels in `mergeImport.ts`'s order — skipped, then
       * approximated, then unsupported — because every reader here reports the
       * same channels and they should read the same way. ⚠⚠ **Both real files
       * leave all three EMPTY**, so these lines have never fired on a `.ai`;
       * they are here because the reader underneath them can produce every one
       * and a channel that exists unreported is `§13.2`'s exact complaint.
       */
      for (const [what, count] of result.pdf.skipped) {
        ctx.echo(t("fileImport.echo.skipped", { what: reasonLabel(what), count }), "error");
      }
      if (result.pdf.approximated) {
        ctx.echo(tPlural("fileImport.echo.approximated", result.pdf.approximated));
      }
      for (const [what, count] of result.pdf.unsupported) {
        ctx.echo(t("fileImport.echo.notImported", { what: reasonLabel(what), count }), "error");
      }
      /**
       * §13.2's FOURTH channel, which only the PDF reader produces: geometry
       * Draft drew that the source does not show. ⚠ Reported through the same
       * sentence as `unsupported` would be WRONG — that says something did not
       * arrive and this says something extra did — so it takes its own key.
       */
      for (const [what, count] of result.pdf.overdrawn) {
        ctx.echo(t("fileImport.echo.overdrawn", { what: reasonLabel(what), count }), "error");
      }
      return result.entities.length > 0;
    },
  },
  {
    label: "IFC",
    extensions: ["ifc", "ifczip"],
    /**
     * ⚠⚠ **THE PART-21 READER IS STEP'S, AND SO IS THE REFUSAL MAP.** An IFC
     * file is ISO 10303-21, so `readIfcBodies` parses it with the kernel's
     * `parseStepFile` and the refusals it produces are the same keys a STEP
     * file's are. That is why `stepRefusal` is called here rather than a second
     * map being written: two maps over one parser's keys would drift, and the
     * day the kernel renames one only half of Draft would notice.
     *
     * **`.ifczip` archives** are unpacked via `extractIfcFromZip` (checking ZIP
     * magic bytes as well as extension) before entering `readIfcBodies`.
     */
    async importFrom(ctx, path) {
      const drawingUnit = useSettingsStore.getState().units.baseUnit;
      /**
       * ⚠ How many millimetres ONE DRAWING UNIT is. `unitScaleFactor` answers
       * the other way round, so this inverts it — and `unitless` refuses
       * rather than inventing a size, which lands as 1 and leaves the file's
       * own numbers alone. That is the honest answer for a drawing that has
       * declared no size for its units.
       */
      const perMm = unitScaleFactor("millimeters", drawingUnit);
      const { extractIfcFromZip, ifcBaseUnit, readIfcBodies } = await import("../../io/ifcImport");
      let text: string;
      const readZipPayload = async (): Promise<string | null> => {
        let bytes: Uint8Array;
        try {
          bytes = await readFileBytes(path);
        } catch (err) {
          ctx.echo(couldNotReadMessage(path, err), "error");
          return null;
        }
        const extracted = await extractIfcFromZip(bytes);
        if (!extracted.ok) {
          if (extracted.refusal === "noIfcEntry") {
            ctx.echo(stepRefusal("stepMissingSection", path), "error");
          } else {
            ctx.echo(t("fileImport.refuse.dwfCorruptZip", { file: path }), "error");
          }
          return null;
        }
        return extracted.text;
      };
      if (path.toLowerCase().endsWith(".ifczip")) {
        const extracted = await readZipPayload();
        if (extracted === null) return false;
        text = extracted;
      } else {
        const raw = await readOr(ctx, path);
        if (raw === null) return false;
        if (raw.startsWith("PK\x03\x04") || raw.startsWith("PK\x05\x06")) {
          const extracted = await readZipPayload();
          if (extracted === null) return false;
          text = extracted;
        } else {
          text = raw;
        }
      }

      const read = readIfcBodies(
        text,
        () => ctx.nextId(),
        ctx.drawing.activeLayer,
        perMm === null || perMm === 0 ? 1 : 1 / perMm,
        { include3D: true },
      );
      if (!read.ok) {
        ctx.echo(stepRefusal(read.refusal, path), "error");
        return false;
      }
      const { entities, report, metadata, entityIdsByStepId } = read.value;
      const { setDrawingIfcMetadata } = await import("../../state/ifcStore");
      setDrawingIfcMetadata(ctx.drawing.id, path, metadata, entityIdsByStepId);

      // The unit receipt, on the STEP row's rule: always, and at `info`.
      const fileUnit = ifcBaseUnit(report.lengthUnit);
      if (!report.lengthUnit) {
        ctx.echo(t("fileImport.echo.ifcUnitUnknown"), "info");
      } else if (fileUnit) {
        ctx.echo(
          t("fileImport.echo.ifcUnit", {
            fileUnit: unitName(fileUnit),
            drawingUnit: unitName(drawingUnit),
          }),
          "info",
        );
      } else {
        ctx.echo(
          t("fileImport.echo.ifcUnitFactor", {
            factor: String(report.lengthUnit.millimetres),
            drawingUnit: unitName(drawingUnit),
          }),
          "info",
        );
      }

      if (entities.length > 0) {
        ctx.history.execute(
          new AddEntitiesCommand(ctx.drawing, entities as never, t("fileImport.use.ifcLabel")),
        );
        ctx.echo(tPlural("fileImport.echo.ifcImported", entities.length, { file: path }));
      } else {
        /**
         * ⚠⚠ **A FILE THAT READ FINE AND DREW NOTHING IS NOT A REFUSAL.** Every
         * IFC model whose bodies are tessellated meshes lands here, and so does
         * a property-set library — three of the nineteen files on this machine
         * are exactly that. Saying nothing would make a clean read look like a
         * failure that produced no message.
         */
        ctx.echo(
          t("fileImport.echo.ifcNothingDrawn", { file: path, products: report.products }),
          "error",
        );
      }

      /**
       * ⚠⚠ **OUTSIDE the placed branch, on the STEP row's hard-won rule.** A
       * model that drew nothing still lost its property sets and its spatial
       * tree, and those are the sentences that tell a drafter their data is
       * still in the file rather than gone.
       */
      if ((report.solidsPlaced ?? 0) === 0) {
        ctx.echo(t("fileImport.lost.ifcPlanOnly"), "info");
      }
      if (report.extrusionsFlattened > 0) {
        ctx.echo(tPlural("fileImport.echo.ifcFlattened", report.extrusionsFlattened), "info");
      }
      if (report.propertySets > 0) {
        ctx.echo(
          t("fileImport.lost.ifcPropertySets", {
            sets: report.propertySets,
            properties: report.properties,
          }),
          "error",
        );
      }
      if (report.spatialElements > 0) {
        ctx.echo(t("fileImport.lost.ifcSpatial", { count: report.spatialElements }), "error");
      }
      if (report.productsNotInPlane > 0) {
        ctx.echo(tPlural("fileImport.echo.ifcNotInPlane", report.productsNotInPlane), "error");
      }
      /**
       * ⚠ `error`, not `info`. A shape that did not arrive is visibly absent; a
       * TEXT value that is subtly wrong looks like data and gets quoted.
       */
      if (report.undecodedEscapes > 0) {
        ctx.echo(tPlural("fileImport.echo.ifcUndecodedEscape", report.undecodedEscapes), "error");
      }
      // ⚠ By the FILE's own entity names, commonest first, so a drafter can
      // search their model for what did not arrive.
      for (const [what, count] of report.itemsNotRead) {
        ctx.echo(t("fileImport.echo.ifcNotRead", { what, count }), "error");
      }
      /**
       * ⚠ A model that read cleanly and DREW NOTHING answers `false` too. It is
       * not a refusal, and the sentences above say so — but there is nothing to
       * look at, and a new tab for it would be an empty drawing claiming
       * something opened. The command line keeps every word of the report.
       */
      return entities.length > 0;
    },
  },
  {
    label: "STEP",
    extensions: ["step", "stp"],
    /**
     * ⚠⚠ **STEP does not go through `convertToDxf`, and cannot.** Every other
     * foreign format here becomes DXF first; a STEP body is a triangle mesh with
     * no parametric history and there is no DXF trip it survives. Adding "step"
     * to `IMPORTABLE` would route solids into a converter that discards them —
     * worse than a refusal, because it would look like it worked. The 3DM row
     * above set the precedent for a format that reads directly.
     */
    async importFrom(ctx, path) {
      const text = await readOr(ctx, path);
      if (text === null) return false;

      // ⚠⚠ BEFORE reading, not after. The plan outline is projected by the
      // manifold kernel, and a body imported while it is still loading gets an
      // EMPTY plan — a good mesh that draws nothing, which is the second of the
      // two invisible-body paths `stepImport.ts` describes. Awaiting here is
      // what makes `report.planUnavailable` a diagnostic rather than a routine
      // outcome.
      await loadKernel();

      const [{ readStepBodies, stepBaseUnit, stepUnitFactor }, { stepEntitiesFor }] = await Promise.all([
        import("../../io/stepImport"),
        import("../../io/stepSurfaces"),
      ]);
      const read = readStepBodies(text, path);
      if (!read.ok) {
        ctx.echo(stepRefusal(read.refusal, path), "error");
        return false;
      }
      const { solids, report } = read.value;

      /**
       * §13.2's RECEIPT — what this file was drawn in, and what it became.
       *
       * ## ⚠⚠ ALWAYS, AND `info` RATHER THAN `error`
       *
       * Those look like they conflict with this repository's other rule — the
       * one `mtextWrapped` was narrowed for, that **a warning firing on
       * everything is one a drafter learns to skip.** They are answered on
       * different axes: **a fact stated every time is not a warning worn out,
       * it is a receipt.** *"This file was drawn in inches"* is the same kind of
       * sentence as *"6 files packaged"*, and neither should shout.
       *
       * ⚠ **Deliberately NOT conditional on the units differing.** A conditional
       * sentence makes its own absence meaningful — and its absence would be the
       * case where nothing seemed to happen, **which is exactly when a drafter
       * needs to know a conversion ran.**
       *
       * ⚠⚠ The names come from `unitName()`, keyed and translated, mapped
       * from the FACTOR. ⛔ They came from `baseUnitName()` until 2026-09-23 —
       * the CAPITALISED dropdown form, so STEP and IFC said *"drawn in
       * Millimeters … converted it to Inches"* while 3DM said *"millimeters"*.
       * The file's own token is a raw STEP string with a space in it — `"MILLI METRE"` — which reads as a typo in our software rather
       * than a fact about their file. The kernel says as much beside the field:
       * *"For the report, not for maths."*
       */
      const drawingUnit = useSettingsStore.getState().units.baseUnit;
      const fileUnit = stepBaseUnit(report.lengthUnit);
      const factor = stepUnitFactor(report.lengthUnit);
      if (fileUnit)
        ctx.echo(
          t("fileImport.echo.stepUnit", {
            fileUnit: unitName(fileUnit),
            drawingUnit: unitName(drawingUnit),
          }),
          "info",
        );
      else if (factor !== null)
        // ⚠ A unit Draft has no word for — `MICRO METRE` is legal STEP. The
        // factor is stated instead of the token: a number is true in every
        // language, and it is the thing that actually determined the scale.
        ctx.echo(
          t("fileImport.echo.stepUnitFactor", {
            factor: String(factor),
            drawingUnit: unitName(drawingUnit),
          }),
          "info",
        );

      /**
       * ⚠⚠ **THREE DIFFERENT FACTS, and the early return here told a drafter the
       * wrong one of them.** Measured on `nist-ftc-11-mm.stp`, which meshes 4 of
       * its 6 faces and has its body withheld:
       *
       * > *"was read, but none of its 2 surfaces could be built."*
       *
       * ⚠ **Two independent falsehoods in one sentence.** FOUR were built, not
       * none; and the file has SIX faces, not two — `facesRefused` was being
       * rendered in a slot the sentence calls a total.
       *
       * ⚠⚠ **And `step.lost.incompleteBodyWithheld` was in `report.lost` on that
       * very file, saying exactly the right thing, and never reached the screen**
       * — the `return` below the echo skipped the loss loop. The catalogue's own
       * note beside those keys warns against this outcome in these words:
       * *"withholding the mesh while lying about the count would be the same
       * failure one level down."*
       *
       * ⚠ **No catalogue string changed.** The English was right in every case;
       * only which one was said, and what number it carried, were wrong.
       */
      // ⚠ Declared out here so the loss loop below can ask whether the exact
      // surfaces were kept — which decides WHICH of two sentences is true.
      let built: ReturnType<typeof stepEntitiesFor> | null = null;
      if (solids.length === 0) {
        if (report.facesRefused === 0) {
          // No solids and nothing refused: an assembly structure or a drawing.
          ctx.echo(t("fileImport.echo.stepNoSolids", { file: path }), "info");
        } else if (report.facesMeshed === 0) {
          // ⚠ The TOTAL, not the refused count. With nothing meshed the two are
          // the same number — which is exactly why passing the wrong one read as
          // correct — but the slot is named `faces` and the sentence says "its
          // {faces} surfaces", so it must be given the figure it names.
          ctx.echo(
            t("fileImport.echo.stepBodiesNotBuilt", {
              file: path,
              faces: report.facesMeshed + report.facesRefused,
            }),
            "error",
          );
        }
        // ⚠⚠ The remaining case — some faces built, body withheld — deliberately
        // has NO headline. `step.lost.incompleteBodyWithheld` is its sentence and
        // the loop below says it. `stepBodiesNotBuilt` would claim none could be
        // built over four that were, which is the defect this replaces.
      } else {
        /**
         * ⚠⚠ **THROUGH `stepEntitiesFor`, which reads the exact surfaces too.**
         * Until this line a STEP import produced meshes and nothing else, and
         * `step.lost.exactSurfaces` — *"curved faces are approximated by
         * triangles, not held as exact surfaces"* — was true of every import
         * Draft had ever done.
         *
         * ⚠ **An OPEN shell becomes a SURFACE and a closed one a SOLID**, from
         * the record's own type. A sheet body handed to `SolidEntity` would be a
         * solid with no inside, and every question about its volume would get a
         * number instead of a refusal — which is what the "both" ruling
         * exists to prevent.
         *
         * ⚠ A body whose exact faces cannot be read still arrives, mesh-only:
         * the mesh is what draws, and refusing an import over the surfaces would
         * be worse than the degradation the report already names.
         *
         * ⛔⛔ **`read.value` IS HANDED OVER, NOT RE-READ.** `stepEntitiesFor`
         * used to take the text alone and run `readStepBodies` again, so every
         * STEP import parsed and meshed the whole file twice and kept one. The
         * mesh-only fallback that sat here (`built?.entities ?? entitiesFor(…)`)
         * went with it: it caught only that SECOND read refusing where the first
         * had not. See `stepImportSingleRead.test.ts`.
         */
        /**
         * ⚠⚠ The DRAWING's unit, so the part arrives at the size a drafter
         * measures. `DEFAULT_UNITS.baseUnit` is inches and most STEP files are
         * millimetres, **so this is the ordinary path and not a special case**.
         */
        built = stepEntitiesFor(
          read.value,
          text,
          path,
          () => ctx.nextId(),
          ctx.drawing.activeLayer,
          useSettingsStore.getState().units.baseUnit,
        );
        const entities = built.entities;
        ctx.history.execute(
          new AddEntitiesCommand(ctx.drawing, entities as never, t("fileImport.use.stepLabel")),
        );
        ctx.echo(tPlural("fileImport.echo.stepImported", entities.length, { file: path }));
        // ⛔ Directly under the count, and only here: it describes bodies that
        // WERE placed. See `stepToleranceLines`.
        for (const line of stepToleranceLines(
          report.bodiesOverTolerance,
          report.requestedTolerance,
          drawingUnit,
        ))
          ctx.echo(line, "info");
      }

      // §13.2's honesty rule: name what did not come through, in the drafter's
      // language rather than the kernel's identifiers.
      //
      // ⚠⚠ OUTSIDE the branch, which is the whole fix. A withheld body is not
      // "nothing happened", and these keys are the only thing that tells a
      // drafter which of the two silences they are looking at.
      /**
       * ⚠⚠ **`step.lost.exactSurfaces` STOPPED BEING TRUE THE MOMENT DRAFT KEPT
       * THEM**, and it went on firing for an hour inside the commit that fixed
       * the loss. *"Curved faces are approximated by triangles, **not held as
       * exact surfaces**"* — at ERROR severity, on a file whose 144 exact
       * surfaces were sitting on the entity. **A drafter reading it would
       * re-export from their CAD system to recover something Draft already had.**
       *
       * ⚠ **Half of it stayed true**, which is why the key is REPLACED rather
       * than filtered: the picture IS still a tessellation, and `worstDeviation`
       * is what quantifies it. Dropping the sentence would have traded a false
       * statement for a missing one.
       *
       * ⚠⚠ **Per import, not permanent.** The old sentence is exactly right when
       * the exact read fails — a geometry-only file, or a surface kind the reader
       * refuses — so BOTH keys stay and the condition chooses.
       *
       * ⚠ **`bodiesWithoutFaces === 0` is UNTESTED, and deliberately kept.**
       * Mutating it away passes every test here, and no fixture can reach it:
       * `readStepFaces` is all-or-nothing, so a partial face read cannot happen,
       * and the only way a placed body lacks faces is if the KERNEL found a body
       * this file's own shell scan did not. **That is a disagreement between two
       * readers rather than a property of any file** — unfixturable without
       * faking one of them, and precisely the case worth defending, since it is
       * the one where the two halves of this import have stopped agreeing.
       */
      const keptSurfaces =
        built !== null && built.exactFaces > 0 && built.bodiesWithoutFaces === 0;
      for (const key of report.lost) {
        if (key === "step.lost.exactSurfaces" && keptSurfaces) {
          ctx.echo(t("fileImport.lost.stepSurfacesKept"), "info");
          continue;
        }
        ctx.echo(stepLoss(key, path), "error");
      }

      // ⚠⚠ INSIDE the placed case ONLY, and it did not move with the loop above.
      // Its English is *"{count} FURTHER body could not be built"* and the
      // catalogue names it the MIXED file — both presume something was placed.
      // Echoing it where nothing was would be a new false sentence in place of
      // the one just removed.
      if (solids.length > 0 && report.bodiesWithoutGeometry > 0) {
        ctx.echo(
          tPlural("fileImport.echo.stepBodiesDropped", report.bodiesWithoutGeometry),
          "error",
        );
      }
      // ⚠ The IFC row's rule: a file with no solids is not refused, and leaves
      // nothing to look at.
      return built !== null && built.entities.length > 0;
    },
  },
  {
    label: "STL",
    extensions: ["stl"],
    /**
     * ⚠⚠ **DRAFT HAS WRITTEN STL SINCE `STLOUT` SHIPPED AND COULD NOT READ ONE.**
     * `sniff` names `stl` and `stl-binary`, `importExtensionFor` answered `null`
     * for both, and a drafter handed back the file Draft itself had just written
     * was told Draft had no importer for it.
     *
     * ⚠ **BYTES, not text, because half the format is binary** — and the binary
     * half is the common one. ⚠ The browser used to read TEXT here and refuse
     * the binary half as "needs the desktop"; since W1 it reads the bytes the
     * drafter chose, so both halves are one path in both builds.
     */
    async importFrom(ctx, path) {
      let bytes: Uint8Array;
      try {
        bytes = await readFileBytes(path);
      } catch (err) {
        ctx.echo(couldNotReadMessage(path, err), "error");
        return false;
      }

      const { readStl, meshEntitiesFor } = await import("../../io/meshImport");
      const read = readStl(bytes);
      if (!read.ok) {
        if (read.refusal.kind === "stlShortOfCount") {
          ctx.echo(
            t("fileImport.refuse.stlShortOfCount", {
              file: path,
              declared: read.refusal.declared,
              holds: read.refusal.holds,
            }),
            "error",
          );
        } else {
          ctx.echo(t("fileImport.refuse.notStl", { file: path }), "error");
        }
        return false;
      }
      return placeMesh(ctx, path, read.value, "fileImport.use.stlLabel", meshEntitiesFor);
    },
  },
  {
    label: "OBJ",
    extensions: ["obj"],
    /**
     * ⚠ **TEXT, so it works in the browser preview**, and it goes through the
     * same `readOr` every other text importer here uses.
     */
    async importFrom(ctx, path) {
      const text = await readOr(ctx, path);
      if (text === null) return false;
      const { readObj, meshEntitiesFor } = await import("../../io/meshImport");
      const read = readObj(text);
      if (!read.ok) {
        ctx.echo(t("fileImport.refuse.notObj", { file: path }), "error");
        return false;
      }
      return placeMesh(ctx, path, read.value, "fileImport.use.objLabel", meshEntitiesFor);
    },
  },
  {
    label: "PLY",
    extensions: ["ply"],
    async importFrom(ctx, path) {
      let bytes: Uint8Array;
      try {
        bytes = await readFileBytes(path);
      } catch (err) {
        ctx.echo(couldNotReadMessage(path, err), "error");
        return false;
      }
      const { readPly } = await import("../../io/plyImport");
      const read = readPly(bytes);
      if (!read.ok) {
        ctx.echo(
          t(
            read.refusal === "truncated"
              ? "fileImport.refuse.plyTruncated"
              : "fileImport.refuse.notPly",
            { file: path },
          ),
          "error",
        );
        return false;
      }
      const { meshEntitiesFor } = await import("../../io/meshImport");
      return placeMesh(ctx, path, read.value, "fileImport.use.plyLabel", meshEntitiesFor);
    },
  },
  {
    label: "GLTF",
    extensions: ["glb", "gltf"],
    async importFrom(ctx, path) {
      let bytes: Uint8Array;
      try {
        bytes = await readFileBytes(path);
      } catch (err) {
        ctx.echo(couldNotReadMessage(path, err), "error");
        return false;
      }
      const { readGltf } = await import("../../io/gltfImport");
      const read = readGltf(bytes);
      if (!read.ok) {
        ctx.echo(
          t(
            read.refusal === "unsupportedVersion"
              ? "fileImport.refuse.gltfVersion"
              : "fileImport.refuse.notGltf",
            { file: path },
          ),
          "error",
        );
        return false;
      }
      const { meshEntitiesFor } = await import("../../io/meshImport");
      return placeMesh(ctx, path, read.value, "fileImport.use.gltfLabel", meshEntitiesFor);
    },
  },
  {
    label: "USD",
    extensions: ["usd", "usda", "usdc", "usdz"],
    async importFrom(ctx, path) {
      let bytes: Uint8Array;
      try {
        bytes = await readFileBytes(path);
      } catch (err) {
        ctx.echo(couldNotReadMessage(path, err), "error");
        return false;
      }
      const { readUsd } = await import("../../io/usdImport");
      const read = await readUsd(bytes);
      if (!read.ok) {
        ctx.echo(t("fileImport.refuse.notUsd", { file: path }), "error");
        return false;
      }
      const { meshEntitiesFor } = await import("../../io/meshImport");
      return placeMesh(ctx, path, read.value, "fileImport.use.usdLabel", meshEntitiesFor);
    },
  },
  {
    label: "FBX",
    extensions: ["fbx"],
    async importFrom(ctx, path) {
      let bytes: Uint8Array;
      try {
        bytes = await readFileBytes(path);
      } catch (err) {
        ctx.echo(couldNotReadMessage(path, err), "error");
        return false;
      }
      const { readFbx } = await import("../../io/fbxImport");
      const read = await readFbx(bytes);
      if (!read.ok) {
        ctx.echo(t("fileImport.refuse.notFbx", { file: path }), "error");
        return false;
      }
      const { meshEntitiesFor } = await import("../../io/meshImport");
      return placeMesh(ctx, path, read.value, "fileImport.use.fbxLabel", meshEntitiesFor);
    },
  },
  {
    label: "DWF",
    extensions: ["dwf", "dwfx"],
    async importFrom(ctx, path) {
      let bytes: Uint8Array;
      try {
        bytes = await readFileBytes(path);
      } catch (err) {
        ctx.echo(couldNotReadMessage(path, err), "error");
        return false;
      }
      const { readDwf } = await import("../../io/dwfImport");
      const read = await readDwf(bytes, () => ctx.nextId(), ctx.drawing.activeLayer);
      if (!read.ok) {
        const key: StringKey =
          read.refusal === "corruptZip"
            ? "fileImport.refuse.dwfCorruptZip"
            : read.refusal === "empty"
              ? "fileImport.refuse.dwfEmpty"
              : "fileImport.refuse.notDwf";
        ctx.echo(t(key, { file: path }), "error");
        return false;
      }
      const res = read.value;
      if (res.entities.length === 0) {
        ctx.echo(t("fileImport.refuse.dwfEmpty", { file: path }), "error");
        return false;
      }
      ctx.history.execute(
        new AddEntitiesCommand(ctx.drawing, res.entities as never, t("fileImport.use.dwfLabel")),
      );
      ctx.echo(
        tPlural("fileImport.echo.dwfImported", res.entities.length, {
          file: path,
          pages: tPlural("underlay.count.pages", res.pages),
        }),
      );
      for (const [what, count] of res.skipped) {
        ctx.echo(t("fileImport.echo.skipped", { what: reasonLabel(what), count }), "error");
      }
      for (const [what, count] of res.unsupported) {
        ctx.echo(t("fileImport.echo.notImported", { what: reasonLabel(what), count }), "error");
      }
      return true;
    },
  },
  {
    label: "IGES",
    extensions: ["igs", "iges"],
    async importFrom(ctx, path) {
      let text: string;
      try {
        text = await readTextFile(path);
      } catch (err) {
        ctx.echo(couldNotReadMessage(path, err), "error");
        return false;
      }
      const { readIges } = await import("../../io/igesIo");
      const read = readIges(text, () => ctx.nextId(), ctx.drawing.activeLayer);
      if (!read.ok) {
        ctx.echo(
          t(
            read.refusal === "empty" ? "fileImport.refuse.igesEmpty" : "fileImport.refuse.notIges",
            { file: path },
          ),
          "error",
        );
        return false;
      }
      if (read.entities.length === 0) {
        ctx.echo(t("fileImport.refuse.igesEmpty", { file: path }), "error");
        return false;
      }
      ctx.history.execute(
        new AddEntitiesCommand(ctx.drawing, read.entities as never, t("fileImport.use.igesLabel")),
      );
      ctx.echo(
        tPlural("fileImport.echo.igesImported", read.entities.length, { file: path }),
      );
      return true;
    },
  },
  {
    label: "3MF",
    extensions: ["3mf"],
    async importFrom(ctx, path) {
      let bytes: Uint8Array;
      try {
        bytes = await readFileBytes(path);
      } catch (err) {
        ctx.echo(couldNotReadMessage(path, err), "error");
        return false;
      }
      const { read3mf } = await import("../../io/threeMfIo");
      const read = await read3mf(bytes);
      if (!read.ok) {
        const key: StringKey =
          read.refusal === "corruptZip"
            ? "fileImport.refuse.threeMfCorruptZip"
            : read.refusal === "empty"
              ? "fileImport.refuse.threeMfEmpty"
              : "fileImport.refuse.not3mf";
        ctx.echo(t(key, { file: path }), "error");
        return false;
      }
      const { meshEntitiesFor } = await import("../../io/meshImport");
      return placeMesh(ctx, path, read.value, "fileImport.use.threeMfLabel", meshEntitiesFor);
    },
  },
];

/**
 * **What both mesh rows do with what they read — one place, so they cannot
 * disagree about what an import SAYS.**
 *
 * ⚠⚠ The channels in `mergeImport.ts`'s order — skipped, then approximated,
 * then unsupported — because every reader in this file reports the same channels
 * and should read the same way. There is no `approximated` channel here: neither
 * format holds a curve, so nothing is resampled.
 *
 * ⚠ **The empty case reports its census**, which is the fix four import paths in
 * this file needed as a family: a file made entirely of records Draft cannot
 * represent used to say *"contained no geometry"* while holding the count and
 * the name of every one of them.
 */
function placeMesh(
  ctx: CommandContext,
  path: string,
  read: MeshBodies,
  label: StringKey,
  meshEntitiesFor: typeof import("../../io/meshImport").meshEntitiesFor,
): boolean {
  const { bodies, report, materials } = read;

  if (!bodies.length) {
    ctx.echo(t("fileImport.refuse.meshEmpty", { file: path }), "error");
    for (const [what, count] of report.skipped) {
      ctx.echo(t("fileImport.echo.skipped", { what: reasonLabel(what), count }), "error");
    }
    for (const [what, count] of report.unsupported) {
      ctx.echo(t("fileImport.echo.notImported", { what: reasonLabel(what), count }), "error");
    }
    return false;
  }

  if (materials && materials.length > 0) {
    for (const mat of materials) ctx.drawing.setMaterial(mat);
  }

  const entities = meshEntitiesFor(bodies, path, () => ctx.nextId(), ctx.drawing.activeLayer);
  ctx.history.execute(new AddEntitiesCommand(ctx.drawing, entities as never, t(label)));
  ctx.echo(
    tPlural("fileImport.echo.meshImported", entities.length, {
      file: path,
      triangles: tPlural("count.triangles", report.triangles),
    }),
  );
  if (materials && materials.length > 0) {
    ctx.echo(tPlural("fileImport.echo.threeDmMaterials", materials.length));
  }

  for (const [what, count] of report.skipped) {
    ctx.echo(t("fileImport.echo.skipped", { what: reasonLabel(what), count }), "error");
  }
  for (const loss of report.lost) ctx.echo(meshLoss(loss, path), meshLossLevel(loss));
  for (const [what, count] of report.unsupported) {
    ctx.echo(t("fileImport.echo.notImported", { what: reasonLabel(what), count }), "error");
  }
  return entities.length > 0;
}

/**
 * A mesh loss as a sentence.
 *
 * ⚠⚠ **A `switch` over a closed union with no `default`**, so a loss kind added
 * to `meshImport.ts` is a compile error here rather than a loss that silently
 * never reaches a drafter. `STEP_LOSS`'s `Record` cannot do that — an unmapped
 * key there falls through to a sentence naming the key — and the difference is
 * that these carry NUMBERS, which a lookup table has nowhere to put.
 */
function meshLoss(loss: MeshLoss, file: string): string {
  switch (loss.kind) {
    case "parametric":
      return t("fileImport.lost.meshParametric");
    case "noUnits":
      return t("fileImport.lost.meshNoUnits", { file });
    case "normalsDisagree":
      return tPlural("fileImport.lost.meshNormalsDisagree", loss.count, { file });
    case "openEdges":
      return tPlural("fileImport.lost.meshOpenEdges", loss.count);
    case "stlTruncated":
      return t("fileImport.lost.stlTruncated", {
        file,
        declared: loss.declared,
        found: loss.found,
      });
    case "stlTrailing":
      return t("fileImport.lost.stlTrailingBytes", { file, bytes: loss.bytes });
  }
}

/**
 * ⚠⚠ **`parametric` and `noUnits` are `info`, and the rest are `error`.**
 *
 * `fileImport.echo.stepUnit`'s reasoning, applied to the pair that fires on every
 * mesh import: **a fact stated every time is not a warning worn out, it is a
 * receipt.** *"Neither format records units"* is true of the format rather than
 * of the drafter's file, and shouting it on every import is how a drafter learns
 * to skip the two lines that matter underneath it.
 *
 * ⚠ The others describe THIS file and nothing else — a contradiction inside it,
 * or bytes it holds that Draft did not read — and they are errors.
 */
function meshLossLevel(loss: MeshLoss): "info" | "error" {
  return loss.kind === "parametric" || loss.kind === "noUnits" ? "info" : "error";
}

/**
 * A kernel refusal as a sentence a drafter can read.
 *
 * ⚠⚠ **MAPPED, never rendered.** The kernel's keys are that package's
 * identifiers and are right for it; passing one to `t()` would put an
 * untranslated string from another repository on the command line, and the day
 * it is renamed Draft's UI breaks with no compiler in between.
 *
 * ⚠ **An unmapped key REFUSES LOUDLY rather than falling through to the raw
 * identifier.** Measured over 23 real files, exactly three of the kernel's
 * nineteen `step*` refusals ever fire — and one of them, `polygonNotSimple`, is
 * not a `step*` key at all, so a mapping keyed on that prefix would have missed
 * it on a file that exists today. That is the argument for this being a refusal
 * and not a passthrough.
 */
function stepRefusal(refusal: unknown, file: string): string {
  const { key, params } = (refusal ?? {}) as { key?: string; params?: { expected?: unknown } };
  /**
   * ⛔ **ONE KEY, TWO FACTS.** Since kernel `8f2de70` (pin `73ec76e`) a REAL that
   * overflows a double — `1.E400` — is refused where it is read, as
   * `stepUnexpectedToken` with `expected: "a finite number"`. That key's
   * sentence says the file *ends part-way through a record*, which is false of
   * a complete file with one impossible number in it — measured, it is what a
   * drafter was told. The kernel's `expected` is the only thing that tells the
   * two apart; `stepNumberNotFinite.test.ts` pins that phrase, so a rewording
   * upstream fails there rather than silently restoring the false sentence.
   */
  if (key === "geometry.refuse.stepUnexpectedToken" && params?.expected === "a finite number")
    return t("fileImport.refuse.stepNumberNotFinite", { file });
  const mapped = STEP_REFUSAL[key ?? ""];
  // ⚠ The FILE is named in every one of these. A drafter importing several
  // parts needs to know which of them Draft could not read, and the unmapped
  // case needs it most — it is the one nobody has seen and will be reported.
  return mapped ? t(mapped, { file }) : t("fileImport.refuse.stepUnmapped", { key: String(key), file });
}

const STEP_REFUSAL: Record<string, StringKey> = {
  "geometry.refuse.stepUnexpectedToken": "fileImport.refuse.stepUnexpectedToken",
  "geometry.refuse.stepUnresolvedReference": "fileImport.refuse.stepUnresolvedReference",
  "geometry.refuse.polygonNotSimple": "fileImport.refuse.stepFaceNotSimple",
  // ⚠ Arrived with the kernel pin move to `75c421ea` (2026-09-17). Mapped on
  // arrival rather than left to `stepUnmapped`: a trimmed NURBS face is ordinary
  // in a real STEP file, so this is a case a drafter reaches, not a signal nobody
  // has seen. `stepUnmapped` stays the right answer for the ones nobody has.
  "geometry.refuse.trimRunsAlongSeam": "fileImport.refuse.stepTrimAlongSeam",
  /**
   * ⚠⚠ **All three found by running the kernel's part-21 reader over the 19 IFC
   * files on this machine**, 9 of which are ifcopenshell's deliberately
   * malformed conformance fixtures. Each fired `stepUnmapped` — a raw kernel
   * identifier shown to a drafter — and each is now a sentence.
   *
   * ⚠ This is the `stepUnmapped` safety net doing exactly its job and being
   * READ: the fallback is not silent, so the gap was visible the moment a
   * corpus existed that could reach it. What was missing was the corpus, and
   * Draft's STEP fixtures could not supply one because they are all valid.
   */
  "geometry.refuse.stepMissingSection": "fileImport.refuse.stepMissingSection",
  "geometry.refuse.stepDuplicateInstance": "fileImport.refuse.stepDuplicateInstance",
  "geometry.refuse.stepUnexpectedCharacter": "fileImport.refuse.stepUnexpectedCharacter",
};

/** A kernel loss key as Draft's own sentence, on the same rule. */
function stepLoss(key: string, file: string): string {
  const mapped = STEP_LOSS[key];
  return mapped ? t(mapped, { file }) : t("fileImport.refuse.stepUnmapped", { key, file });
}

/**
 * ⚠⚠ **`unitNotApplied` WAS MAPPED HERE AND THE KERNEL HAD ALREADY DELETED IT.**
 *
 * The note that stood here defended the mapping well: *"nothing in 23 files
 * fires it, and it is the deliberate exception to 'no sentences for signals
 * nobody has seen' — a units failure is the one SILENT WRONG ANSWER in the
 * set."* Every word of that is true about the SIGNAL. **The kernel stopped
 * emitting it, so the mapping had no subject.**
 *
 * ⚠ *A reason for a mapping outliving the thing it maps is harder to remove
 * than an unexplained one, because the prose defends it.* I read that
 * justification and accepted it without checking whether the kernel could still
 * produce the signal — a diagnosis taken from a message rather than a source.
 *
 * ⚠⚠ **And I confirmed the deletion the wrong way once**: grepped the installed
 * package, found the string, and called it emitted. **The hit was in a comment
 * saying it had been deleted.** The check that works is the PUSH SITE —
 * `lost.push("step.lost.…")` — not the name appearing somewhere in the file.
 *
 * ⚠ An unmapped key is not silent: `stepLoss` falls back to
 * `fileImport.refuse.stepUnmapped`, which names the key. That is the safety net
 * the old note was really arguing for, and it was already here.
 */
export const STEP_LOSS: Readonly<Record<string, StringKey>> = {
  "step.lost.parametricHistory": "fileImport.lost.stepParametricHistory",
  "step.lost.exactSurfaces": "fileImport.lost.stepExactSurfaces",
  "step.lost.closedShellHasCracks": "fileImport.lost.stepShellHasCracks",
  "step.lost.refusedFaces": "fileImport.lost.stepRefusedFaces",
  "step.lost.openShellHasNoVolume": "fileImport.lost.stepOpenShellHasNoVolume",
  "step.lost.nothingMeshed": "fileImport.lost.stepNothingMeshed",
  "step.lost.incompleteBodyWithheld": "fileImport.lost.stepIncompleteBody",
  // ⚠ Arrived with the kernel pin move to `73ec76e` (2026-09-23): curves, points
  // or surfaces outside every body — a wireframe, construction geometry — which
  // the reader does not import. Fires on `nist-ftc-06-inch.stp` (#95, 107
  // curves). Until mapped, a drafter was told Draft "cannot read" a file it had
  // read and placed. `stepLossMap.test.ts` now fails on the next addition.
  "step.lost.looseGeometry": "fileImport.lost.stepLooseGeometry",
};

/**
 * ⛔⛔ **PLACED BODIES DRAWN LESS ACCURATELY THAN THE IMPORT ASKED FOR — which
 * until 2026-09-23 were placed with nothing said.** `stepImport.ts` copied the
 * kernel's `metRequestedTolerance` into its report and nothing a drafter sees
 * read it; the kernel reports real files delivering a body 0.25 mm off where
 * 0.05 was asked.
 *
 * ⚠⚠ **IN THE DRAWING'S UNITS, never the kernel's.** Both figures arrive in
 * millimetres and are converted by the factor the GEOMETRY was placed with
 * (`stepEntitiesFor`'s `unitScaleFactor("millimeters", drawingUnit) ?? 1`), so
 * the number describes the body as the drafter measures it — in a unitless
 * drawing that is the same `?? 1` the placement used.
 *
 * ⚠⚠ **NOT `fmtLen`, and on purpose.** The drawing's display precision can
 * round both figures to the same text — at four decimals in inches 0.05 mm and
 * 0.06 mm are both `0.0020`, and architectural shows `0"` for either — which
 * would read *"up to 0.0020, where 0.0020 was asked"*. So each is given the
 * fewest significant figures (two at least) that keep the two apart, and its
 * unit by name, agreeing in number.
 *
 * ⚠ One body is named when the file names it; several are counted, and the
 * worst of them given. `info`, because the command line has no third level and
 * this is not an error: the body is placed and usable, only coarser than asked.
 */
function stepToleranceLines(
  over: readonly { readonly name: string; readonly worstDeviation: number }[],
  requestedMm: number,
  drawingUnit: BaseUnit,
): string[] {
  if (over.length === 0) return [];
  const perMm = unitScaleFactor("millimeters", drawingUnit) ?? 1;
  const worst = Math.max(...over.map((b) => b.worstDeviation)) * perMm;
  const asked = requestedMm * perMm;
  let digits = 2;
  while (digits < 6 && worst.toPrecision(digits) === asked.toPrecision(digits)) digits++;
  const amount = (v: number) => unitAmount(Number(v.toPrecision(digits)), drawingUnit);
  const params = { deviation: amount(worst), tolerance: amount(asked) };
  if (over.length === 1 && over[0].name.trim() !== "") {
    return [t("fileImport.echo.stepOverToleranceNamed", { ...params, name: over[0].name })];
  }
  return [tPlural("fileImport.echo.stepOverTolerance", over.length, params)];
}

/** The importer that reads `extension`, or undefined for a format we cannot. */
export function importFormatFor(extension: string): ImportFormat | undefined {
  const want = extension.toLowerCase();
  return IMPORT_FORMATS.find((f) => f.extensions.includes(want));
}

/** Every extension the chooser should offer on one filter row. */
export function allImportExtensions(): string[] {
  return IMPORT_FORMATS.flatMap((f) => [...f.extensions]);
}
