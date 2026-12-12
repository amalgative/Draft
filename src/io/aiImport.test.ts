import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see pdfRealFiles.test.ts
import { existsSync, readFileSync } from "node:fs";
import { aiFlavour, importAi } from "./aiImport";
import type { PdfjsLike, PdfPageLike } from "./pdfImport";
import { sniff } from "./convert/sniff";
import { privatePath, withPrivate } from "../testing/privateFixtures";
import type { EntityId } from "../engine/scene/entity";

/**
 * ⚠⚠ **THE TWO REAL `.ai` FILES ARE THE ORACLE, AND THE HERMETIC CASES BELOW
 * ARE BUILT FROM BYTES COPIED OUT OF THEM.**
 *
 * This project has been burned by the opposite: `skp.ts` reported a version
 * derived from a layout nobody had checked, and its test wrote into a
 * zero-filled buffer **exactly the bytes the reader scanned for**, so reader and
 * test agreed about a file that did not exist. Every hand-built buffer here is
 * therefore a transcription rather than an invention — `OCG_265` and `OCG_266`
 * are the literal dictionaries out of `banner.ai`, and `LEGACY_HEADER` is the
 * literal opening of the PostScript stream inside **both** files' private data.
 *
 * ⚠ And the numbers the gated cases assert were taken by a DIFFERENT program:
 * the entity counts against poppler's `pdftocairo -svg`, the private-artwork
 * byte counts and the layer counts by a standalone scan of the raw files. Where
 * this file pins a figure, something other than this reader produced it.
 */

const ids = (): (() => EntityId) => {
  let n = 0;
  return () => `e${++n}` as EntityId;
};

/**
 * ⚠ pdf.js's opcode numbers are arbitrary and unexported; what matters is that
 * the reader looks them up through `pdfjs.OPS` rather than hardcoding them, so
 * any distinct set proves the same thing. Shaped after `pdfRealFiles.test.ts`.
 */
const OPS = {
  constructPath: 91,
  endPath: 92,
  clip: 93,
  eoClip: 94,
  save: 95,
  restore: 96,
  transform: 97,
  showText: 98,
  showSpacedText: 99,
  paintImageXObject: 100,
  paintInlineImageXObject: 101,
  beginMarkedContent: 110,
  beginMarkedContentProps: 111,
  endMarkedContent: 112,
} as const;

/** moveTo(0,0) lineTo(100,0) lineTo(100,50), in the reader's packed opcodes. */
const RUN = [0, 0, 0, 1, 100, 0, 1, 100, 50];
const path = (): [number, number[], null] => [0, [...RUN], null];

const stub = (
  fnArray: number[],
  argsArray: unknown[],
  items: { str: string; transform: number[] }[] = [],
): PdfjsLike => {
  const page: PdfPageLike = {
    view: [0, 0, 612, 792],
    rotate: 0,
    getOperatorList: () => Promise.resolve({ fnArray, argsArray }),
    getTextContent: () => Promise.resolve({ items }),
    getViewport: () => ({ width: 612, height: 792 }),
    render: () => ({ promise: Promise.resolve() }),
  };
  return {
    getDocument: () => ({ promise: Promise.resolve({ numPages: 1, getPage: () => Promise.resolve(page) }) }),
    OPS: OPS as unknown as Record<string, number>,
  };
};

const oc = (id: string): [string, { type: string; id: string }] => ["OC", { type: "OCG", id }];

/**
 * ⚠⚠ **TRANSCRIBED FROM `banner.ai`, byte for byte including the carriage
 * returns.** The AI authoring application writes `\r` as its only
 * end-of-line and no space between the dictionary and `obj`, and a reader
 * tuned to `\n` would pass a hand-typed fixture and fail every real file.
 */
const OCG_265 = "265 0 obj\r<</Intent 276 0 R/Name(Layer 2)/Type/OCG/Usage 277 0 R>>\rendobj\r";
const OCG_266 = "266 0 obj\r<</Intent 278 0 R/Name(Layer 1)/Type/OCG/Usage 279 0 R>>\rendobj\r";

/** A buffer with the shape `aiImport` scans: a PDF head, objects, private data. */
const file = (...objects: string[]): Uint8Array => {
  const text =
    "%PDF-1.5\r%\xe2\xe3\xcf\xd3\r" +
    "1 0 obj\r<</Pages 3 0 R/Type/Catalog>>\rendobj\r" +
    objects.join("") +
    "60 0 obj\r<</AIMetaData 61 0 R/AIPrivateData1 62 0 R>>\rendobj\r" +
    "62 0 obj\r<</Length 30896>>\rstream\r\n%%BoundingBox: 0 0 1 1\rendstream\rendobj\r";
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
};

const ascii = (s: string): Uint8Array => {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
};

/**
 * ⚠⚠ **NOT INVENTED — this is the literal opening of the stream inside
 * `/AIPrivateData` in BOTH real files**, recovered by inflating the
 * `%AI12_CompressedData` blob. A pre-CS `.ai` is that same encoding written to
 * disk directly, which is why the legacy detector can be tested against real
 * bytes despite no pre-CS file existing on this machine.
 */
const LEGACY_HEADER =
  "%!PS-Adobe-3.0 \r\n%%Creator: Adobe Illustrator(R) 17.0\r\n%%AI8_CreatorVersion: 22.1.0\r\n";

// --- what the file IS ---------------------------------------------------------

describe("aiFlavour", () => {
  it("a PDF carrying a private-artwork stream is artwork", () => {
    expect(aiFlavour(file(OCG_265))).toBe("pdf");
  });

  /**
   * ⚠⚠ **THE CONTROL THAT MAKES THE CASE ABOVE MEAN ANYTHING.** A detector that
   * answered `"pdf"` for any `%PDF-` header would pass it — and would then route
   * every PDF a drafter owns into an artwork importer. The header alone is not
   * the signal; the private-data stream is.
   */
  it("⚠ CONTROL — a plain PDF is not artwork", () => {
    expect(aiFlavour(ascii("%PDF-1.7\r1 0 obj\r<</Type/Catalog>>\rendobj\r"))).toBe(null);
  });

  it("a PostScript file naming the same creator is the legacy form", () => {
    expect(aiFlavour(ascii(LEGACY_HEADER))).toBe("postscript");
  });

  /**
   * ⚠ CONTROL — `%!PS-Adobe` is EVERY PostScript and EPS file ever written. A
   * detector keyed on the header alone would call a LaTeX figure an `.ai`.
   */
  it("⚠ CONTROL — PostScript from another producer is not artwork", () => {
    expect(aiFlavour(ascii("%!PS-Adobe-3.0 EPSF-3.0\r\n%%Creator: dvips(k) 5.997\r\n"))).toBe(null);
  });

  it("⚠ neither is a DWG, an empty file, or a one-byte file", () => {
    expect(aiFlavour(ascii("AC1032\x00\x00\x00"))).toBe(null);
    expect(aiFlavour(new Uint8Array(0))).toBe(null);
    expect(aiFlavour(ascii("%"))).toBe(null);
  });

  /**
   * ⚠⚠ **THE SCAN IS BOUNDED AT 1 MB AND THIS IS WHAT THAT COSTS.** Stated as a
   * test rather than left in a comment, because the limit is a real decision
   * with a real edge: a whole-file scan measured **214 ms on a 59 MB PDF**, paid
   * by every drafter opening any PDF to answer a question about `.ai`.
   *
   * ⚠ The consequence is benign and `sniff` is what makes it so: the file is
   * still detected as `pdf`, which is TRUE, and `equivalent()` pairs `ai` with
   * `pdf` so the drafter is never told their correctly-named file is mislabelled.
   * Both real files put the marker at **50,635** and **50,225** bytes, ~20×
   * inside the bound.
   */
  it("⚠ a marker past the 1 MB bound is not found — the honest limit of a cheap scan", () => {
    const far = ascii("%PDF-1.5\r" + " ".repeat(1_100_000) + "/AIPrivateData1 62 0 R\r");
    expect(aiFlavour(far), "past the bound").toBe(null);
    const near = ascii("%PDF-1.5\r" + " ".repeat(900_000) + "/AIPrivateData1 62 0 R\r");
    expect(aiFlavour(near), "⚠ CONTROL — inside the bound it IS found").toBe("pdf");
  });
});

// --- layers, which are the thing a PDF does not have --------------------------

describe("artwork layers", () => {
  it("each marked-content section puts its geometry on the layer it names", async () => {
    const pdfjs = stub(
      [OPS.beginMarkedContentProps, OPS.constructPath, OPS.endMarkedContent,
       OPS.beginMarkedContentProps, OPS.constructPath, OPS.endMarkedContent],
      [oc("265R"), path(), [], oc("266R"), path(), []],
    );
    const r = await importAi(file(OCG_265, OCG_266), ids(), "0", pdfjs);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.layers, "in the order the page opens them").toEqual(["Layer 2", "Layer 1"]);
    expect(r.value.entities.map((e) => e.layerId)).toEqual(["Layer 2", "Layer 1"]);
    expect(r.value.layersUnnamed).toBe(0);
    expect(r.value.layersEmpty).toBe(0);
  });

  /**
   * ⚠⚠ **`banner.ai`'s actual shape, and the case that made `layersEmpty`
   * exist.** It opens three sections and paints in one. Without this number a
   * drafter seeing three layers in their own editor and one in Draft cannot
   * tell whether Draft lost two or whether two were empty.
   */
  it("a section that paints nothing is counted, and NO layer is made for it", async () => {
    const pdfjs = stub(
      [OPS.beginMarkedContentProps, OPS.endMarkedContent,
       OPS.beginMarkedContentProps, OPS.constructPath, OPS.endMarkedContent],
      [oc("265R"), [], oc("266R"), path(), []],
    );
    const r = await importAi(file(OCG_265, OCG_266), ids(), "0", pdfjs);
    if (!r.ok) throw new Error("expected a read");
    expect(r.value.layers, "an empty section is not a layer to create").toEqual(["Layer 1"]);
    expect(r.value.layersEmpty).toBe(1);
  });

  /**
   * ⚠⚠ **A GROUP WITH NO READABLE NAME LANDS ON THE ACTIVE LAYER AND SAYS SO.**
   * That outcome is identical to a file with no layers at all, so without the
   * count the two are indistinguishable — which is the silent-degradation shape
   * §13.2 exists to forbid.
   */
  it("a group whose dictionary is not in the file is counted, not guessed", async () => {
    const pdfjs = stub(
      [OPS.beginMarkedContentProps, OPS.constructPath, OPS.endMarkedContent],
      [oc("999R"), path(), []],
    );
    const r = await importAi(file(OCG_265), ids(), "0", pdfjs);
    if (!r.ok) throw new Error("expected a read");
    expect(r.value.layersUnnamed).toBe(1);
    expect(r.value.layers).toEqual([]);
    expect(r.value.entities.map((e) => e.layerId), "on the layer the caller gave").toEqual(["0"]);
  });

  /**
   * ⚠⚠ **CONTROL — the scanner must not read a name out of any dictionary that
   * happens to have one.** A `/Font` or a `/Page` carrying `/Name` sits in every
   * real PDF; without the `/Type/OCG` test, `265R` would resolve to whatever
   * object 265 turned out to be and the artwork would arrive on a layer called
   * after a font.
   */
  it("⚠ CONTROL — a dictionary that is not an OCG never supplies a layer name", async () => {
    const decoy = "265 0 obj\r<</BaseFont/Helvetica/Name(F1)/Subtype/Type1/Type/Font>>\rendobj\r";
    const pdfjs = stub(
      [OPS.beginMarkedContentProps, OPS.constructPath, OPS.endMarkedContent],
      [oc("265R"), path(), []],
    );
    const r = await importAi(file(decoy), ids(), "0", pdfjs);
    if (!r.ok) throw new Error("expected a read");
    expect(r.value.layers, "F1 is a font, not a layer").toEqual([]);
    expect(r.value.layersUnnamed).toBe(1);
  });

  /**
   * ⚠⚠ **THE KEY MUST BE SPELLED pdf.js's WAY OR THE LOOKUP FAILS SILENTLY.**
   * pdf.js writes a reference as `${num}R` at generation 0 and `${num}R${gen}`
   * otherwise. A wrong key produces an UNNAMED group — a legitimate outcome —
   * so the failure would look exactly like a file with no layer names, and no
   * test that only ever used generation 0 could see it.
   */
  it("⚠ a non-zero generation is keyed pdf.js's way", async () => {
    const gen2 = "265 2 obj\r<</Name(Layer 9)/Type/OCG>>\rendobj\r";
    const pdfjs = stub(
      [OPS.beginMarkedContentProps, OPS.constructPath, OPS.endMarkedContent],
      [oc("265R2"), path(), []],
    );
    const r = await importAi(file(gen2), ids(), "0", pdfjs);
    if (!r.ok) throw new Error("expected a read");
    expect(r.value.layers).toEqual(["Layer 9"]);
  });

  /**
   * ⚠ Two different groups sharing one name is ORDINARY — `banner.ai` holds 25
   * OCG objects carrying 3 names. The name is the layer id, so they collapse to
   * one layer; counting groups would have reported 25 layers on a 3-layer file.
   */
  it("⚠ two groups with the same name are one layer", async () => {
    const twin = "300 0 obj\r<</Name(Layer 1)/Type/OCG>>\rendobj\r";
    const pdfjs = stub(
      [OPS.beginMarkedContentProps, OPS.constructPath, OPS.endMarkedContent,
       OPS.beginMarkedContentProps, OPS.constructPath, OPS.endMarkedContent],
      [oc("266R"), path(), [], oc("300R"), path(), []],
    );
    const r = await importAi(file(OCG_266, twin), ids(), "0", pdfjs);
    if (!r.ok) throw new Error("expected a read");
    expect(r.value.layers).toEqual(["Layer 1"]);
    expect(r.value.entities.map((e) => e.layerId)).toEqual(["Layer 1", "Layer 1"]);
    expect(r.value.layersEmpty, "the second group is not empty — it is the same layer").toBe(0);
  });
});

// --- text, whose layer has to be DEDUCED --------------------------------------

const TEXT_ITEM = { str: "toml++", transform: [12, 0, 0, 12, 100, 200] };

describe("text on a layer", () => {
  /**
   * ⚠⚠ **A DEDUCTION, NOT A PAIRING.** `getTextContent` is a second read that
   * returns strings with no marked-content context, so the only sound statement
   * is: *if every text-showing operator on the page was inside one group, the
   * strings belong to that group.* Measured on `banner.ai` — two operators,
   * both inside `266R`, two strings.
   */
  it("strings land on the layer when every show operator was in one group", async () => {
    const pdfjs = stub(
      [OPS.beginMarkedContentProps, OPS.constructPath, OPS.showText, OPS.showText, OPS.endMarkedContent],
      [oc("266R"), path(), [], [], []],
      [TEXT_ITEM, { ...TEXT_ITEM, str: "second" }],
    );
    const r = await importAi(file(OCG_266), ids(), "0", pdfjs);
    if (!r.ok) throw new Error("expected a read");
    expect(r.value.entities.map((e) => e.layerId)).toEqual(["Layer 1", "Layer 1", "Layer 1"]);
  });

  /**
   * ⚠⚠ **AND WHEN THE DEDUCTION DOES NOT HOLD, IT REFUSES TO GUESS.** Two
   * groups showed text and the strings arrive unattributed, so they go to the
   * caller's layer. Pairing the Nth string with the Nth operator would pass
   * this case and be a plausible-looking wrong answer on a real sheet — pdf.js
   * does not emit one item per operator.
   */
  it("⚠ but not when two groups showed text — the active layer, not a guess", async () => {
    const pdfjs = stub(
      [OPS.beginMarkedContentProps, OPS.showText, OPS.endMarkedContent,
       OPS.beginMarkedContentProps, OPS.constructPath, OPS.showText, OPS.endMarkedContent],
      [oc("265R"), [], [], oc("266R"), path(), [], []],
      [TEXT_ITEM],
    );
    const r = await importAi(file(OCG_265, OCG_266), ids(), "0", pdfjs);
    if (!r.ok) throw new Error("expected a read");
    const text = r.value.entities.filter((e) => e.type === "text");
    expect(text).toHaveLength(1);
    expect(text[0]!.layerId).toBe("0");
  });
});

// --- refusals -----------------------------------------------------------------

describe("what cannot be read", () => {
  it("a PostScript-era file is refused before pdf.js is asked anything", async () => {
    const exploding = {
      getDocument: () => {
        throw new Error("pdf.js must not be reached for a PostScript file");
      },
      OPS: {},
    } as unknown as PdfjsLike;
    const r = await importAi(ascii(LEGACY_HEADER), ids(), "0", exploding);
    expect(r).toEqual({ ok: false, refusal: "postscript" });
  });

  /**
   * ⚠ A `.ai` saved without PDF compatibility: all its artwork, no readable
   * page. Distinguished from `postscript` because the drafter's next action
   * differs — one is a re-save with a setting changed, the other a conversion.
   */
  it("a file with no readable page is refused with its own reason", async () => {
    const r = await importAi(file(OCG_265), ids(), "0", stub([], []));
    expect(r).toEqual({ ok: false, refusal: "noPage" });
  });

  /**
   * ⚠⚠ **`importAi` NEVER THROWS.** Before 2026-10-18 whatever pdf.js threw escaped,
   * and the drafter read its message. The real-pdf.js cases are in
   * `importLanded.test.ts`; these pin the classification on its own.
   */
  const rejecting = (name: string): PdfjsLike =>
    ({
      getDocument: () => ({ promise: Promise.reject(Object.assign(new Error("raw parser words"), { name })) }),
      OPS: {},
    }) as unknown as PdfjsLike;

  it("⚠ pdf.js asking for a password is `encrypted`, by the exception's name", async () => {
    const r = await importAi(file(OCG_265), ids(), "0", rejecting("PasswordException"));
    expect(r).toEqual({ ok: false, refusal: "encrypted" });
  });

  it("⚠ anything else pdf.js throws is `damaged`", async () => {
    const r = await importAi(file(OCG_265), ids(), "0", rejecting("InvalidPDFException"));
    expect(r).toEqual({ ok: false, refusal: "damaged" });
  });

  it("an empty file and a renamed non-PDF are told apart before pdf.js is asked", async () => {
    const exploding = {
      getDocument: () => {
        throw new Error("pdf.js must not be reached");
      },
      OPS: {},
    } as unknown as PdfjsLike;
    expect(await importAi(new Uint8Array(0), ids(), "0", exploding)).toEqual({ ok: false, refusal: "empty" });
    expect(await importAi(ascii("AC1032\x00\x00\x00"), ids(), "0", exploding)).toEqual({ ok: false, refusal: "notPdf" });
  });

  /**
   * ⚠ CONTROL — pdf.js finds `%PDF-` anywhere in the first 1,024 bytes, so a
   * file with junk ahead of its header is one it reads. It must reach pdf.js,
   * not be refused here as "not a PDF".
   */
  it("⚠ CONTROL — junk ahead of the header still reaches pdf.js", async () => {
    const r = await importAi(ascii("\r\n\r\n%PDF-1.5\r1 0 obj\r<<>>\rendobj\r"), ids(), "0", stub([], []));
    expect(r).toEqual({ ok: false, refusal: "noPage" });
  });
});

// --- the router ---------------------------------------------------------------

describe("sniff", () => {
  it("artwork is named, and a correctly-named file is not contradicted", () => {
    const got = sniff(file(OCG_265), "logo.ai");
    expect(got.format).toBe("ai");
    expect(got.extensionSaid, "the name and the bytes agree").toBeUndefined();
  });

  /**
   * ⚠⚠ **NEITHER DIRECTION IS A DISAGREEMENT, and that is `equivalent()`'s
   * job.** An `.ai` IS a PDF — measured, both real files are `%PDF-1.5` — so a
   * `.pdf` holding artwork and an `.ai` whose marker fell past the bounded scan
   * are both files whose name is right. Reporting either would train a drafter
   * to ignore the message, which is the fault the binary-DXF pair was added for.
   */
  it("⚠ a PDF holding artwork, and an .ai read as a plain PDF, are both fine", () => {
    const asPdf = sniff(file(OCG_265), "artwork.pdf");
    expect(asPdf.format).toBe("ai");
    expect(asPdf.extensionSaid).toBeUndefined();

    const plain = sniff(ascii("%PDF-1.7\r1 0 obj\r<</Type/Catalog>>\rendobj\r"), "logo.ai");
    expect(plain.format).toBe("pdf");
    expect(plain.extensionSaid).toBeUndefined();
  });

  /**
   * ⚠⚠ **THE DISAGREEMENT THAT IS STILL WORTH HAVING.** The pair above must not
   * swallow a real mismatch — an `.ai` that is actually a DWG is a thing that
   * happens, and a router that reported nothing would be the defect the pair
   * was added to avoid, one level along.
   */
  it("⚠ CONTROL — an .ai holding a DWG IS reported", () => {
    const got = sniff(ascii("AC1032\x00\x00\x00\x00\x00\x00"), "logo.ai");
    expect(got.format).toBe("dwg");
    expect(got.extensionSaid).toBe("ai");
  });

  it("the legacy form is still recognised as artwork, so it can be refused by name", () => {
    expect(sniff(ascii(LEGACY_HEADER), "old.ai").format).toBe("ai");
  });
});

// --- the real files -----------------------------------------------------------

/**
 * The two files are the tomlplusplus project's documentation artwork (MIT,
 * github.com/marzer/tomlplusplus, docs/images at master, fetched 2026-10-18),
 * kept in the PRIVATE fixtures root's AI/ folder with that project's LICENSE.
 * They used to be read from another project's checkout that vendored the
 * library, which vanished with that checkout; the private root is ours.
 */
const CORPUS = privatePath("AI/");
const REAL = ["logo.ai", "banner.ai"] as const;

/**
 * ⚠⚠ **The skip is made to prove the absence** — `pdfRealFiles.test.ts`'s seal.
 * A directory present but missing one of the two is a rename, and fails here
 * rather than quietly shrinking the run.
 */
it("⚠⚠ the .ai corpus is both files or neither", () => {
  if (!existsSync(CORPUS)) return;
  const missing = REAL.filter((f) => !existsSync(CORPUS + f));
  expect(missing, `${CORPUS} exists but is missing ${missing.join(", ")}`).toEqual([]);
});

withPrivate([CORPUS]).describe("⛔ the real files, through the real pdf.js", () => {
  const loadPdfjs = async (): Promise<PdfjsLike> => {
    const m = await import("pdfjs-dist/legacy/build/pdf.mjs");
    (m as unknown as { GlobalWorkerOptions: { workerSrc: string } }).GlobalWorkerOptions.workerSrc =
      new URL("../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).href;
    return m as unknown as PdfjsLike;
  };

  const bytesOf = (name: string): Uint8Array => new Uint8Array(readFileSync(CORPUS + name));

  it("⛔⛔ both are PDF-based artwork — the measurement this whole module rests on", () => {
    for (const name of REAL) {
      const b = bytesOf(name);
      expect(String.fromCharCode(...b.subarray(0, 8)), name).toBe("%PDF-1.5");
      expect(aiFlavour(b), name).toBe("pdf");
      expect(sniff(b, name).format, name).toBe("ai");
    }
  });

  /**
   * ⚠⚠ **THE COUNTS COME FROM POPPLER, NOT FROM THIS READER.**
   * `pdftocairo -svg` — a different implementation by different authors —
   * renders **6 body paths** from each file, and `logo.ai`'s coordinates agree
   * exactly once poppler's y-down SVG is flipped about the 512-unit page.
   * `banner.ai` has two strings on top of its six paths, which poppler outlines
   * into 46 glyph `<use>` elements and this reader keeps as TEXT.
   */
  it.each([
    { name: "logo.ai", polylines: 6, text: 0 },
    { name: "banner.ai", polylines: 6, text: 2 },
  ])("⛔ $name gives $polylines polylines and $text strings", async ({ name, polylines, text }) => {
    const r = await importAi(bytesOf(name), ids(), "0", await loadPdfjs());
    if (!r.ok) throw new Error(`${name} refused: ${r.refusal}`);
    expect(r.value.entities.filter((e) => e.type === "polyline")).toHaveLength(polylines);
    expect(r.value.entities.filter((e) => e.type === "text")).toHaveLength(text);
    // ⚠ Nothing in either file reaches the loss channels, and saying so is the
    // point: a reader that counted every path as skipped would pass the counts
    // above. It also records that those channels are UNEXERCISED by a real `.ai`.
    expect([...r.value.pdf.skipped], name).toEqual([]);
    expect([...r.value.pdf.unsupported], name).toEqual([]);
    expect([...r.value.pdf.overdrawn], name).toEqual([]);
    expect(r.value.pdf.approximated, name).toBe(0);
  }, 120_000);

  /**
   * ⚠⚠ **ONE AND THREE, AND A SECOND STRUCTURE IN THE FILE AGREES.** The page
   * opens 1 optional-content section in `logo.ai` and 3 in `banner.ai`. The
   * private artwork stream — inflated separately, by a different program —
   * carries `%AI5_BeginLayer` exactly once and exactly three times. Two records
   * written by different parts of the AI authoring application, the same
   * answer both times.
   *
   * ⚠ Everything paints into ONE of them in both files, which is why the layer
   * that receives geometry is `Layer 1` in each and the other two are empty.
   */
  it.each([
    { name: "logo.ai", layers: ["Layer 1"], empty: 0 },
    { name: "banner.ai", layers: ["Layer 1"], empty: 2 },
  ])("⛔ $name recovers $layers with $empty empty", async ({ name, layers, empty }) => {
    const r = await importAi(bytesOf(name), ids(), "0", await loadPdfjs());
    if (!r.ok) throw new Error(`${name} refused: ${r.refusal}`);
    expect(r.value.layers).toEqual(layers);
    expect(r.value.layersEmpty).toBe(empty);
    expect(r.value.layersUnnamed, "every group the page opened was named").toBe(0);
    // ⚠ EVERY entity, text included. Before the `showing` hook the two strings
    // in `banner.ai` landed on the caller's layer beside six paths that did not.
    expect(new Set(r.value.entities.map((e) => e.layerId)), name).toEqual(new Set(layers));
  }, 120_000);

  /**
   * ⚠⚠ **THE LOSS, AND IT IS MOST OF THE FILE.** Both figures were taken by a
   * standalone scan of the raw bytes before this reader existed, and are exact
   * rather than approximate: the sentence a drafter gets is *"86% of this file
   * is editable artwork Draft does not read"*, and a number quoted to somebody
   * is not allowed to be an estimate.
   *
   * ⚠ Inflating the `%AI12_CompressedData` blob inside these streams yields
   * **855,373** and **857,367** bytes of `%!PS-Adobe-3.0` artwork — gradients,
   * symbols, brush patterns, placed rasters — none of which Draft reads.
   */
  it.each([
    { name: "logo.ai", bytes: 334_481, percent: 86 },
    { name: "banner.ai", bytes: 311_210, percent: 83 },
  ])("⛔⛔ $name holds $bytes bytes of unreadable artwork — $percent% of it", async ({ name, bytes, percent }) => {
    const all = bytesOf(name);
    const r = await importAi(all, ids(), "0", await loadPdfjs());
    if (!r.ok) throw new Error(`${name} refused: ${r.refusal}`);
    expect(r.value.privateArtworkBytes).toBe(bytes);
    expect(Math.round((100 * r.value.privateArtworkBytes) / all.length)).toBe(percent);
  }, 120_000);
});
