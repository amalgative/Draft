import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { PDFDocument, PDFOperator, lineTo, moveTo, stroke } from "pdf-lib";
import { Drawing } from "../../engine/scene/drawing";
import type { Entity, PolylineEntity, UnderlayEntity } from "../../engine/scene/entity";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { setUnderlaySheetReader } from "./underlayCommands";
import { openPdfSheet, type PdfSheet, type PdfjsLike } from "../../io/pdfImport";
import { placePagePoint } from "../../engine/scene/underlay";
import type { Point } from "../../engine/geometry/vec";

/**
 * §7.5b EXTRACT, wired to a REAL page, all the way through to entities.
 *
 * ⚠⚠ **THE TWO HALVES WERE EACH TESTED AGAINST A STUB OF THE OTHER, AND THE
 * JOIN BETWEEN THEM WAS WRONG.** `pdfSheet.test.ts` drives real pdf.js and never
 * runs the command; `underlayExtract.test.ts` drives the real command against a
 * `fakeSheet` that returns entities the test wrote itself. Neither could see
 * what the real sheet actually hands back, and what it hands back is geometry in
 * **the PDF's own coordinates** — a stroke at page (20, 20) arrives as a
 * polyline at (20, 20).
 *
 * ⚠⚠ **The command committed those straight onto the drawing.** So a drafter
 * rubber-banding over a page placed anywhere at all got their traced geometry
 * **somewhere else entirely** — at the raw page coordinates, which for a sheet
 * placed at `at: (5, 7), scale: 2` is a different part of the drawing, and for a
 * rotated one is not even the same orientation. The rectangle went IN through
 * `unplacePagePoint`; nothing brought the entities back OUT.
 *
 * ⚠ `underlayExtract.test.ts` names its first case *"hands the sheet a rectangle
 * in PAGE coordinates, not world ones"* — **one direction of the boundary was
 * checked and the other was not**, which is how a conversion ends up existing,
 * being correct, and being applied once.
 *
 * ## ⚠⚠ The identity placement is a coincidence point
 *
 * At `at: (0, 0), scale: 1, rotation: 0` page units and world units are the same
 * numbers, so the missing map is invisible — every assertion passes on both the
 * broken and the fixed code. That is the placement a fixture reaches for first,
 * and it is the one case that proves nothing. It is kept below as a NAMED
 * control rather than dropped, so the next reader can see why the others are
 * not it.
 */

async function loadPdfjs(): Promise<PdfjsLike> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "../../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
    import.meta.url,
  ).href;
  return pdfjs as unknown as PdfjsLike;
}

let pdfjs: PdfjsLike;
beforeAll(async () => {
  pdfjs = await loadPdfjs();
});

const PAGE: [number, number] = [600, 400];

/** Three 1-unit diagonal strokes at known page positions. */
const MARKS: Point[] = [
  { x: 20, y: 20 },
  { x: 70, y: 70 },
  { x: 120, y: 120 },
];

async function realSheet(): Promise<PdfSheet> {
  const doc = await PDFDocument.create();
  const page = doc.addPage(PAGE);
  const ops: PDFOperator[] = [];
  for (const m of MARKS) ops.push(moveTo(m.x, m.y), lineTo(m.x + 1, m.y + 1), stroke());
  page.pushOperators(...ops);
  return openPdfSheet(await doc.save(), pdfjs, 1);
}

const underlayAt = (p: Partial<UnderlayEntity>): UnderlayEntity =>
  ({
    id: "u1",
    layerId: "0",
    color: "BYLAYER",
    linetype: "BYLAYER",
    lineweight: -1,
    type: "underlay",
    source: { path: "/plans/A-101.pdf", page: 1 },
    at: { x: 0, y: 0 },
    rotation: 0,
    scale: 1,
    size: { width: PAGE[0], height: PAGE[1] },
    fade: 0.5,
    ...p,
  }) as UnderlayEntity;

/**
 * Run EXTRACT over the page rectangle (10,10)-(100,100), expressed in the world
 * through the underlay's own placement — which is exactly what a drafter
 * rubber-banding over the drawn page produces.
 */
async function extractCorner(e: UnderlayEntity): Promise<PolylineEntity[]> {
  const d = new Drawing("d", "D");
  d.add(e as Entity);
  const sheet = await realSheet();
  setUnderlaySheetReader(async () => ({ ok: true, sheet }) as const);

  const a = placePagePoint(e, { x: 10, y: 10 });
  const b = placePagePoint(e, { x: 100, y: 100 });

  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  const done = session.run(registry.get("underlay.extract")!);
  const settle = async () => {
    for (let i = 0; i < 40; i++) await Promise.resolve();
  };
  await settle();
  session.submitText(`${a.x},${a.y}`);
  await settle();
  session.submitText(`${b.x},${b.y}`);
  await settle();
  await done;

  return d.ordered().filter((x): x is PolylineEntity => x.type === "polyline");
}

/** The world position each surviving mark SHOULD occupy under this placement. */
const expectedStarts = (e: UnderlayEntity): Point[] =>
  [MARKS[0], MARKS[1]].map((m) => placePagePoint(e, m));

const near = (a: Point, b: Point): boolean =>
  Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;

afterEach(() => setUnderlaySheetReader(null));

describe("⚠ the instrument reaches the real reader at all", () => {
  it("extracts exactly the two marks inside the rectangle, not the third", async () => {
    // The control that makes every placement case below meaningful: if the
    // rectangle round-trip were broken the counts would be wrong and the
    // positions would be a second symptom of one fault, not a finding.
    const got = await extractCorner(underlayAt({}));
    expect(got).toHaveLength(2);
  });
});

describe("⚠⚠ extracted geometry lands where the drafter pointed", () => {
  it("⚠ CONTROL — at the identity placement it is right either way, so proves nothing", async () => {
    // Named so it cannot be mistaken for evidence. Page units and world units
    // are the same numbers here; this case passed throughout the defect.
    const e = underlayAt({});
    const got = await extractCorner(e);
    for (const want of expectedStarts(e)) {
      expect(got.some((p) => near(p.vertices[0], want))).toBe(true);
    }
  });

  it("⚠⚠ MOVED and SCALED: page (20,20) is world (45,47), not (20,20)", async () => {
    const e = underlayAt({ at: { x: 5, y: 7 }, scale: 2 });
    const got = await extractCorner(e);
    const want = expectedStarts(e);
    expect(want[0]).toEqual({ x: 45, y: 47 });
    for (const w of want) {
      expect(
        got.some((p) => near(p.vertices[0], w)),
        `nothing at ${JSON.stringify(w)}; got ${JSON.stringify(got.map((p) => p.vertices[0]))}`,
      ).toBe(true);
    }
  });

  it("⚠⚠ ROTATED: a quarter turn moves it off the page's own axes", async () => {
    // Separate from scale because a fix that mapped `at` and `scale` and forgot
    // the rotation would pass the case above completely.
    const e = underlayAt({ at: { x: 5, y: 7 }, scale: 2, rotation: Math.PI / 2 });
    const got = await extractCorner(e);
    for (const w of expectedStarts(e)) {
      expect(got.some((p) => near(p.vertices[0], w)), `nothing at ${JSON.stringify(w)}`).toBe(true);
    }
  });

  it("⚠⚠ MIRRORED: the flip is innermost, and it reaches the entities too", async () => {
    // `placePagePoint` documents the flip as a property of the page rather than
    // of the world. If extraction composed the transform in world terms instead,
    // this is the case that says so.
    const e = underlayAt({ at: { x: 5, y: 7 }, scale: 2, mirrored: true });
    const got = await extractCorner(e);
    for (const w of expectedStarts(e)) {
      expect(got.some((p) => near(p.vertices[0], w)), `nothing at ${JSON.stringify(w)}`).toBe(true);
    }
  });

  it("⚠ the whole stroke is mapped, not just its first vertex", async () => {
    // A map applied to the entity's position only would leave a 1-unit stroke
    // 1 unit long on a page placed at scale 2, where it must be 2.
    const e = underlayAt({ at: { x: 5, y: 7 }, scale: 2 });
    const got = await extractCorner(e);
    const lengths = got.map((p) =>
      Math.hypot(
        p.vertices[1].x - p.vertices[0].x,
        p.vertices[1].y - p.vertices[0].y,
      ),
    );
    for (const l of lengths) expect(l).toBeCloseTo(Math.SQRT2 * 2, 9);
  });
});
