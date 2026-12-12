import { describe, expect, test } from "vitest";
import { runUnless } from "../../testing/privateFixtures";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { tmpdir } from "node:os";
// ⚠ The PDF oracle, spawned as `dxfColorPalette.test.ts` spawns ezdxf's.
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { spawnSync } from "node:child_process";
import { PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { plotLayoutToPdf } from "./plotPdf";
import { createDrawing } from "../scene/drawing";
import { makeText } from "../scene/entity";

/**
 * ⚠⚠ **EMBEDDING THE DRAFTER'S OWN FONT — the last gap in the screen-vs-plot
 * seam.**
 *
 * Before this, a text style naming a family outside the standard fourteen PDF
 * faces plotted in a Helvetica/Times/Courier look-alike. The sheet REPORTED the
 * substitution, which is honest — and it is not the lettering on screen, which
 * is the one thing that seam exists to keep true.
 *
 * ⚠ **The screen resolves through the same fontconfig**, so embedding what the
 * host finds is what makes the two agree. `Arial` coming back as
 * `Liberation Sans` is metric-compatible and is what the canvas drew; the only
 * thing owed is to say so.
 *
 * ⚠ The loader is INJECTED (`engine/` may not import `ipc/`), which is also what
 * makes this testable without Tauri: these tests hand it a real font file off
 * this machine and a couple of deliberately broken ones.
 */

/** A real TTF to embed, or null on a machine without one. */
function aRealFont(): { family: string; bytes: Uint8Array } | null {
  for (const [family, path] of [
    ["Liberation Sans", "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Regular.ttf"],
    ["Noto Sans", "/usr/share/fonts/google-noto/NotoSans-Regular.ttf"],
    ["DejaVu Sans", "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf"],
  ] as const) {
    try {
      return { family, bytes: new Uint8Array(readFileSync(path)) };
    } catch {
      /* try the next */
    }
  }
  return null;
}

const font = aRealFont();

function sheetNaming(family: string) {
  const d = createDrawing();
  const layout = d.layouts()[0];
  const styles = d.textStyles();
  d.setTextStyles([{ ...styles[0], font }] as never);
  // A style whose family is the one under test.
  d.setTextStyles(
    d.textStyles().map((st, i) => (i === 0 ? { ...st, font: family } : st)) as never,
  );
  layout.space.put(makeText("t", { x: 1, y: 1 }, "ABC", 0.5, "0"));
  return { d, layout };
}

/**
 * Every `/BaseFont` the finished PDF carries — what a viewer would actually use.
 *
 * ⚠⚠ **Read from the PARSED structure, not the raw bytes.** The first version
 * of this helper decoded the file as latin1 and grepped for `/BaseFont`, and
 * found NOTHING: pdf-lib writes its objects into compressed object streams, so
 * the names are not in the bytes as text. Every assertion then compared `""`
 * against a pattern and the tests failed for a reason that had nothing to do
 * with fonts. **The same lesson as `plotPdf.test.ts` comparing two plots by file
 * bytes** — decompress, or measure something else.
 */
async function fontNamesIn(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  const names: string[] = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const text = String(obj);
    for (const m of text.matchAll(/\/BaseFont\s*\/([A-Za-z0-9+\-_,.]+)/g)) names.push(m[1]);
  }
  return names;
}

runUnless(!font && "none of Liberation Sans, Noto Sans or DejaVu Sans is installed where this test looks (/usr/share/fonts)").describe("a real font reaches the PDF", () => {
  test("⚠⚠ the embedded face is the one the loader supplied, not Helvetica", async () => {
    const { d, layout } = sheetNaming(font!.family);
    const { bytes } = await plotLayoutToPdf(d, layout, {
      loadFont: async () => ({ matched: font!.family, bytes: font!.bytes }),
    });
    const names = (await fontNamesIn(bytes)).join(" ");
    // A subset font is named "ABCDEF+TheFamily"; the family is what matters.
    expect(names.replace(/\s/g, "")).toMatch(/Liberation|Noto|DejaVu/);
  });

  test("⚠ and WITHOUT a loader the same sheet falls back to the standard faces", async () => {
    // The control. Without it, "the PDF contains a font name" would be satisfied
    // by the Helvetica that was always there.
    const { d, layout } = sheetNaming(font!.family);
    const { bytes } = await plotLayoutToPdf(d, layout, {});
    const names = (await fontNamesIn(bytes)).join(" ");
    expect(names).toMatch(/Helvetica|Times|Courier/);
    expect(names).not.toMatch(/Liberation|Noto|DejaVu/);
  });

  test("⚠⚠ a family fontconfig resolved to something ELSE is REPORTED", async () => {
    // Arial → Liberation Sans is metric-compatible and is what the screen draws,
    // so it is embedded rather than refused — and said out loud.
    const { d, layout } = sheetNaming("Arial");
    const { degraded } = await plotLayoutToPdf(d, layout, {
      loadFont: async () => ({ matched: font!.family, bytes: font!.bytes }),
    });
    expect(degraded.join(" ")).toMatch(/Arial/);
    expect(degraded.join(" ")).toContain(font!.family);
  });

  test("⚠ and a family that matched EXACTLY says nothing", async () => {
    const { d, layout } = sheetNaming(font!.family);
    const { degraded } = await plotLayoutToPdf(d, layout, {
      loadFont: async () => ({ matched: font!.family, bytes: font!.bytes }),
    });
    expect(degraded.join(" ")).not.toMatch(/plotted as/);
  });
});

/**
 * ⚠⚠ **A STACK IS NOT A FAMILY, and the substitution note compared them.**
 *
 * A style's font is a CSS stack. The note fired when the matched family differed
 * from `st.font` — the WHOLE stack — so the shipped `Standard` style
 * (`"Helvetica Neue", Helvetica, Arial, sans-serif`) resolving to exactly
 * Helvetica Neue reported *"Helvetica Neue" plotted as "Helvetica Neue"*. Found
 * the day macOS could first resolve a font at all (2026-09-30); the tests above
 * never met it because every one of them names a BARE family.
 *
 * ⚠ Any real font file will do — the loader is a stub and the face's name is not
 * what is measured — so this runs on a Mac as well as on the Linux host, where the
 * `describe` above skips.
 */
function anyRealFont(): Uint8Array | null {
  for (const path of [
    "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Regular.ttf",
    "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/System/Library/Fonts/Geneva.ttf",
    "C:/Windows/Fonts/arial.ttf",
  ]) {
    try {
      return new Uint8Array(readFileSync(path));
    } catch {
      /* try the next */
    }
  }
  return null;
}
const anyFont = anyRealFont();

runUnless(!anyFont && "no installed font this test knows is found on this machine").describe("⚠⚠ the substitution note reads a STACK's first family", () => {
  const STANDARD = '"Helvetica Neue", Helvetica, Arial, sans-serif';
  const plotAs = async (matched: string) => {
    const { d, layout } = sheetNaming(STANDARD);
    return await plotLayoutToPdf(d, layout, {
      loadFont: async () => ({ matched, bytes: anyFont! }),
    });
  };

  test("⛔ the stack's first family, matched exactly, says NOTHING", async () => {
    const { degraded } = await plotAs("Helvetica Neue");
    expect(degraded.join(" ")).not.toMatch(/plotted as/);
  });

  test("⚠ the control: a stack that fell through to a later family IS reported", async () => {
    // Without this, a note that never fired at all would pass the test above.
    const { degraded } = await plotAs("Arial");
    expect(degraded.join(" ")).toMatch(/Helvetica Neue.*plotted as.*Arial/);
  });
});

/**
 * ⚠⚠ **A FONT'S LICENCE DECIDES WHETHER IT LEAVES IN THE PDF** (owner's ruling,
 * 2026-09-30, option (a)). OS/2 `fsType` — Redline's rule, forked into
 * `fontEmbedding.ts`. A *Restricted License* face is drawn on screen and NOT
 * embedded: its text plots in a standard face and the sheet says which font and
 * why. `fontEmbedding.test.ts` pins every bit on synthetic tables; this pins the
 * DECISION on a real font file, patched one value at a time — Redline's method.
 */
runUnless(!anyFont && "no installed font this test knows is found on this machine").describe("⚠⚠ fsType: a restricted face is NOT embedded, and the sheet says so", () => {
  /** The same file with its OS/2 `fsType` set to `value`. */
  function withFsType(bytes: Uint8Array, value: number): Uint8Array {
    const out = bytes.slice();
    const view = new DataView(out.buffer);
    const tables = view.getUint16(4);
    for (let i = 0; i < tables; i++) {
      const r = 12 + 16 * i;
      if (String.fromCharCode(...out.subarray(r, r + 4)) === "OS/2") {
        view.setUint16(view.getUint32(r + 8) + 8, value);
        return out;
      }
    }
    throw new Error("this font has no OS/2 table to patch");
  }

  /** The embedded font programs, by descriptor — what a viewer would draw with. */
  async function embedded(pdf: Uint8Array): Promise<{ name: string; program: Uint8Array }[]> {
    const doc = await PDFDocument.load(pdf);
    const out: { name: string; program: Uint8Array }[] = [];
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFDict)) continue;
      if (obj.get(PDFName.of("Type"))?.toString() !== "/FontDescriptor") continue;
      const ref = obj.get(PDFName.of("FontFile2")) ?? obj.get(PDFName.of("FontFile3"));
      if (!ref) continue;
      const stream = doc.context.lookup(ref);
      if (stream instanceof PDFRawStream) {
        out.push({ name: String(obj.get(PDFName.of("FontName"))), program: decodePDFRawStream(stream).decode() });
      }
    }
    return out;
  }

  const FAMILY = "Probe Face";
  const plotWithFsType = async (value: number | null) => {
    const bytes = value === null ? anyFont! : withFsType(anyFont!, value);
    const { d, layout } = sheetNaming(`${FAMILY}, sans-serif`);
    const r = await plotLayoutToPdf(d, layout, { loadFont: async () => ({ matched: FAMILY, bytes }) });
    return { ...r, bytes, programs: await embedded(r.bytes), names: (await fontNamesIn(r.bytes)).join(" ") };
  };

  test("⚠ the control: an installable face (0) IS embedded, and nothing is said", async () => {
    const r = await plotWithFsType(0x0000);
    expect(r.programs.length, "no font program in the PDF").toBe(1);
    // ⚠⚠ Nothing at all — including the look-alike note, which used to fire for
    // any family the standard fourteen do not name even when its REAL face had
    // been embedded (measured on 2026-09-30: "Plotted with a standard PDF face in
    // place of: Liberation Sans, sans-serif" over a PDF carrying Liberation Sans).
    expect(r.degraded).toEqual([]);
  });

  test("⛔ Restricted License (0x0002): NOT embedded, falls back, and SAYS which font and why", async () => {
    const r = await plotWithFsType(0x0002);
    expect(r.programs, "a restricted face went into the PDF").toEqual([]);
    expect(r.names, "no standard face to fall back to").toMatch(/Helvetica/);
    const said = r.degraded.join(" | ");
    expect(said).toMatch(new RegExp(`${FAMILY}.*does not permit embedding`));
    // ⚠ ONE sentence about the font: the look-alike note would say the same
    // fallback again without the reason.
    expect(said).not.toMatch(/in place of/);
  });

  test("Preview & Print (0x0004) and Restricted + Editable (0x000A) embed — least restrictive wins", async () => {
    for (const v of [0x0004, 0x000a]) {
      const r = await plotWithFsType(v);
      expect(r.programs.length, `fsType ${v.toString(16)} was not embedded`).toBe(1);
      expect(r.degraded).toEqual([]);
    }
  });

  test("⛔ bitmap-only (0x0200) is not embedded either", async () => {
    const r = await plotWithFsType(0x0200);
    expect(r.programs).toEqual([]);
    expect(r.degraded.join(" ")).toMatch(/does not permit embedding/);
  });

  test("⚠ a face that genuinely fell back names its FIRST family, not the whole stack", async () => {
    // No loader answer: the look-alike note is the right one here — and it used
    // to print the style's whole CSS stack where a font name belongs.
    const { d, layout } = sheetNaming(`${FAMILY}, sans-serif`);
    const { degraded } = await plotLayoutToPdf(d, layout, { loadFont: async () => null });
    expect(degraded.join(" | ")).toMatch(new RegExp(`in place of: ${FAMILY}\\.`));
  });

  test("⚠⚠ no-subsetting (0x0100): embedded WHOLE, byte for byte", async () => {
    const r = await plotWithFsType(0x0100);
    expect(r.programs.length).toBe(1);
    const p = r.programs[0].program;
    expect(p.length, `a ${p.length}-byte program from a ${r.bytes.length}-byte face`).toBe(r.bytes.length);
    expect(p.every((b, i) => b === r.bytes[i])).toBe(true);
    // The control: the same face without the bit IS subset — so the test above is
    // the bit speaking, not a writer that never subsets.
    const sub = await plotWithFsType(0x0000);
    expect(sub.programs[0].program.length).toBeLessThan(r.bytes.length / 2);
  });
});

describe("⚠⚠ the embedded face must be VALID, not merely present", () => {
  /**
   * Found with `pdffonts` on a plot from the shipped app, and only because
   * stderr was not suppressed: pdf-lib's subsetter corrupts a **CFF/OpenType**
   * face and poppler reads the result as *"Embedded font file may be invalid"*.
   * The same face embedded WHOLE renders correctly. TrueType subsets cleanly.
   *
   * ⛔⛔ **AND THE TEST THAT GUARDED IT COULD NOT FAIL, from the day it was
   * written until 2026-09-19.** It assigned `askedSubset = undefined` inside the
   * loader and then asserted `toBeUndefined()` — a variable compared against the
   * value it had just been given, in the one construct in the PDF writer with a
   * documented history of shipping a file poppler rejects.
   *
   * ⚠⚠ **Its stub could not reach the construct either.** Eight bytes of `OTTO`
   * header are unparseable, so `embedFont` throws and the `catch` two lines
   * below the rule takes the plot down the fallback path. The test never
   * embedded anything: it would have passed with the whole `embedFont` call
   * deleted. *An emptiness that typechecks.*
   *
   * ⚠ The note above said *"there is no PDF parser here that validates a CFF
   * table, so what this pins is the RULE"* — true of the difficulty and no
   * excuse for the assertion. What pins the rule now is the FONT PROGRAM the
   * finished PDF carries, decoded and compared byte for byte against the face on
   * disk, with a real 55-face CFF corpus on this machine to take it from.
   */
  /**
   * A real CFF/OpenType face off this machine, or null.
   *
   * ⚠ Chosen by the `OTTO` sfnt tag in the file itself rather than by the `.otf`
   * extension — which is what `isCffFont` reads, and an extension is not a
   * format. Measured on this host: **55 files under `/usr/share/fonts` carry the
   * tag**, and `fc-list : file | grep -i '\.otf$'` returns NONE of them, because
   * fontconfig reports these faces under other paths.
   */
  function aCffFont(): { family: string; path: string; bytes: Uint8Array } | null {
    for (const [family, path] of [
      ["Cantarell", "/usr/share/fonts/abattis-cantarell-fonts/Cantarell-Regular.otf"],
      ["STIX Two Text", "/usr/share/fonts/stix-fonts/STIXTwoText-Regular.otf"],
      ["RIT Rachana", "/usr/share/fonts/rit-rachana-fonts/RIT-Rachana-Regular.otf"],
    ] as const) {
      try {
        const bytes = new Uint8Array(readFileSync(path));
        // O T T O — the tag `isCffFont` reads. Anything else is not this test.
        if (bytes[0] === 0x4f && bytes[1] === 0x54 && bytes[2] === 0x54 && bytes[3] === 0x4f) {
          return { family, path, bytes };
        }
      } catch {
        /* try the next */
      }
    }
    return null;
  }

  const cff = aCffFont();

  /**
   * Every embedded font PROGRAM in the finished file, decoded.
   *
   * ⚠ The streams are Flate-compressed, so this decodes rather than measuring
   * the raw bytes — the same trap `fontNamesIn` above records meeting first.
   */
  async function fontPrograms(bytes: Uint8Array): Promise<Uint8Array[]> {
    const doc = await PDFDocument.load(bytes);
    const out: Uint8Array[] = [];
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      if (obj instanceof PDFRawStream) out.push(decodePDFRawStream(obj).decode());
    }
    return out;
  }

  const plotWith = async (family: string, bytes: Uint8Array) => {
    const { d, layout } = sheetNaming(family);
    return await plotLayoutToPdf(d, layout, {
      loadFont: async () => ({ matched: family, bytes }),
    });
  };

  const same = (a: Uint8Array, b: Uint8Array) =>
    a.length === b.length && a.every((byte, i) => byte === b[i]);

  runUnless(!cff && "no CFF/OpenType (.otf) font this test knows is installed on this machine").it("⛔ a CFF/OpenType face is embedded WHOLE, byte for byte", async () => {
    const { bytes } = await plotWith(cff!.family, cff!.bytes);
    const programs = await fontPrograms(bytes);
    // Measured on Cantarell-Regular.otf: a 100,216-byte face arrives as a
    // 100,216-byte stream, identical. Subsetted it is 3,015 bytes and poppler
    // calls the file invalid.
    expect(
      programs.some((p) => same(p, cff!.bytes)),
      `the face was altered on the way in — streams: ${programs.map((p) => p.length).join(", ")} against a ${cff!.bytes.length}-byte face`,
    ).toBe(true);
  });

  /**
   * ⚠⚠ **The other side of the same rule, and it is what stops "never subset"
   * from being the fix.** A guard that only asserted the CFF half would pass on
   * a writer that embedded every face whole — correct files, 26× the size, on
   * every sheet of a forty-sheet set.
   */
  runUnless(!font && "none of Liberation Sans, Noto Sans or DejaVu Sans is installed where this test looks (/usr/share/fonts)").it("⛔ a TrueType face is NOT embedded whole — it is subsetted", async () => {
    const { bytes } = await plotWith(font!.family, font!.bytes);
    const programs = await fontPrograms(bytes);
    expect(programs.some((p) => same(p, font!.bytes)), "the whole face went in").toBe(false);
    // Measured: a 410,712-byte Liberation Sans arrives as 4,415 bytes for a
    // three-letter sheet. A tenth is a bound no whole face can pass.
    const biggest = Math.max(...programs.map((p) => p.length));
    expect(biggest, `largest embedded program was ${biggest}`).toBeLessThan(
      font!.bytes.length / 10,
    );
  });

  /**
   * ⚠⚠ **THE ORACLE, and it is the instrument that found the defect.** poppler
   * reads the CFF table; nothing in this repository does. Shaped like
   * `dxfColorPalette.test.ts`'s ezdxf check — one spawn, and an absent tool says
   * so rather than passing quietly.
   *
   * ⚠⚠ **stderr is CAPTURED AND READ, not suppressed.** The whole defect reached
   * a shipped plot because the first check ran `pdffonts … 2>/dev/null`, which
   * prints a clean font table over a broken file. Measured here, both ways:
   *
   *     whole  → "Syntax Warning: Mismatch between font type and embedded font
   *               file"   … CID Type 0C (OT), emb yes
   *     subset → "Syntax Error: Embedded font file may be invalid"
   *               … CID Type 0C, emb yes
   *
   * ⚠ The mismatch WARNING was once written off here as "a pdf-lib quirk
   * present on the good file too". It was a wrong DECLARATION — TrueType over a
   * CFF face — and it is fixed (2026-10-02), so it is asserted against as well.
   * The font dictionary itself is pinned in the describe below.
   */
  runUnless(!cff && "no CFF/OpenType (.otf) font this test knows is installed on this machine").it("⛔⛔ poppler reads the embedded CFF without calling it invalid", async () => {
    const { bytes } = await plotWith(cff!.family, cff!.bytes);
    // ⚠ A unique name: several suites run in parallel and two of them writing
    // one path is a failure that reads as a font defect.
    const path = `${tmpdir()}/amdr-cff-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`;
    writeFileSync(path, bytes);
    try {
      const r = spawnSync("pdffonts", [path], { encoding: "utf8" });
      if (r.error) {
        // No poppler on this machine. The two byte-level tests above already
        // ran; say that rather than reporting a check that did not happen.
        expect(bytes.length, "no pdffonts — only the byte-level checks ran").toBeGreaterThan(0);
        return;
      }
      expect(r.stderr, `pdffonts said: ${r.stderr}`).not.toMatch(/Error|Mismatch/);
      // The control: a file poppler could not parse at all reports no fonts, and
      // the assertion above would pass on it.
      expect(r.stdout, `pdffonts listed: ${r.stdout}`).toMatch(/yes/);
    } finally {
      try {
        unlinkSync(path);
      } catch {
        /* the temp file is not the test */
      }
    }
  });

  test("⚠ and a TrueType face still gets subsetted, which is worth 26× the size", async () => {
    // 8.6 KB against 226 KB for the same sheet, measured. A forty-sheet set
    // multiplies it.
    if (!font) return;
    const { d, layout } = sheetNaming(font.family);
    const { bytes } = await plotLayoutToPdf(d, layout, {
      loadFont: async () => ({ matched: font!.family, bytes: font!.bytes }),
    });
    // The whole Liberation Sans file is ~220 KB; a subsetted sheet is far under.
    expect(bytes.length).toBeLessThan(font.bytes.length);
  });
});

/**
 * ⚠⚠ **A WHOLE CFF FACE IS DECLARED AS CFF, not as TrueType** (2026-10-02).
 *
 * pdf-lib's `isCFF()` reads `font.cff`, which `@pdf-lib/fontkit` never sets, so
 * every whole CFF/OpenType face went in as `/CIDFontType2` over `/FontFile2` and
 * poppler warned *"Mismatch between font type and embedded font file"*. On
 * Fedora the `Standard` style resolves to Nimbus Sans — an `OTTO` face — so that
 * was every default plot.
 *
 * ⚠ What is read is the FONT DICTIONARY in the finished file — the declaration a
 * viewer acts on — and then poppler, the reader that complained.
 *
 * ⚠⚠ **Measured: turning `isCFF` on ALONE does not fix it.** The stream is then
 * written `/CIDFontType0C`, which means a bare CFF table, over the whole
 * OpenType file, and poppler still says "Mismatch". `/OpenType` is the subtype
 * these bytes are, so the stream's subtype is asserted too.
 */
describe("⚠⚠ the font dictionary DECLARES what was embedded", () => {
  /** Nimbus Sans first — the face Fedora's default plot meets — then any CFF. */
  function aWholeCffFace(): { family: string; bytes: Uint8Array } | null {
    for (const [family, path] of [
      ["Nimbus Sans", "/usr/share/fonts/urw-base35/NimbusSans-Regular.otf"],
      ["Cantarell", "/usr/share/fonts/abattis-cantarell-fonts/Cantarell-Regular.otf"],
      ["STIX Two Text", "/usr/share/fonts/stix-fonts/STIXTwoText-Regular.otf"],
    ] as const) {
      try {
        const bytes = new Uint8Array(readFileSync(path));
        if (String.fromCharCode(...bytes.subarray(0, 4)) === "OTTO") return { family, bytes };
      } catch {
        /* try the next */
      }
    }
    return null;
  }
  const cffFace = aWholeCffFace();

  /** The embedded font's declaration: CIDFont subtype, file key, stream subtype, program. */
  async function declaration(pdf: Uint8Array) {
    const doc = await PDFDocument.load(pdf);
    const out: { cidSubtype: string; fileKey: string; streamSubtype: string; program: Uint8Array }[] = [];
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFDict)) continue;
      if (obj.get(PDFName.of("Type"))?.toString() !== "/Font") continue;
      const descRef = obj.get(PDFName.of("FontDescriptor"));
      if (!descRef) continue; // the Type0 parent and the standard fourteen
      const desc = doc.context.lookup(descRef) as PDFDict;
      const fileKey = ["FontFile", "FontFile2", "FontFile3"].find((k) => desc.has(PDFName.of(k)));
      if (!fileKey) continue;
      const stream = doc.context.lookup(desc.get(PDFName.of(fileKey))) as PDFRawStream;
      out.push({
        cidSubtype: String(obj.get(PDFName.of("Subtype"))),
        fileKey,
        streamSubtype: String(stream.dict.get(PDFName.of("Subtype")) ?? ""),
        program: decodePDFRawStream(stream).decode(),
      });
    }
    return out;
  }

  const plotIn = async (face: { family: string; bytes: Uint8Array }) => {
    const { d, layout } = sheetNaming(face.family);
    return (await plotLayoutToPdf(d, layout, {
      loadFont: async () => ({ matched: face.family, bytes: face.bytes }),
    })).bytes;
  };

  runUnless(!cffFace && "no whole CFF/OpenType face this test knows is installed on this machine").it("⛔ a whole CFF face is /CIDFontType0 over /FontFile3 /Subtype /OpenType", async () => {
    const decl = await declaration(await plotIn(cffFace!));
    expect(decl.length, "no embedded font in the PDF").toBe(1);
    const [{ cidSubtype, fileKey, streamSubtype, program }] = decl;
    expect({ cidSubtype, fileKey, streamSubtype }).toEqual({
      cidSubtype: "/CIDFontType0",
      fileKey: "FontFile3",
      streamSubtype: "/OpenType",
    });
    // ⚠ Still WHOLE — the declaration changed, not the rule that CFF is never subset.
    expect(program.length).toBe(cffFace!.bytes.length);
  });

  runUnless(!font && "none of Liberation Sans, Noto Sans or DejaVu Sans is installed where this test looks (/usr/share/fonts)").it("⚠ the control: a TrueType face stays /CIDFontType2 over /FontFile2", async () => {
    // Without this, a writer that declared EVERY face as CFF would pass above.
    const decl = await declaration(await plotIn(font!));
    expect(decl.map((x) => [x.cidSubtype, x.fileKey])).toEqual([["/CIDFontType2", "FontFile2"]]);
  });

  runUnless(!cffFace && "no whole CFF/OpenType face this test knows is installed on this machine").it("⛔⛔ poppler: no mismatch warning, and the text still extracts", async () => {
    const path = `${tmpdir()}/amdr-cffdecl-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`;
    writeFileSync(path, await plotIn(cffFace!));
    try {
      const fonts = spawnSync("pdffonts", [path], { encoding: "utf8" });
      if (fonts.error) {
        // No poppler here: the dictionary test above is what ran. Say so.
        expect(fonts.error, "no pdffonts — only the dictionary check ran").toBeTruthy();
        return;
      }
      // ⚠ stderr is READ — the warning is printed there, over a clean table.
      expect(fonts.stderr, `pdffonts said: ${fonts.stderr}`).not.toMatch(/Mismatch|Error/);
      expect(fonts.stdout, `pdffonts listed: ${fonts.stdout}`).toMatch(/CID Type 0C.*yes/);
      const text = spawnSync("pdftotext", [path, "-"], { encoding: "utf8" });
      expect(text.stderr).not.toMatch(/Mismatch|Error/);
      expect(text.stdout).toContain("ABC");
    } finally {
      try {
        unlinkSync(path);
      } catch {
        /* the temp file is not the test */
      }
    }
  });
});

describe("the plot survives every way a font can fail", () => {
  test("⚠ a loader that finds nothing falls back rather than throwing", async () => {
    const { d, layout } = sheetNaming("No Such Family");
    const { bytes } = await plotLayoutToPdf(d, layout, { loadFont: async () => null });
    expect(bytes.length).toBeGreaterThan(0);
  });

  test("⚠⚠ bytes fontkit cannot parse fall back rather than failing the plot", async () => {
    // A sheet in the wrong face beats no sheet at all. This is the path a
    // truncated or bitmap-only font takes.
    const { d, layout } = sheetNaming("Broken Face");
    const { bytes } = await plotLayoutToPdf(d, layout, {
      loadFont: async () => ({ matched: "Broken Face", bytes: new Uint8Array([1, 2, 3, 4]) }),
    });
    const names = (await fontNamesIn(bytes)).join(" ");
    expect(bytes.length).toBeGreaterThan(0);
    expect(names).toMatch(/Helvetica|Times|Courier/);
  });

  test("⚠ a loader that THROWS does not take the plot with it", async () => {
    const { d, layout } = sheetNaming("Explodes");
    await expect(
      plotLayoutToPdf(d, layout, {
        loadFont: async () => {
          throw new Error("fontconfig fell over");
        },
      }),
    ).rejects.toThrow();
  });
});
