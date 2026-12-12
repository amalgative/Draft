import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import type { Point } from "../geometry/vec";

/**
 * Where a plotted PDF's ink actually LANDS ON THE PAGE.
 *
 * ⚠⚠ **This exists because reading the raw numbers out of a content stream is
 * not reading the drawing.** A content stream's coordinates mean nothing without
 * the CTM in force where they appear, and `drawSvgPath` establishes a Y-DOWN
 * frame anchored at the top of the page — so a stroke written `72 72 m` is one
 * inch from the BOTTOM only if nothing flipped it, and one inch from the TOP if
 * something did.
 *
 * Three test files were reading the raw numbers and calling them paper
 * positions. All three therefore agreed with a sink that mirrored every stroke
 * and fill about the middle of the sheet, for as long as it did so — the file
 * held the right number in the wrong frame, and a test comparing numbers cannot
 * tell those apart. **A viewer applies the CTM; so must anything claiming to
 * measure a plot.**
 *
 * ⚠ Y-UP, in points from the page's bottom-left, which is what a PDF page is
 * and what a ruler on the printed sheet measures.
 */

/** `[a, b, c, d, e, f]` — device = `(a·x + c·y + e, b·x + d·y + f)`. */
type Matrix = readonly [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/**
 * `cm` PRE-multiplies: the new matrix maps user space into the old one.
 *
 * ⚠ The order matters and is easy to get backwards — getting it wrong makes
 * nested transforms come out right only while every matrix is a translation,
 * which is the case that never catches anything.
 */
function concat(outer: Matrix, inner: Matrix): Matrix {
  const [a1, b1, c1, d1, e1, f1] = outer;
  const [a2, b2, c2, d2, e2, f2] = inner;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

const apply = (m: Matrix, x: number, y: number): Point => ({
  x: m[0] * x + m[2] * y + m[4],
  y: m[1] * x + m[3] * y + m[5],
});

const NUM = String.raw`(-?\d+\.?\d*(?:e-?\d+)?)`;
const CM = new RegExp(`^${NUM} ${NUM} ${NUM} ${NUM} ${NUM} ${NUM} cm$`);
const MOVE_OR_LINE = new RegExp(`^${NUM} ${NUM} ([ml])$`);

/**
 * Every point a content stream moves or draws to, in PAGE points, Y-UP.
 *
 * ⚠ Handles the `q`/`Q` stack, because that is the only reason the flip is
 * scoped to one primitive rather than to the rest of the sheet.
 */
export function deviceInk(stream: string): Point[] {
  const points: Point[] = [];
  const stack: Matrix[] = [];
  let ctm: Matrix = IDENTITY;
  for (const raw of stream.split("\n")) {
    const line = raw.trim();
    if (line === "q") {
      stack.push(ctm);
      continue;
    }
    if (line === "Q") {
      ctm = stack.pop() ?? IDENTITY;
      continue;
    }
    const cm = CM.exec(line);
    if (cm) {
      ctm = concat(ctm, cm.slice(1).map(Number) as unknown as Matrix);
      continue;
    }
    const ml = MOVE_OR_LINE.exec(line);
    if (ml) points.push(apply(ctm, Number(ml[1]), Number(ml[2])));
  }
  return points;
}

/** The page's operators, decompressed. */
export async function pageStream(bytes: Uint8Array, index = 0): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPage(index).node.Contents() as unknown as {
    size(): number;
    get(i: number): unknown;
  };
  let text = "";
  for (let i = 0; i < contents.size(); i++) {
    const stream = doc.context.lookup(contents.get(i) as never);
    text += new TextDecoder().decode(
      stream instanceof PDFRawStream
        ? decodePDFRawStream(stream).decode()
        : (stream as unknown as { getContents(): Uint8Array }).getContents(),
    );
  }
  return text;
}
