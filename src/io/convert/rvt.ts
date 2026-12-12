import { decodeUtf16, isCfbFailure, readCfb, type CfbEntry } from "./cfb";
import { t } from "../../i18n/t";

/**
 * RVT files, read as far as they can honestly be read (Build `plan.md` B10).
 *
 * ⚠⚠ **THIS MODULE HAS TWO HALVES AND THEY HAVE VERY DIFFERENT WARRANTS. Read
 * `docs/formats/RVT_READER_AUDIT.md` before trusting any field below.**
 *
 * **The CONTAINER half is documented.** A `.rvt` is a Compound File Binary file,
 * Microsoft publishes MS-CFB, and `cfb.ts` implements it from that specification.
 * Stream lookup, the allocation tables, truncation, a missing stream — all of
 * that is checkable, and `rvtContainer.test.ts` checks it.
 *
 * ⛔⛔ **The `BasicFileInfo` half is an INFERENCE and nothing in this repository
 * has ever compared it to a real RVT file.** There is no vendor
 * specification for that stream. Its NAME, its encoding, whether it begins at
 * byte 0, and every key spelling this module looks up (`Format`, `Build`,
 * `Worksharing`, `Last Save Path`, `Locale when saved`) are assumptions. They
 * are stated as assumptions here because the earlier wording — that the RVT
 * authoring application writes it "as plain UTF-16 text", and that "reading it
 * is not reverse engineering" — read as established fact and was never
 * established by anybody. `skp.ts` reported a version number from exactly that
 * kind of unchecked layout for weeks.
 *
 * ⚠ The failure mode of a wrong key spelling is SILENCE, not a wrong value: the
 * field comes back `null` and `describeRvt` omits its line. That is survivable
 * for `build` and `locale`. It is NOT survivable for `worksharing`, where a
 * missing line and "worksharing is off" are the same output — see the audit.
 *
 * **The GEOMETRY is a different question and this module does not answer it.**
 * The RVT element streams are an undocumented binary serialisation, and B10 defers
 * `.rvt` for exactly the reason A10 defers DWG: a commercial RVT SDK is sold, so a
 * route exists and it is a licence cost rather than a technique. What this module
 * does is make the refusal SPECIFIC — "this is a 2024-format BIM model,
 * worksharing enabled, and its geometry cannot be read" beats "unsupported file"
 * by the whole distance between a fact and a shrug.
 */

export type RvtKind = "model" | "family" | "template" | "unknown";

export interface RvtInfo {
  kind: RvtKind;
  /**
   * The RAW text after `Format:` in `BasicFileInfo` — usually a year, but
   * nothing here validates that, so treat it as an unparsed string.
   */
  format: string | null;
  /** The raw text after `Build:`, expected to look like "20230413_1200(x64)". */
  build: string | null;
  /** The raw text after `Worksharing:`. ⚠ `null` means UNKNOWN, never "off". */
  worksharing: string | null;
  /** The last save path, which is often the only clue to a file's provenance. */
  lastSavePath: string | null;
  /** The raw text after `Locale when saved:`, expected to look like "ENU". */
  locale: string | null;
  /**
   * True when the directory DECLARES a non-empty stream whose name starts with
   * the preview prefix. It is a claim about the directory entry, not about the
   * bytes — nothing here decodes the image or checks that the bytes are present.
   */
  hasPreview: boolean;
  /**
   * Every stream and storage the directory tree REACHES, with the sizes the
   * directory DECLARES. ⚠ A truncated file still declares its original sizes, so
   * a large `size` here is not evidence the bytes exist.
   */
  entries: CfbEntry[];
  /** Anything that stopped a field being read. */
  notes: string[];
}

export interface RvtFailure {
  error: string;
}

export function isRvtFailure(v: RvtInfo | RvtFailure): v is RvtFailure {
  return "error" in v;
}

/**
 * The format years this build has a name for.
 *
 * ⚠⚠ **This was a `Record<string, string>` mapping each year to the product
 * name plus that same year** — an IDENTITY map with a prefix — under a comment
 * saying it held the releases "where they differ enough to matter". **Not one of
 * them differed.** Taking the product name off (`PLAN.md` §7 O-h) left the table
 * with the one job it had actually been doing all along: saying whether a year is a
 * year this build recognises. A `Set` is what that is.
 */
const KNOWN_FORMATS = new Set([
  "2010", "2011", "2012", "2013", "2014", "2015", "2016", "2017", "2018",
  "2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026",
]);

/**
 * The name this build ASSUMES the summary stream has.
 *
 * ⚠ Matched case-insensitively and by SUFFIX at any depth. The suffix match is
 * a guess that the entry may sit inside a storage; no file has been examined to
 * confirm either the name or the nesting. The previous comment here claimed
 * the authoring application "has shipped it under a couple of spellings" — the
 * code matches exactly ONE spelling, case-insensitively, so that claim was one
 * its own code could not support and there was no source for it either.
 */
const BASIC_FILE_INFO = "basicfileinfo";
/**
 * ASSUMED present on a family (`.rfa`) and absent on a model.
 *
 * ⚠ Matched by suffix at ANY depth, so a nested entry of this name anywhere in
 * a model would class the whole model as a family. Untested — `buildCfb` cannot
 * make nested storages — and unsettled without a real file.
 */
const PART_ATOM = "partatom";
/** The ASSUMED thumbnail stream name; the prefix match allows a version suffix. */
const PREVIEW_PREFIX = "revitpreview";

export function readRvt(bytes: Uint8Array, path?: string): RvtInfo | RvtFailure {
  const cfb = readCfb(bytes);
  if (isCfbFailure(cfb)) {
    // An RVT file that is not a CFB is not an RVT file, and saying so with the
    // container's own reason is more useful than a generic refusal.
    // ⚠ `{reason}` is one of `cfb.ts`'s own fragments and is already keyed —
    // this composes two translated halves rather than one half of each.
    return { error: t("convert.rvt.notContainer", { reason: cfb.error }) };
  }

  const notes: string[] = [];
  const lower = cfb.entries.map((e) => ({ e, key: e.path.toLowerCase() }));

  const basic = lower.find(({ key }) => key === BASIC_FILE_INFO || key.endsWith(`/${BASIC_FILE_INFO}`));
  const hasPartAtom = lower.some(({ key }) => key === PART_ATOM || key.endsWith(`/${PART_ATOM}`));
  // ⚠⚠ A NAME MATCH IS NOT A PREVIEW. This was `some(name matches)` and nothing
  // else, so a STORAGE called `RevitPreview4.0`, or a preview stream declaring
  // ZERO bytes, both reported `hasPreview: true` — "the container holds a preview
  // image stream" over a directory entry with no image behind it. The type and
  // the declared length are both CFB-level facts and both are checkable, so they
  // are checked. What is still only a name is the PREFIX itself.
  const hasPreview = lower.some(
    ({ e, key }) =>
      e.type === "stream" && e.size > 0 && (key.split("/").pop()?.startsWith(PREVIEW_PREFIX) ?? false),
  );

  let fields = new Map<string, string>();
  if (!basic) {
    notes.push(t("convert.rvt.noBasicFileInfo"));
  } else {
    const raw = cfb.read(basic.e.path);
    if (!raw) {
      notes.push(t("convert.rvt.basicFileInfoUnreadable"));
    } else if (raw.length < basic.e.size) {
      // ⛔⛔ **A SHORT READ USED TO BE PARSED ANYWAY, AND IT REPORTED A CONFIDENT
      // WRONG VERSION.** Measured on a container truncated mid-stream: `format`
      // came back `"2"` — the first character of `2024`, cut by the end of the
      // file — with `worksharing` correct, `lastSavePath` null, and NO NOTE. The
      // drafter was then told "format code 2 — not one this build has a name
      // for", which is a sentence about a release rather than about a broken
      // file. `entries` reports DECLARED sizes, so nothing else hinted either.
      //
      // ⚠ The comparison is exact and cannot fire on a healthy file: `cfb.read`
      // returns precisely the declared byte count when every sector is present,
      // through both the mini and the major allocation tables.
      //
      // ⚠ The sentence is the existing "could not be read" one, which is true of
      // the bytes that are missing but understates the diagnosis. A precise one —
      // "BasicFileInfo stops short; the file is truncated" — needs a catalogue
      // key, and this session was scoped out of `catalog.ts`. Noted in the audit.
      notes.push(t("convert.rvt.basicFileInfoUnreadable"));
    } else {
      fields = parseBasicFileInfo(decodeUtf16(raw));
      if (fields.size === 0) {
        notes.push(t("convert.rvt.basicFileInfoEmpty"));
      }
    }
  }

  return {
    kind: kindOf(hasPartAtom, path),
    format: fields.get("format") ?? null,
    build: fields.get("build") ?? null,
    worksharing: fields.get("worksharing") ?? null,
    lastSavePath: fields.get("last save path") ?? null,
    locale: fields.get("locale when saved") ?? null,
    hasPreview,
    entries: cfb.entries,
    notes,
  };
}

/**
 * Which kind of RVT file this is.
 *
 * `PartAtom` is the ASSUMED structural signal and it is trusted over the
 * extension, because a family renamed to `.rvt` is still a family and opening it
 * as a model would fail later and less clearly. ⚠ That trust is the reason the
 * assumption matters: if a model can carry a `PartAtom` entry anywhere in its
 * tree, every such model is reported as a family and the extension — which was
 * right — is overruled. One real `.rvt` containing loaded families settles it.
 * The extension only distinguishes a TEMPLATE,
 * which is byte-identical to its non-template counterpart — the format's own
 * distinction is the file name, so there is nothing else to consult.
 */
function kindOf(hasPartAtom: boolean, path?: string): RvtKind {
  const ext = path ? /\.([A-Za-z0-9]+)\s*$/.exec(path)?.[1]?.toLowerCase() : undefined;
  if (ext === "rte" || ext === "rft") return "template";
  if (hasPartAtom) return "family";
  if (ext === "rvt") return "model";
  if (ext === "rfa") return "family";
  return "unknown";
}

/**
 * `BasicFileInfo` is ASSUMED to be `Key: value` lines, with slack.
 *
 * ⚠ The tolerances below (NUL runs as separators, lone CRs, a BOM in the key,
 * lower-cased keys) are cheap and harmless, but the previous comment sold them
 * as responses to observed files — "it FREQUENTLY arrives with NUL padding" —
 * and no file has been observed. They are precautions, not findings.
 *
 * ⛔ **FIRST-WINS IS THE LOAD-BEARING ASSUMPTION AND IT IS UNSOURCED.** It is the
 * rule that decides which version gets reported when a stream carries `Format:`
 * twice, and the justification for it was a bare assertion that "the earlier
 * line is the current one". One file saved by one release and re-saved by
 * another settles it; until then a wrong guess here reports the wrong release
 * with total confidence. It is left as it is because flipping it would be
 * guessing in the other direction.
 *
 * ⚠ A key here is any text before a colon, so any colon in non-text leading
 * bytes becomes a field. Measured: that does not disturb the five fields this
 * module reads unless the junk spells one of their names, which is why it is
 * documented rather than filtered.
 */
export function parseBasicFileInfo(text: string): Map<string, string> {
  const out = new Map<string, string>();
  // Split on any line ending AND on NUL, which is what separates the runs when
  // the stream is padded rather than terminated.
  for (const line of text.split(/[\r\n\0]+/)) {
    const at = line.indexOf(":");
    if (at <= 0) continue;
    const key = line.slice(0, at).trim().toLowerCase().replace(/﻿/g, "");
    const value = line.slice(at + 1).trim();
    if (!key || !value) continue;
    // FIRST wins. The stream can carry a field twice when a file has been saved
    // by two releases, and the earlier line is the current one.
    if (!out.has(key)) out.set(key, value);
  }
  return out;
}

/**
 * The noun a drafter reads for an RVT file's kind.
 *
 * ⚠⚠ **The entity-type-noun class, met in a directory that has no entities.**
 * `kind` was interpolated raw — `` `BIM ${noun}` `` — so a French report said
 * *"BIM model"*. Keying the noun is not enough on its own either: *modèle* is
 * masculine and *famille* is feminine, so the sentence around it must never
 * carry an article or an agreeing adjective (ruled 2026-08-22).
 *
 * ⚠ Here the fix is CHEAPER than a reword, and it is what named placeholders
 * are for: the three sentences below have no determiner in either language, and
 * FRENCH ORDERS THEM so the noun is never sentence-initial — *"Format 2024 —
 * modèle BIM."* English keeps its own order and its own wording, so the line
 * `amalgative-support`'s `files.md` quotes is unchanged.
 *
 * ⚠ Written as four literal keys rather than `convert.rvtKind.${kind}`, so
 * the orphan guard SEES them. Every templated prefix is a hole in that guard.
 */
function rvtKindNoun(kind: RvtKind): string {
  switch (kind) {
    case "model":
      return t("convert.rvtKind.model");
    case "family":
      return t("convert.rvtKind.family");
    case "template":
      return t("convert.rvtKind.template");
    case "unknown":
      return t("convert.rvtKind.file");
  }
}

/** Report lines describing an RVT file, one per line per §13.2's rule. */
export function describeRvt(info: RvtInfo): string[] {
  const out: string[] = [];
  // ⚠ `kind` is already the noun a drafter wants — "model" for an .rvt, "family"
  // for an .rfa — so the format year qualifies it rather than replacing it. This
  // is the line `amalgative-support/site/content/draft/files.md` quotes.
  const noun = rvtKindNoun(info.kind);

  if (!info.format) {
    out.push(t("convert.rvt.versionNotStated", { kind: noun }));
  } else if (KNOWN_FORMATS.has(info.format)) {
    out.push(t("convert.rvt.formatKnown", { format: info.format, kind: noun }));
  } else {
    // Stated rather than swallowed: the raw code is what lets a drafter tell us
    // which release it came from, which is how the set above grows.
    out.push(t("convert.rvt.formatUnknown", { format: info.format, kind: noun }));
  }
  if (info.build) out.push(t("convert.rvt.build", { build: info.build }));
  if (info.worksharing && !/^not enabled$/i.test(info.worksharing)) {
    out.push(t("convert.rvt.worksharing", { state: info.worksharing }));
  }
  out.push(...info.notes);
  return out;
}
