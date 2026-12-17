import { Reader, indexOfBytes, utf16Signature } from "./reader";
import { isCfbFailure, readCfb, type CfbEntry } from "./cfb";
import { t } from "../../i18n/t";

/**
 * SKP models, read as far as they can honestly be read (spec.md §13.2).
 *
 * **`.skp` is the least documented format in this directory**, and this module is
 * deliberately the most modest.
 *
 * ⚠⚠ **"WHAT IS RELIABLE IS THE SIGNATURE" USED TO STAND HERE, and it was a third
 * unsourced claim beside the two already withdrawn below.** It read: *every release
 * opens with the UTF-16LE text `SketchUp Model`, and a pair of little-endian
 * integers follows it — enough to say "this is an SKP model" with certainty.*
 * Nothing in this repository establishes any of that. No `.skp` has ever been read
 * here, and the sentence cites nobody.
 *
 * ⛔ It is also contradicted by the only third-party description of the header that
 * could be found (`iamahsanmehmood/openskp`, `docs/BINARY_FORMAT.md`, read
 * 2026-09-18). That document gives a hex dump of a 2021-or-later SKP file whose first
 * bytes are `FF FE FF 0E`, followed by a UTF-16LE version string in braces and then
 * a ZIP local file header — **with no `SketchUp Model` text anywhere near the
 * head.** If that is right, `readSkp` REFUSES every modern `.skp` outright, and
 * `sniff()` never even routes one here. See `docs/formats/SKP_READER_AUDIT.md`.
 *
 * ▶ So the signature is an ASSUMPTION, not the reliable part. What saves it is only
 * its DIRECTION: a wrong signature costs a refusal, and a refusal is a sentence a
 * drafter can argue with. That is the whole of the defence, and it does not extend
 * to the container branch below, which refuses nothing.
 *
 * ⚠⚠ **THE VERSION INTEGERS ARE A GUESS ABOUT THE LAYOUT, AND THIS MODULE USED TO
 * SAY THEY WERE "READ CORRECTLY … at a fixed offset".** They are at no fixed
 * offset — the code below SCANS for a UTF-16 NUL and reads the eight bytes after
 * it — and whether a real `.skp` terminates that string at all is exactly what
 * nobody here has checked. A length-prefixed header (which is what MFC's own
 * string serialisation writes) carries no terminator, and the scan would then
 * anchor on the first incidental pair of zero bytes anywhere ahead.
 *
 * ⛔ Measured, before the bound below existed: over a buffer with ordinary
 * non-zero content the scan ran 436 steps past the signature and reported version
 * `4022250974.1144201745` — **confidently, with no note and no refusal.** The
 * module's central claim is that a report says only what is known, and its own
 * version field was the one place that claim was false.
 *
 * ▶ So the scan is BOUNDED and anything past the bound reports no version at all.
 * That converts the failure from a fabricated number into a stated absence, which
 * is the most this build can honestly do without a corpus. It does NOT make the
 * number right when one IS produced — see `HEADER_SCAN_LIMIT`.
 *
 * ⚠ Separately, the pair is never translated to a product year: this build has not
 * verified which year each pair corresponds to, and a table asserting "major 30
 * means the 2021 release" on the strength of a guess would be worse than no table,
 * because it would be believed. When someone has a corpus of `.skp` files to check
 * against, `PRODUCTS` below is the one place that changes.
 *
 * ⛔⛔ **"THE GEOMETRY IS A LICENCE, NOT A TECHNIQUE" USED TO STAND HERE, AND
 * `spec.md` HAD ALREADY RETRACTED IT.** This paragraph quoted §13.2 saying `.skp`
 * needed the SKP authoring application's own SDK, whose terms would have to be
 * checked against A11, and added **"and that is still true"**. It is not, and it
 * was not when written: §13.2 was corrected on 2026-09-06 — ***in capitals: the
 * `.skp` row said it needs that SDK, and it does not*** — and its table row now
 * reads "does NOT need the SDK". The sentence this module quoted exists nowhere in
 * the repository any more.
 *
 * ⚠ `docs/formats/FORMATS.md` §3b puts it the other way up: `.skp` is *"reachable, licence-clean,
 * and mostly already reverse-engineered"*, on an MIT reader with no GPL dependency
 * (re-verified 2026-09-18). **`.skp` is blocked on a FILE, not on a licence** — and
 * a module header that says "licence" sends the next reader to the wrong problem.
 *
 * ⚠⚠ The SDK's own terms are a real question and a SEPARATE one: it is free of
 * charge, and Trimble's agreement requires a separate distribution licence to ship
 * it inside a proprietary product. That matters only if Draft ever wants the SDK,
 * which on the current reading it does not. `docs/formats/SKP_READER_AUDIT.md` carries both.
 */

const SKP_SIGNATURE = utf16Signature("SketchUp Model");
/** The signature lives at the very head; a bounded scan covers an optional BOM. */
const SIGNATURE_SEARCH_LIMIT = 64;

/**
 * How far past the signature a UTF-16 NUL terminator may be, in bytes.
 *
 * ⚠⚠ **A BOUND ON THE DAMAGE, NOT A CHECK THAT THE ANSWER IS RIGHT.** Nothing here
 * verifies that the eight bytes after a terminator ARE the version — no corpus has
 * been read, and no plausibility range is asserted on the integers because this
 * build has no evidence for one. Inventing "a major version is under 100" would be
 * the same unsupported claim the `PRODUCTS` table refuses to make.
 *
 * ⛔ What it does buy is that a wrong guess fails LOUDLY and CHEAPLY. Unbounded,
 * the walk covered 2 MB in 3.3 ms — so a 400 MB model spends most of a second
 * reaching a conclusion, which is precisely the objection `SIGNATURE_SEARCH_LIMIT`
 * was given sixteen lines above and this scan was not.
 *
 * 128 bytes is 64 UTF-16 units: generous enough for the signature to be the head of
 * a longer version string.
 *
 * ⛔⛔ **"FAR TOO SHORT TO LAND ON UNRELATED ZERO BYTES" USED TO END THAT SENTENCE,
 * AND THE TEST FILE REFUTES IT SIXTY LINES AWAY.** `skp.test.ts`'s known-wrong pin
 * shows a length prefix of 14 — `0E 00 00 00` — supplying a false terminator TWO
 * bytes in. Every small little-endian integer in a binary header does. The distance
 * is bounded; the error is not, and the bound does nothing about zeros that are
 * right there. ⚠ The claim is worse than idle: it is the reason nobody looked.
 */
const HEADER_SCAN_LIMIT = 128;

export interface SkpInfo {
  /** Raw header version integers, exactly as the file states them. */
  version: { major: number; minor: number } | null;
  /**
   * The product name, ONLY when this build can vouch for the mapping.
   *
   * Null is the honest and expected answer today — see the ⚠ above.
   */
  product: string | null;
  /**
   * Which container the BYTES are in — and only that.
   *
   * ⚠⚠ This used to be documented as "true for the pre-2013 containers, which wrap
   * the model in a CFB". Withdrawn: `"cfb"` means a compound file parsed, which is
   * a fact, and it carries no evidence that the file is an SKP model or that it is
   * from before 2013. Both of those are read into it by the note, not by this.
   */
  container: "native" | "cfb" | "zip";
  /** SKP 2021+ ZIP header version text inside `{...}` when `container === "zip"`. */
  zipHeaderVersion?: string;
  /** Streams, when the model is CFB-wrapped or ZIP-wrapped. Empty otherwise. */
  entries: CfbEntry[];
  notes: string[];
}

export interface SkpFailure {
  error: string;
}

export function isSkpFailure(v: SkpInfo | SkpFailure): v is SkpFailure {
  return "error" in v;
}

/**
 * Verified header-version to product mappings.
 *
 * Empty by design rather than by omission. Every entry added here is a claim the
 * report will make to a drafter, so an entry belongs here only once someone has
 * opened a file from that release and read the numbers off it.
 */
const PRODUCTS: Record<string, string> = {};
const SKP_2021_ZIP_HEAD = new Uint8Array([0xff, 0xfe, 0xff, 0x0e]);
const ZIP_LFH_SIG = 0x04034b50;
const ZIP_CD_SIG = 0x02014b50;
const ZIP_EOCD_SIG = 0x06054b50;
const utf8Decoder = new TextDecoder("utf-8", { fatal: false });

function readZipDirectorySync(bytes: Uint8Array): { entries: CfbEntry[]; headerVersion: string | null } | null {
  // Look for SKP 2021+ header prefix FF FE FF 0E followed by UTF-16LE text and ZIP PK\x03\x04.
  const hasPrefix =
    bytes.length >= 4 &&
    bytes[0] === SKP_2021_ZIP_HEAD[0] &&
    bytes[1] === SKP_2021_ZIP_HEAD[1] &&
    bytes[2] === SKP_2021_ZIP_HEAD[2] &&
    bytes[3] === SKP_2021_ZIP_HEAD[3];
  const pkAt = indexOfBytes(bytes, [0x50, 0x4b, 0x03, 0x04], 512);
  if (!hasPrefix && pkAt !== 0) return null;
  if (pkAt < 0) return null;

  let headerVersion: string | null = null;
  if (hasPrefix && pkAt > 4) {
    let text = "";
    for (let i = 4; i + 1 < pkAt; i += 2) {
      const code = bytes[i]! | (bytes[i + 1]! << 8);
      if (code === 0) break;
      text += String.fromCharCode(code);
    }
    const clean = text.replace(/^\{|\}$/g, "").trim();
    if (clean) headerVersion = clean;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries: CfbEntry[] = [];
  // Try EOCD + Central Directory first.
  const minPos = Math.max(0, bytes.length - 65557);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === ZIP_EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd >= 0) {
    const cdOffset = view.getUint32(eocd + 16, true) + pkAt;
    const rawCdOffset = view.getUint32(eocd + 16, true);
    let cursor = rawCdOffset < bytes.length && view.getUint32(rawCdOffset, true) === ZIP_CD_SIG ? rawCdOffset : cdOffset;
    const count = view.getUint16(eocd + 10, true);
    for (let k = 0; k < count && cursor + 46 <= bytes.length; k++) {
      if (view.getUint32(cursor, true) !== ZIP_CD_SIG) break;
      const nameLen = view.getUint16(cursor + 28, true);
      const extraLen = view.getUint16(cursor + 30, true);
      const commentLen = view.getUint16(cursor + 32, true);
      const uncompSize = view.getUint32(cursor + 24, true);
      if (cursor + 46 + nameLen > bytes.length) break;
      const path = utf8Decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
      const leaf = path.replace(/\/$/, "").split("/").pop() || path;
      entries.push({
        name: leaf,
        path,
        type: path.endsWith("/") ? "storage" : "stream",
        size: uncompSize,
      });
      cursor += 46 + nameLen + extraLen + commentLen;
    }
  }
  // Fallback: walk Local File Headers from pkAt if CD was truncated or relative-offset shifted.
  if (entries.length === 0 && pkAt + 30 <= bytes.length && view.getUint32(pkAt, true) === ZIP_LFH_SIG) {
    const nameLen = view.getUint16(pkAt + 26, true);
    const compSize = view.getUint32(pkAt + 18, true);
    const uncompSize = view.getUint32(pkAt + 22, true);
    if (pkAt + 30 + nameLen <= bytes.length) {
      const path = utf8Decoder.decode(bytes.subarray(pkAt + 30, pkAt + 30 + nameLen));
      const leaf = path.replace(/\/$/, "").split("/").pop() || path;
      entries.push({
        name: leaf,
        path,
        type: path.endsWith("/") ? "storage" : "stream",
        size: uncompSize || compSize,
      });
    }
  }
  return { entries, headerVersion };
}

export function readSkp(bytes: Uint8Array): SkpInfo | SkpFailure {
  /*
   * ⛔⛔ **THIS BRANCH IDENTIFIES THE CONTAINER AND NOTHING ELSE, and the comment
   * that used to sit here claimed otherwise.** It read: *a CFB-wrapped model also
   * carries the signature — inside a stream — and testing for the container is what
   * tells the two apart.* It does not. Testing for the container separates a native
   * SKP from a compound file; it says nothing about whether a compound file is a
   * SKP, and **no SKP byte is checked on this path at all** — not at the head,
   * not in a stream, not anywhere.
   *
   * ⛔ So ANY compound file reaching here is reported as an SKP model AND dated
   * to before 2013, confidently, in one sentence. `skpContainer.test.ts` pins it
   * with an RVT-shaped container, with an EMPTY container, and by showing that
   * carrying the signature and not carrying it produce identical reports.
   *
   * ⚠ It is reachable: `sniff()` routes a compound file to `"skp"` on the strength
   * of the `.skp` EXTENSION alone. The identification is the filename's, and
   * `readSkp` cannot see the filename — `readRvt(bytes, path)` takes one and this
   * does not.
   *
   * ⚠⚠ The DATE is a second unsourced claim on top: nothing here establishes that
   * the compound container is the pre-2013 one. The only third-party account found
   * puts SKP files in a compound/MFC container through 2020 and in a different one
   * from 2021. Fixing the sentence is a catalogue change — `docs/formats/SKP_READER_AUDIT.md`.
   */
  const cfb = readCfb(bytes);
  if (!isCfbFailure(cfb)) {
    const notes = [
      t("convert.skp.cfbWrapped"),
    ];
    return { version: null, product: null, container: "cfb", entries: cfb.entries, notes };
  }

  const zip = readZipDirectorySync(bytes);
  if (zip) {
    return {
      version: null,
      product: null,
      container: "zip",
      ...(zip.headerVersion ? { zipHeaderVersion: zip.headerVersion } : {}),
      entries: zip.entries,
      notes: [
        t("convert.skp.zipWrapped", {
          version: zip.headerVersion ?? "2021+",
          entries: String(zip.entries.length),
        }),
      ],
    };
  }

  const at = indexOfBytes(bytes, SKP_SIGNATURE, SIGNATURE_SEARCH_LIMIT);
  // ⚠⚠ **THE ONLY UNKEYED DRAFTER-FACING STRING LEFT IN `io/convert/`.** It reaches
  // the import report through `convert.ts`'s `[info.error]`, so a French build
  // prints this line in English. Every sibling refusal in this directory goes
  // through `t(…)`; the 2026-08-26 sweep that keyed them (74f3da1c) did not reach
  // this one, and it has been the fallthrough for a malformed CFB ever since —
  // see `skpContainer.test.ts`. Keying it needs `catalog.ts` and the `FR_FR` block.
  if (at < 0) return { error: "no SKP header signature in the first bytes" };

  const r = new Reader(bytes);
  /*
   * The two integers are assumed to follow the signature's UTF-16 NUL terminator.
   * Scanned rather than taken at a fixed offset because a leading BOM is present
   * in some releases and not others, and the signature may be the head of a longer
   * string — but scanned WITHIN A BOUND, because past that bound a "terminator" is
   * an incidental pair of zero bytes and not a terminator at all.
   *
   * ⚠ The end of the buffer stops the walk as well as the bound: a file that is
   * shorter than the window must not read past its own end.
   */
  const scanStart = at + SKP_SIGNATURE.length;
  const scanEnd = Math.min(scanStart + HEADER_SCAN_LIMIT, bytes.length - 1);
  // ⚠ An explicit flag rather than inferring "found" from where the cursor
  // stopped: the two exits differ by one step and reading the stop position is
  // how an off-by-one becomes a version number nobody can question.
  let terminated = false;
  let cursor = scanStart;
  for (; cursor < scanEnd; cursor += 2) {
    if (bytes[cursor] === 0 && bytes[cursor + 1] === 0) {
      terminated = true;
      break;
    }
  }

  const notes: string[] = [];
  let version: { major: number; minor: number } | null = null;

  if (!terminated) {
    /*
     * ⛔⛔ No terminator in the window, so the layout is not the one assumed above.
     * Reporting the next eight bytes anyway is what produced 4022250974 — a number
     * a drafter has no way to doubt. Saying nothing about the version is the only
     * honest answer, and it is DIFFERENT from `truncatedHeader`: the file is not
     * short, it is shaped in a way this build does not recognise.
     */
    notes.push(t("convert.skp.unrecognisedHeader"));
  } else {
    cursor += 2;
    const major = r.u32(cursor);
    const minor = r.u32(cursor + 4);
    version = major === null || minor === null ? null : { major, minor };
    if (!version) notes.push(t("convert.skp.truncatedHeader"));
  }

  const key = version ? `${version.major}.${version.minor}` : "";
  const product = PRODUCTS[key] ?? null;
  if (version && !product) {
    // Stated rather than hidden. A drafter who sees the raw numbers can tell us
    // which release they came from, which is how the table above gets filled.
    notes.push(
      t("convert.skp.unknownVersion", { version: `${version.major}.${version.minor}` }),
    );
  }

  return { version, product, container: "native", entries: [], notes };
}

/** Report lines describing an SKP model, one per line per §13.2's rule. */
export function describeSkp(info: SkpInfo): string[] {
  // ⚠ `{product}` is the SKP authoring application's own release name, read
  // from the header — data, not prose. Only the word "model" around it
  // translates.
  const out: string[] = [
    info.product ? t("convert.skp.modelNamed", { product: info.product }) : t("convert.skp.modelPlain"),
  ];
  out.push(...info.notes);
  return out;
}
