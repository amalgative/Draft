import { Reader, indexOfBytes, startsWithAscii, startsWithBytes, utf16Signature } from "./reader";
import { aiFlavour } from "../aiSniff";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";

/**
 * Format detection from CONTENT, not from the extension (spec.md §13.2).
 *
 * **The extension is a hint and nothing more**, and every format in this
 * directory is a reason why. A `.dwg` written by a program that meant DXF is
 * common enough that the reference application itself copes with it. `.skp` is
 * a compound-file container before 2013 and a different container after it. `.rvt`,
 * `.rfa` and `.rte` are the SAME container with different contents, so the
 * extension is the only thing that distinguishes a model from a family — and it is
 * also the thing a user is most likely to have renamed.
 *
 * So the router asks the BYTES what it has been handed, and the extension is
 * used only where the bytes genuinely cannot tell (an RVT model from an RFA
 * family), and is reported as a disagreement whenever the two differ. A file
 * whose magic says DWG and whose name says `.dxf` is a real thing that happens
 * to real drafters, and telling them is more useful than either guessing.
 */

/** Every format the router knows a name for, whether or not it can read it. */
export type FormatId =
  | "dwg"
  | "dxf"
  | "dxf-binary"
  | "rvt"
  | "rfa"
  | "skp"
  | "ifc"
  | "ifczip"
  | "step"
  | "3dm"
  | "pdf"
  | "ai"
  | "svg"
  | "stl"
  | "stl-binary"
  | "obj"
  | "gltf"
  | "glb"
  | "usd"
  | "fbx"
  | "ply"
  | "dwf"
  | "dwfx"
  | "iges"
  | "3mf"
  | "amdr"
  /** A `.amsys` system definition — the `.amdr` container under its own name (2026-10-02). */
  | "amsys"
  | "cfb"
  | "zip"
  | "unknown";

export interface Sniffed {
  format: FormatId;
  /** Human label for messages. */
  label: string;
  /**
   * What the file name claimed, when it disagreed with the bytes.
   *
   * Present ONLY on a disagreement, so a caller can report it without having to
   * compare the two itself — and so the ordinary case carries no field at all.
   */
  extensionSaid?: FormatId;
  /** Why the detector concluded what it did, for the report. */
  evidence: string;
}

/**
 * What a drafter is told they opened.
 *
 * ⚠⚠ **These name a FORMAT, never a product** — `PLAN.md` §7 O-h, settled
 * 2026-08-19. A label is echoed to the user by `describe()`, which is the same
 * surface `NO_CONVERTER`'s refusals go to, and those were taken off product
 * names on 2026-08-18 while these were not. The docs had already been reworded
 * to quote "a 2024-format BIM model", **so the published documentation was
 * describing output the app did not produce.**
 *
 * ⚠ The extension is carried in the label (`BIM model (RVT)`, `SKP model`)
 * BECAUSE the product name is gone: a drafter identifies the file on their disk
 * by its extension, and dropping the name without putting the extension in
 * would have cost them the recognition the name was carrying.
 *
 * ⚠ The magic-byte sentinels below are a different thing entirely and DO name
 * products — `DXF_BINARY_SENTINEL` and `SKP_SIGNATURE` are compared against
 * bytes inside somebody else's file, so the literal is not ours to choose. They
 * are the only two entries left in `bundle-audit.config.json`.
 *
 * ⚠⚠ **KEYS, not text, and `formatLabel` resolves them at CALL time.** A
 * module-level `Record<FormatId, string>` built with `t(…)` would freeze in the
 * boot language — the fault `t.ts` warns about, and the one `LayersPanel`'s
 * `STATES` and `PlotPreview`'s `ALL_SECTIONS` were both written with first.
 *
 * ⚠ **The label is DISPLAY. `FormatId` is identity.** Nothing compares a label:
 * the router switches on `format`, the tests assert on `"dxf-binary"`, and the
 * IMPORT picker keys off `FormatId`. So translating these changes nothing but
 * what is read — the same split `entity.type` and `entityTypeName()` have.
 *
 * ⚠ It was ruled 2026-08-26 that the ENGLISH half translates and the token does
 * not: *DWG drawing* → *Dessin DWG*, *BIM model (RVT)* → *Modèle BIM (RVT)*.
 * The acronym is the recognition a drafter navigates by and is never ours.
 */
const LABEL_KEYS: Record<FormatId, StringKey> = {
  dwg: "convert.format.dwg",
  dxf: "convert.format.dxfAscii",
  "dxf-binary": "convert.format.dxfBinary",
  rvt: "convert.format.rvt",
  rfa: "convert.format.rfa",
  skp: "convert.format.skp",
  ifc: "convert.format.ifcStep",
  ifczip: "convert.format.ifczip",
  step: "convert.format.step",
  "3dm": "convert.format.threeDm",
  pdf: "convert.format.pdf",
  ai: "convert.format.ai",
  svg: "convert.format.svg",
  stl: "convert.format.stlAscii",
  "stl-binary": "convert.format.stlBinary",
  obj: "convert.format.obj",
  gltf: "convert.format.gltf",
  glb: "convert.format.glb",
  usd: "convert.format.usd",
  fbx: "convert.format.fbx",
  ply: "convert.format.ply",
  dwf: "convert.format.dwf",
  dwfx: "convert.format.dwfx",
  iges: "convert.format.iges",
  "3mf": "convert.format.threeMf",
  amdr: "convert.format.amdr",
  amsys: "convert.format.amsys",
  cfb: "convert.format.cfb",
  zip: "convert.format.zip",
  unknown: "convert.format.unknown",
};

export function formatLabel(format: FormatId): string {
  return t(LABEL_KEYS[format]);
}

/**
 * Every format id, so a guard can sweep ALL of them rather than the ones
 * somebody remembered.
 *
 * ⚠ Derived from `LABEL_KEYS` deliberately: a format added to the union but not
 * to the table is a compile error, and one added to both is swept from the
 * moment it exists. `refusals.test.ts` is what reads this — `"3dm"` was shipping
 * a label naming the 3DM authoring application with nothing looking at it.
 */
export const FORMAT_IDS = Object.keys(LABEL_KEYS) as FormatId[];

/** The OLE2 / MS-CFB signature. `.rvt`, `.rfa`, pre-2013 `.skp` and DGN v8 all use it. */
export const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;

/** The 22-byte sentinel that opens a binary DXF. */
export const DXF_BINARY_SENTINEL = "AutoCAD Binary DXF\r\n\x1a\x00";

/** The SKP header signature, stored as UTF-16LE. */
const SKP_SIGNATURE = utf16Signature("SketchUp Model");

/**
 * Map an extension to the format it claims. Lower-case, no dot.
 *
 * Only the formats where an extension carries information the bytes do not, plus
 * the ones a disagreement is worth reporting for. Deliberately not a mirror of
 * `FormatId` — an extension that tells us nothing new belongs nowhere.
 */
const BY_EXTENSION: Record<string, FormatId> = {
  dwg: "dwg",
  /**
   * ⚠⚠ **A TEMPLATE maps to its parent format**, which this table already says
   * twice — `rte` is an RVT template and `rvt` is what it is; `rft` is a family
   * template and `rfa` is what it is. The DWG one was missing, so a `.dwt`
   * claimed NOTHING and the disagreement report could not fire for it: a `.dwt`
   * holding a DXF, or holding nothing, was named-but-unnamed and passed without
   * the sentence every other misnamed file gets. Added 2026-09-08 with OPEN's
   * `.dwt` door.
   */
  dwt: "dwg",
  dxf: "dxf",
  rvt: "rvt",
  rte: "rvt",
  rfa: "rfa",
  rft: "rfa",
  skp: "skp",
  ifc: "ifc",
  ifczip: "ifczip",
  step: "step",
  stp: "step",
  "3dm": "3dm",
  pdf: "pdf",
  ai: "ai",
  svg: "svg",
  stl: "stl",
  obj: "obj",
  gltf: "gltf",
  glb: "glb",
  usd: "usd",
  usda: "usd",
  usdc: "usd",
  usdz: "usd",
  fbx: "fbx",
  ply: "ply",
  dwf: "dwf",
  dwfx: "dwfx",
  igs: "iges",
  iges: "iges",
  "3mf": "3mf",
  amdr: "amdr",
  /**
   * ⚠ Its OWN id, not `amdr` though the bytes are identical: IDENTIFY would
   * otherwise call a system definition "Amalgative drawing", and the extension
   * is the only thing that can say which (the bytes are SQLite either way).
   */
  amsys: "amsys",
};

export function extensionFormat(path: string): FormatId | null {
  const m = /\.([A-Za-z0-9]+)\s*$/.exec(path);
  if (!m) return null;
  return BY_EXTENSION[m[1].toLowerCase()] ?? null;
}

/**
 * Identify a file from its leading bytes and, where the bytes cannot tell, its name.
 *
 * `path` is optional so the detector can be tested and used on a buffer alone.
 * Pass it whenever it is known: it is what separates `.rvt` from `.rfa`, and it
 * is what makes the disagreement report possible.
 */
export function sniff(bytes: Uint8Array, path?: string): Sniffed {
  const claimed = path ? extensionFormat(path) : null;
  const found = fromBytes(bytes, claimed);

  // The disagreement is reported only when both sides actually said something,
  // and only when they differ in a way that MATTERS. A binary DXF detected in a
  // file called `.dxf` is not a disagreement — it is the same format, and
  // reporting it would train the drafter to ignore the message.
  const same = claimed !== null && equivalent(claimed, found.format);
  return {
    ...found,
    // ⚠ Through `formatLabel`, not by indexing the table: one resolver means
    // one place the language is read. `Sniffed.label` is resolved per IMPORT
    // rather than at module load, which is what keeps it out of the boot
    // language — the freeze this table was rewritten to escape.
    label: formatLabel(found.format),
    ...(claimed !== null && !same && found.format !== "unknown" ? { extensionSaid: claimed } : {}),
  };
}

/** Formats that are the same answer for the purpose of the disagreement report. */
function equivalent(a: FormatId, b: FormatId): boolean {
  if (a === b) return true;
  const pairs: [FormatId, FormatId][] = [
    ["dxf", "dxf-binary"],
    ["stl", "stl-binary"],
    // An RFA family and an RVT model are the same container, and the extension
    // is the ONLY thing that tells them apart — so the container answering "cfb"
    // is not a contradiction of either.
    ["rvt", "cfb"],
    ["rfa", "cfb"],
    ["skp", "cfb"],
    ["ifc", "step"],
    ["ifczip", "zip"],
    ["dwf", "dwfx"],
    ["dwf", "zip"],
    ["dwfx", "zip"],
    ["3mf", "zip"],
    ["usd", "zip"],
    /**
     * ⚠⚠ **AN `.ai` IS A PDF, MEASURED — both real files on this machine are
     * `%PDF-1.5` with a real `/Type/Page`.** So a file called `.ai` whose bytes
     * answer `pdf` is not a contradiction of its own name, and reporting one
     * would be telling a drafter their correctly-named file is mislabelled.
     *
     * ⚠ It also covers the case the detector cannot avoid: `aiImport`'s marker
     * scan is BOUNDED, and a `.ai` whose private-data marker falls past that
     * bound answers `pdf`. Without this pair, the honest limit of a cheap scan
     * would reach the drafter as a false accusation about their file.
     *
     * ⚠ The disagreement that IS still reported is the one worth having: a
     * `.ai` that is really a PostScript file, or really a DWG, answers
     * something this pair does not contain.
     */
    ["ai", "pdf"],
  ];
  return pairs.some(([x, y]) => (a === x && b === y) || (a === y && b === x));
}

function fromBytes(bytes: Uint8Array, claimed: FormatId | null): { format: FormatId; evidence: string } {
  if (bytes.length === 0) return { format: "unknown", evidence: t("convert.evidence.empty") };

  // DWG first, because its signature is the shortest and the most specific: six
  // ASCII bytes that no other format here begins with.
  if (isDwgSignature(bytes)) {
    return { format: "dwg", evidence: t("convert.evidence.dwgSignature", { signature: new Reader(bytes).ascii(0, 6) ?? "" }) };
  }

  if (startsWithAscii(bytes, DXF_BINARY_SENTINEL)) {
    return { format: "dxf-binary", evidence: t("convert.evidence.dxfSentinel") };
  }

  if (startsWithBytes(bytes, CFB_MAGIC)) {
    // The container is shared, so the CONTENTS decide — and where they cannot,
    // the extension does. Resolved by the format-specific probes rather than
    // here, because "which streams does it hold" is their question, not this
    // module's; what this returns is the narrowest answer the bytes support.
    const inner = claimed === "rvt" || claimed === "rfa" || claimed === "skp" ? claimed : "cfb";
    return { format: inner, evidence: t("convert.evidence.cfb") };
  }

  if (indexOfBytes(bytes, SKP_SIGNATURE, 64) >= 0) {
    return { format: "skp", evidence: t("convert.evidence.skpHeader") };
  }

  if (startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    const tail = bytes.subarray(Math.max(0, bytes.length - 65536));
    const is3mf =
      claimed === "3mf" ||
      indexOfBytes(bytes, THREE_MF_SIGNATURE, Math.min(bytes.length, 8192)) >= 0 ||
      indexOfBytes(tail, THREE_MF_SIGNATURE, tail.length) >= 0;
    const isUsdz =
      claimed === "usd" ||
      indexOfBytes(bytes, USD_EXT_BYTES, Math.min(bytes.length, 8192)) >= 0 ||
      indexOfBytes(tail, USD_EXT_BYTES, tail.length) >= 0;
    const inner =
      is3mf
        ? "3mf"
        : isUsdz
          ? "usd"
          : claimed === "ifczip"
            ? "ifczip"
            : claimed === "dwfx"
              ? "dwfx"
              : claimed === "dwf"
                ? "dwf"
                : "zip";
    return {
      format: inner,
      evidence: t(
        is3mf
          ? "convert.evidence.threeMfArchive"
          : isUsdz
            ? "convert.evidence.usdzArchive"
            : "convert.evidence.zipHeader",
      ),
    };
  }

  if (startsWithAscii(bytes, "%PDF-")) {
    /**
     * ⚠ The `.ai` test runs INSIDE the PDF branch rather than before it, so its
     * megabyte-wide marker scan is reached only by files that are already PDFs.
     * `aiFlavour` is cheap to refuse — it reads ten bytes first — but running it
     * ahead of every signature here would still be a cost on every DWG.
     */
    return aiFlavour(bytes) === "pdf"
      ? { format: "ai", evidence: t("convert.evidence.aiPrivateData") }
      : { format: "pdf", evidence: t("convert.evidence.pdfHeader") };
  }
  /**
   * ⚠⚠ **A PRE-CS `.ai` IS POSTSCRIPT, AND IT IS STILL AN AI FILE.**
   * Detected here so the router can say what it is; `importFormats.ts` is what
   * refuses it, because "what is this" and "can Draft read it" are different
   * questions and answering them in one place is how a format ends up
   * unrecognised because it is unreadable.
   */
  if (aiFlavour(bytes) === "postscript") {
    return { format: "ai", evidence: t("convert.evidence.aiPostScript") };
  }
  if (startsWithAscii(bytes, "glTF")) return { format: "glb", evidence: t("convert.evidence.glbMagic") };
  if (startsWithAscii(bytes, "PXR-USDC")) return { format: "usd", evidence: t("convert.evidence.usdcMagic") };
  if (startsWithAscii(bytes, "Kaydara FBX Binary")) {
    return { format: "fbx", evidence: t("convert.evidence.fbxBinary") };
  }
  if (startsWithAscii(bytes, "3D Geometry File Format")) {
    return { format: "3dm", evidence: t("convert.evidence.threeDmHeader") };
  }

  // Everything below is TEXT, so the head is decoded once and the cheap string
  // tests run against it. 4 KB is enough for every signature here and bounds the
  // work on a file that turns out to be a gigabyte of triangles.
  const head = asciiHead(bytes, 4096);

  if (/^\s*ISO-10303-21\s*;/.test(head)) {
    // IFC and STEP are the same ENCODING — the schema name in the header is the
    // only thing that separates them, which is why this is one test and not two.
    const ifc = /FILE_SCHEMA\s*\(\s*\(\s*'\s*IFC/i.test(head);
    return {
      format: ifc ? "ifc" : "step",
      evidence: ifc ? t("convert.evidence.ifcSchema") : t("convert.evidence.stepHeader"),
    };
  }

  if (isAsciiDxf(head)) return { format: "dxf", evidence: t("convert.evidence.dxfStream") };
  if (isIgesText(head)) return { format: "iges", evidence: t("convert.evidence.igesHeader") };

  if (/<svg[\s>]/i.test(head)) return { format: "svg", evidence: t("convert.evidence.svgRoot") };
  if (/^\s*\((?:DWF|W2D)\b/i.test(head)) {
    return { format: "dwf", evidence: t("convert.evidence.dwfStream") };
  }
  if (/^\s*ply[\r\n]/i.test(head) && /\bformat\s+(?:ascii|binary_little_endian|binary_big_endian)\b/i.test(head)) {
    return { format: "ply", evidence: t("convert.evidence.plyHeader") };
  }
  if (/^\s*solid[\s\r\n]/.test(head) && /facet\s+normal/i.test(head)) {
    return { format: "stl", evidence: t("convert.evidence.stlFacets") };
  }
  if (/^\s*#usda\b/i.test(head)) return { format: "usd", evidence: t("convert.evidence.usdaHeader") };
  if (/^\s*;\s*FBX\b/i.test(head) || /\bFBXHeaderExtension\s*\{/.test(head)) {
    return { format: "fbx", evidence: t("convert.evidence.fbxAscii") };
  }
  if (/"asset"\s*:/.test(head) && /"version"\s*:/.test(head)) {
    return { format: "gltf", evidence: t("convert.evidence.gltfAsset") };
  }
  if (/^\s*(#[^\n]*\n|\s)*v(\s|\s+-?[\d.])/m.test(head) && /^\s*(v|vn|vt|f)\s/m.test(head)) {
    return { format: "obj", evidence: t("convert.evidence.objRecords") };
  }

  // Binary STL has NO magic — it is 80 bytes of anything, a triangle count, then
  // exactly 50 bytes per triangle. The SIZE arithmetic is the signature, and it
  // is checked last because it is the only test here that can match by accident.
  if (isBinaryStl(bytes)) {
    return { format: "stl-binary", evidence: t("convert.evidence.stlBinaryCount") };
  }

  return { format: "unknown", evidence: t("convert.evidence.noSignature") };
}

/**
 * A DWG version signature: `AC` followed by four digits, or one of the handful of
 * pre-R9 forms that used a dotted release number instead.
 *
 * Matched on SHAPE rather than against the known-version table, and the
 * distinction is deliberate: a version this build has never heard of is still a
 * DWG, and the useful thing to tell someone holding a 2029 file is "this is a
 * DWG from a release I do not know" rather than "unrecognised file".
 */
function isDwgSignature(bytes: Uint8Array): boolean {
  const sig = new Reader(bytes).ascii(0, 6);
  if (sig === null) return false;
  return /^AC\d{4}$/.test(sig) || /^AC\d\.\d\d?$/.test(sig) || /^MC0\.0/.test(sig);
}

const THREE_MF_SIGNATURE = Array.from(new TextEncoder().encode("3dmodel.model"));
const USD_EXT_BYTES = Array.from(new TextEncoder().encode(".usd"));

function isIgesText(head: string): boolean {
  const lines = head.split(/\r\n|\n|\r/).filter((l) => l.length >= 73);
  if (lines.length < 2) return false;
  return lines[0]![72] === "S" && /^.{72}[SG][ \d]{7}$/.test(lines[1]!.slice(0, 80));
}

/**
 * An ASCII DXF, which has no magic number at all.
 *
 * The file is a stream of (code, value) line pairs, so the signature is
 * STRUCTURAL: a numeric code on its own line, followed by a value. Leading `999`
 * comment pairs are skipped, because a writer that stamps its name into the head
 * of the file is common and is not a reason to fail to recognise it.
 */
function isAsciiDxf(head: string): boolean {
  const lines = head.split(/\r\n|\n|\r/);
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim();
    if (!/^-?\d+$/.test(code)) return false;
    const value = lines[i + 1].trim().toUpperCase();
    if (code === "999") continue;
    if (code === "0") return value === "SECTION";
    // Any other code before the first SECTION means this is not a DXF; a real
    // one opens with a section marker or a comment and nothing else.
    return false;
  }
  return false;
}

function isBinaryStl(bytes: Uint8Array): boolean {
  const count = new Reader(bytes).u32(80);
  if (count === null || count === 0) return false;
  return bytes.length === 84 + count * 50;
}

/** Decode the first `limit` bytes as Latin-1, for the text signature tests. */
function asciiHead(bytes: Uint8Array, limit: number): string {
  const n = Math.min(bytes.length, limit);
  let out = "";
  for (let i = 0; i < n; i++) out += String.fromCharCode(bytes[i]);
  return out;
}
