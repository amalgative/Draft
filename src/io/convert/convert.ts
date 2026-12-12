import { describeDwg, readDwgHeader } from "./dwg";
import { describeRvt, isRvtFailure, readRvt } from "./rvt";
import { describeSkp, isSkpFailure, readSkp } from "./skp";
import { formatLabel, sniff, type FormatId, type Sniffed } from "./sniff";
import { noConverterFor } from "./refusals";
import { t } from "../../i18n/t";
import { failureText } from "../../failureText";

/**
 * The conversion router (spec.md §13.2).
 *
 * **Everything arrives as DXF, and that is the design rather than a shortcut.**
 * Draft already has a tolerant DXF reader that handles planes, elevations,
 * ellipses and splines and reports what it dropped (`dxfImport.ts`). A second
 * geometry path into the scene graph would be a second place for every one of
 * those decisions to be made differently, and the first time they disagreed
 * nobody would know which was right. So this module identifies a file, describes
 * it, and returns DXF TEXT when the file is one; Draft's own readers take every
 * other format it can open (`readDwg.ts` for DWG and binary DXF).
 *
 * ⛔⛔ **Draft never runs an outside program to open a file** (ruled 2026-10-19).
 * Until then a DWG or a binary DXF was offered to an optional external converter
 * when one was installed; that hook, its host effects and its Rust commands were
 * removed. What a host supplies now is READS, and nothing else.
 *
 * **Effects are INJECTED**, which is what makes the routing testable: every
 * branch below is exercisable in node with a scripted host.
 */

/** The reads the router needs, so that the routing itself stays pure. */
export interface ConvertHost {
  readBytes(path: string): Promise<Uint8Array>;
  readText(path: string): Promise<string>;
}

export interface ConversionOutcome {
  /** DXF text ready for `importDxf`, or null when nothing could be produced. */
  dxf: string | null;
  /** What the file actually turned out to be. */
  sniffed: Sniffed;
  /**
   * Report lines, §13.2's discipline: one loss per line, and nothing at all when
   * there is nothing to say.
   */
  report: string[];
  /** True when `dxf` is non-null and safe to import. */
  ok: boolean;
}

/**
 * Identify a file and produce DXF text for it, or explain why not.
 *
 * Never throws for a reason the drafter caused. A missing file, an unreadable
 * one and a format with no adapter are all OUTCOMES with a report, because every
 * one of them is an ordinary thing to happen when someone opens a file they were
 * emailed.
 */
export async function convertToDxf(path: string, host: ConvertHost): Promise<ConversionOutcome> {
  let bytes: Uint8Array;
  try {
    bytes = await host.readBytes(path);
  } catch (err) {
    return {
      dxf: null,
      sniffed: {
        format: "unknown",
        label: formatLabel("unknown"),
        evidence: t("convert.evidence.unreadable"),
      },
      // ⚠ `{error}` is the platform's own message and `{path}` is data —
      // neither is ours to translate, and both stay verbatim inside a
      // sentence that is.
      report: [t("convert.report.unreadable", { path, error: failureText(err) })],
      ok: false,
    };
  }

  const sniffed = sniff(bytes, path);
  const report: string[] = [];

  // The disagreement is reported FIRST, before anything that depends on the
  // format — because if the extension was wrong, everything after this line is
  // about a different file than the drafter thinks they opened.
  if (sniffed.extensionSaid) {
    // ⚠⚠ **The label is never the object of a verb that wants an article.**
    // *"named like a DWG drawing"* forces French to choose between *un dessin*
    // and *une famille*, and no one catalogue string carries both. Each side
    // instead SAYS a label — *"le nom du fichier indique {named}"* — which needs
    // no determiner in either language. The rule of 2026-08-22, applied to a
    // noun that is a format rather than an entity type.
    report.push(
      t("convert.report.mismatch", {
        named: formatLabel(sniffed.extensionSaid),
        actual: sniffed.label,
        evidence: sniffed.evidence,
      }),
    );
  }

  report.push(...describe(bytes, sniffed, path));

  switch (sniffed.format) {
    // Already the target. Read as TEXT rather than decoding the bytes here, so
    // the encoding question stays in one place — the Rust side, which is where
    // the platform's answer to it lives.
    case "dxf":
      return { dxf: await host.readText(path), sniffed, report, ok: true };

    /**
     * ⛔ No DXF text is produced here for either: Draft's own readers take them
     * (`readDwg.ts` — `importDwg` for a DWG, `mergeDxfBytes` for a binary DXF).
     * The report above still describes the file, and `readDwgInto` echoes it.
     */
    case "dwg":
    case "dxf-binary":
      return { dxf: null, sniffed, report, ok: false };

    default: {
      // ⚠ Through `noConverterFor`, not by indexing `NO_CONVERTER` directly:
      // that table holds KEYS now, and resolving them at the call site is what
      // keeps them out of the boot language.
      report.push(noConverterFor(sniffed.format, sniffed.label));
      return { dxf: null, sniffed, report, ok: false };
    }
  }
}

/**
 * Describe what was identified, using whichever native probe applies.
 *
 * This runs for EVERY format, including the ones that will be refused a line
 * later, and that ordering is the point: "a 2024-format BIM family, worksharing
 * not enabled, and Build cannot read its geometry" is a useful sentence, and
 * "unsupported format" is not. The probes exist to make the refusal specific.
 */
function describe(bytes: Uint8Array, sniffed: Sniffed, path: string): string[] {
  switch (sniffed.format) {
    case "dwg": {
      const header = readDwgHeader(bytes);
      return header ? describeDwg(header, bytes.length) : [];
    }
    case "rvt":
    case "rfa": {
      const info = readRvt(bytes, path);
      return isRvtFailure(info) ? [info.error] : describeRvt(info);
    }
    case "skp": {
      const info = readSkp(bytes);
      return isSkpFailure(info) ? [info.error] : describeSkp(info);
    }
    default:
      return [];
  }
}

/**
 * Which formats the router can currently bring in, for the IMPORT dialog.
 *
 * Derived from the routing above rather than listed separately, so a format
 * cannot appear in a picker that the router will then refuse. `dwg` and
 * `dxf-binary` are here because Draft's own readers open them.
 */
export const IMPORTABLE: FormatId[] = ["amdr", "dxf", "dxf-binary", "dwg"];

/** Formats the router identifies and describes but cannot convert. See `NO_CONVERTER`. */
export const IDENTIFIED_ONLY: FormatId[] = ["rvt", "rfa", "skp", "3dm"];
