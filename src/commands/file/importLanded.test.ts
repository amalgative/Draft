import { describe, expect, it, vi } from "vitest";

/** Every file this suite "reads", by path — text, handed out as text or bytes. */
const FILES = new Map<string, string>();

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  const read = (p: string): string => {
    const text = FILES.get(p);
    if (text === undefined) throw new Error(`no such file: ${p}`);
    return text;
  };
  return {
    ...actual,
    hasTauri: vi.fn(() => false),
    readTextFile: vi.fn(async (p: string) => read(p)),
    readFileBytes: vi.fn(async (p: string) => new Uint8Array([...read(p)].map((c) => c.charCodeAt(0)))),
  };
});

/**
 * ⚠ The AI row's pdf.js, with its worker found on disk — the loader's `?url`
 * import is a bundler's answer and vitest has none (`io/pdfSheet.test.ts`).
 */
vi.mock("../../io/pdfjsLoader", () => ({
  loadPdfjs: async () => {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "../../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      import.meta.url,
    ).href;
    return pdfjs;
  },
}));

import { IMPORT_FORMATS, importFormatFor } from "./importFormats";
import { Drawing } from "../../engine/scene/drawing";
import { History } from "../../engine/commands/history";
import type { CommandContext } from "../types";
import type { StringKey } from "../../i18n/catalog";
import { t } from "../../i18n/t";

/**
 * **Every IMPORT row answers "did anything LAND?" — and a refusal answers no.**
 *
 * ⛔⛔ IMPORT closes the tab it minted when a row answers `false` (decided
 * 2026-10-03: IMPORT always opens a new tab). `importCreatesDrawing.test.ts`
 * drives that through the DXF row only; this drives EVERY row with a file it
 * must refuse, so a row that said `true` over a refusal — leaving an empty
 * `DrawingN` under the error — fails here by name.
 *
 * ⚠ The success half is asked of the rows whose fixtures fit in a line. The
 * heavier readers (DWG, 3DM, AI, IFC, STEP) are asked only to refuse; their
 * `true` is the same expression as the row's own "placed" branch.
 */
function contextFor(drawing: Drawing, said: string[]): CommandContext {
  let n = 0;
  return {
    drawing,
    history: new History(),
    nextId: () => `t${n++}`,
    echo: (m: string) => said.push(m),
  } as unknown as CommandContext;
}

async function landed(extension: string, content: string): Promise<{ ok: boolean; said: string[]; drawing: Drawing }> {
  const path = `/home/me/plans/sample.${extension}`;
  FILES.set(path, content);
  const drawing = new Drawing("d", "D");
  const said: string[] = [];
  const format = importFormatFor(extension);
  expect(format, `no IMPORT row for .${extension}`).toBeDefined();
  const ok = await format!.importFrom(contextFor(drawing, said), path);
  return { ok, said, drawing };
}

const GARBAGE = "this is not a model of anything at all\n";

describe("⛔⛔ a refused file answers `false`, row by row", () => {
  // ⚠ One per ROW, by its first extension — `extensions[0]` rather than a
  // hand-written list, so a row added to `IMPORT_FORMATS` is asked too.
  // ⚠ The AI row joined this loop on 2026-10-18. Until then it THREW on garbage —
  // pdf.js's `Invalid PDF structure.` — and was pinned here as known wrong;
  // the sentences it says now are asked for by name in the block below.
  for (const row of IMPORT_FORMATS) {
    const extension = row.extensions[0]!;
    it(`${row.label}: nothing landed, and it said why`, async () => {
      const { ok, said, drawing } = await landed(extension, GARBAGE);
      expect(drawing.count, "the fixture was not refused — the case is vacuous").toBe(0);
      expect(said.length, "the row refused in silence").toBeGreaterThan(0);
      expect(ok, `${row.label} answered "landed" over a refusal — IMPORT would leave an empty tab`).toBe(false);
    }, 60_000);
  }

  /**
   * ⚠ A file that PARSES and holds nothing is the other refusal, and garbage
   * never reaches it: the mesh rows refuse garbage before `placeMesh`, and the
   * SVG row before its empty branch. A mutation found the gap (2026-10-03).
   */
  it("⚠ a mesh with no faces, and an SVG with no shapes, answer false", async () => {
    const obj = await landed("obj", "v 0 0 0\nv 1 0 0\nv 0 1 0\n");
    expect(obj.said.length, "the empty OBJ said nothing").toBeGreaterThan(0);
    expect(obj.ok).toBe(false);
    const svg = await landed("svg", '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(svg.said.length, "the empty SVG said nothing").toBeGreaterThan(0);
    expect(svg.ok).toBe(false);
  });

  it("⚠ and a file that cannot be READ answers false too", async () => {
    const drawing = new Drawing("d", "D");
    const said: string[] = [];
    const ok = await importFormatFor("dxf")!.importFrom(contextFor(drawing, said), "/nowhere/gone.dxf");
    expect(said.join(" ")).toMatch(/gone\.dxf/);
    expect(ok).toBe(false);
  });
});

describe("⛔ a file that arrived answers `true`", () => {
  const cases: [string, string][] = [
    [
      "dxf",
      ["0", "SECTION", "2", "ENTITIES", "0", "LINE", "8", "0", "10", "0", "20", "0", "11", "10", "21", "5",
        "0", "ENDSEC", "0", "EOF"].join("\r\n") + "\r\n",
    ],
    ["svg", '<svg xmlns="http://www.w3.org/2000/svg"><line x1="0" y1="0" x2="10" y2="10"/></svg>'],
    ["obj", "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n"],
    [
      "stl",
      "solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n",
    ],
  ];
  for (const [extension, content] of cases) {
    it(`.${extension}`, async () => {
      const { ok, said, drawing } = await landed(extension, content);
      expect(drawing.count, `nothing arrived: ${said.join(" | ")}`).toBeGreaterThan(0);
      expect(ok, "a file that arrived answered false — IMPORT would close its tab").toBe(true);
    });
  }
});

/**
 * ⛔⛔ **A BROKEN `.ai` IS REFUSED WITH A SENTENCE, NEVER WITH pdf.js's OWN
 * WORDS.** Before 2026-10-18 every case below reached the drafter as the parser's
 * exception — `Invalid PDF structure.`, `The PDF file is empty, i.e. its size
 * is zero bytes.`, `No password given` — through the real pdf.js, which is what
 * runs here too.
 *
 * ⚠⚠ **THE CONTROL COMES FIRST AND IT IS WHAT MAKES THE OTHERS MEAN ANYTHING.**
 * The truncated and encrypted files are the readable one with ONE thing
 * changed. Without the control, a builder that produced unreadable PDFs would
 * pass the truncation case for the wrong reason.
 */
describe("⛔⛔ a broken .ai says what is wrong, in a sentence", () => {
  /**
   * A one-page PDF with an `/AIPrivateData1` entry, so `aiFlavour` calls it
   * artwork, and one stroked path. Offsets are counted, not guessed: pdf.js
   * would rebuild a wrong xref silently and hide a builder fault.
   */
  const aiPdf = (opts: { encrypt?: boolean } = {}): string => {
    const content = "0 0 m 100 0 l 100 50 l S\n";
    const objects = [
      "<</Type/Catalog/Pages 2 0 R/AIPrivateData1 5 0 R>>",
      "<</Type/Pages/Kids[3 0 R]/Count 1>>",
      "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R>>",
      `<</Length ${content.length}>>stream\n${content}\nendstream`,
      "<</Length 4>>stream\nabcd\nendstream",
    ];
    // ⚠ Standard security handler, revision 2, with a `/U` no empty password
    // matches — so pdf.js must ask for one, which is all an encrypted file is
    // to a reader with no way to supply it.
    if (opts.encrypt) {
      objects.push(`<</Filter/Standard/V 1/R 2/Length 40/P -4/O <${"11".repeat(32)}>/U <${"22".repeat(32)}>>>`);
    }
    let out = "%PDF-1.5\n";
    const offsets: number[] = [];
    objects.forEach((o, i) => {
      offsets.push(out.length);
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
    const id = "<00112233445566778899aabbccddeeff>";
    const encrypt = opts.encrypt ? `/Encrypt 6 0 R/ID[${id}${id}]` : "";
    out += `trailer\n<</Size ${objects.length + 1}/Root 1 0 R${encrypt}>>\nstartxref\n${xref}\n%%EOF\n`;
    return out;
  };

  /** What pdf.js says about these files, from its own messages, measured. */
  const RAW = /Invalid PDF|PDF structure|zero bytes|password given|Exception|at \w+ \(/i;

  it("⚠ CONTROL — the same builder, unbroken, lands", async () => {
    const { ok, said, drawing } = await landed("ai", aiPdf());
    expect(drawing.count, `the control did not land: ${said.join(" | ")}`).toBeGreaterThan(0);
    expect(ok).toBe(true);
  }, 60_000);

  const truncated = (): string => {
    // ⚠ Cut at 60%: inside the page's content stream, before the xref.
    // Measured on pdf.js 6.2.108, every cut from 5% to 90% rejects the same way.
    const whole = aiPdf();
    return whole.slice(0, Math.floor(whole.length * 0.6));
  };
  const cases: { name: string; content: () => string; key: StringKey }[] = [
    { name: "a truncated .ai", content: truncated, key: "fileImport.refuse.aiDamaged" },
    { name: "a renamed non-PDF", content: () => GARBAGE, key: "fileImport.refuse.aiNotPdf" },
    { name: "an encrypted PDF named .ai", content: () => aiPdf({ encrypt: true }), key: "fileImport.refuse.aiEncrypted" },
    { name: "an empty file", content: () => "", key: "fileImport.refuse.aiEmpty" },
  ];
  for (const { name, content, key } of cases) {
    it(`${name}: refused with ${key}, and no raw error`, async () => {
      const { ok, said, drawing } = await landed("ai", content());
      expect(said, "exactly the one sentence, and nothing pdf.js wrote").toEqual([t(key)]);
      expect(said.join(" "), "a parser's own words reached the drafter").not.toMatch(RAW);
      expect(drawing.count).toBe(0);
      expect(ok).toBe(false);
    }, 60_000);
  }

  /**
   * ⚠ Four sentences, not one sentence four times — a map that sent every
   * reason to one key would pass a case that only looked for "a sentence".
   */
  it("⚠ each reason has its own sentence", () => {
    expect(new Set(cases.map((c) => t(c.key))).size).toBe(cases.length);
  });
});
