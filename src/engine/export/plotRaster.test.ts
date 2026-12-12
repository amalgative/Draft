import { describe, expect, test } from "vitest";
import { plotPrimitives, PLOT_RASTER_PIXELS, type PlotRaster } from "./plotGeometry";
import { placedCorners } from "../scene/underlay";
import { underlayClampNote, PdfSink } from "./plotPdf";
import { PDFDocument } from "pdf-lib";

/**
 * §7.5b's underlay on its way to paper — the build's first raster primitive.
 *
 * ⚠⚠ **Fixture BYTES are the point of this file.** `PlotRaster` carries encoded
 * bytes rather than a `CanvasImageSource` because the engine may not open a PDF
 * and `plotPdf` produces bytes with no canvas near it — and because a headless
 * test can hand it an array. A primitive carrying a DOM object could not be
 * watched by this suite at all, which is how an unplottable underlay would ship.
 */
const BYTES = new Uint8Array([137, 80, 78, 71]);
const IMAGE = { bytes: BYTES, mime: "image/png" as const };

function underlay(over: Record<string, unknown> = {}) {
  return {
    id: "u",
    layerId: "0",
    color: "#000000",
    lineweight: 0.25,
    linetype: "Continuous",
    type: "underlay" as const,
    source: { path: "p.pdf", page: 1 },
    at: { x: 10, y: 20 },
    rotation: 0,
    scale: 2,
    size: { width: 4, height: 3 },
    fade: 0.5,
    ...over,
  };
}

const CTX = { color: "#000000", lineweight: 0.25, dashes: [], blocks: () => undefined };
const plot = (e: unknown, ctx: Record<string, unknown> = {}) =>
  plotPrimitives(e as never, { ...CTX, ...ctx } as never);

describe("an underlay reaches the sheet, or says why it did not", () => {
  test("⚠ with no image lookup it plots NOTHING — a caller that prepared none", () => {
    // The honest absence `arrayItems` already documents. Distinct from the old
    // behaviour, which returned [] because the pipeline could not carry a raster
    // at all — a different fact, and the comment saying so is gone with it.
    expect(plot(underlay())).toEqual([]);
  });

  test("⚠ a lookup that answers null also plots nothing", () => {
    expect(plot(underlay(), { underlayImage: () => null })).toEqual([]);
  });

  test("emits one raster carrying the bytes and the mime unchanged", () => {
    const [p] = plot(underlay(), { underlayImage: () => IMAGE }) as PlotRaster[];
    expect(p.kind).toBe("raster");
    expect(p.bytes).toBe(BYTES);
    expect(p.mime).toBe("image/png");
  });

  test("⚠⚠ carries MIRRORED — the field a width/height primitive silently dropped", () => {
    // The first shape of this primitive was `width`/`height`, which cannot
    // express a flip. That is §7.4's block-reference defect exactly: a placement
    // that cannot say "reflected" plots a rotation and says nothing. `mirrored`
    // is what `placedCorners` needs, so the primitive carries what the scene
    // carries.
    const [p] = plot(underlay({ mirrored: true }), { underlayImage: () => IMAGE }) as PlotRaster[];
    expect(p.mirrored).toBe(true);
    const [q] = plot(underlay(), { underlayImage: () => IMAGE }) as PlotRaster[];
    expect(q.mirrored).toBeFalsy();
  });

  test("⚠ a mirrored page is NOT the same placement as an unmirrored one", () => {
    // The teeth for the field above: carrying the flag is worthless if nothing
    // downstream reads it, so assert the placement actually differs.
    const [p] = plot(underlay({ mirrored: true }), { underlayImage: () => IMAGE }) as PlotRaster[];
    const [q] = plot(underlay(), { underlayImage: () => IMAGE }) as PlotRaster[];
    expect(placedCorners(p)).not.toEqual(placedCorners(q));
  });

  test("carries the scene's placement, not a resolved box", () => {
    const [p] = plot(underlay({ rotation: 0.7 }), { underlayImage: () => IMAGE }) as PlotRaster[];
    expect(p.at).toEqual({ x: 10, y: 20 });
    expect(p.rotation).toBe(0.7);
    expect(p.scale).toBe(2);
    expect(p.size).toEqual({ width: 4, height: 3 });
    // ⚠ The same corners the scene would place, so the sheet and the screen
    // cannot disagree about where the page is.
    expect(placedCorners(p)).toEqual(placedCorners(underlay({ rotation: 0.7 })));
  });

  test("⚠ the FADE travels to the paper", () => {
    // §7.5b is what-you-see-is-what-you-get. A background printed at full
    // strength over a drawing faded on screen is a different sheet.
    const [p] = plot(underlay({ fade: 0.25 }), { underlayImage: () => IMAGE }) as PlotRaster[];
    expect(p.fade).toBe(0.25);
  });

  test("⚠⚠ the plot cap is measured, and above every sheet that must fit whole", () => {
    // A1 at 300dpi is 69.7 Mpx and ARCH D at 300dpi is 77.8 Mpx; both fit. The
    // measured canvas ceiling is ~268 Mpx in WebKitGTK and Chromium alike, and
    // this stays far enough below it that the failure mode is a reported clamp
    // rather than an allocation error.
    const mpx = (wmm: number, hmm: number, dpi: number) =>
      ((wmm / 25.4) * dpi * (hmm / 25.4) * dpi) / 1e6;
    expect(mpx(841, 594, 300)).toBeLessThan(PLOT_RASTER_PIXELS / 1e6);
    expect(mpx(914, 610, 300)).toBeLessThan(PLOT_RASTER_PIXELS / 1e6);
    expect(PLOT_RASTER_PIXELS / 1e6).toBeLessThan(268);
  });
});

describe("the §7.5b clamp note, built once for every plot door", () => {
  // ⚠ Built HERE and not in `printPlot`/`writePlot`, which are two doors onto
  // the same plot. A note built per caller is correct on the day both are
  // written and wrong the first time somebody adds a third — and a missing
  // `degraded` line looks exactly like a plot that had nothing to report.
  const clamped = (dpis: number[], targetDpi = 300) => ({ targetDpi, reached: dpis });

  test("says nothing when nothing clamped, and nothing when told nothing", () => {
    expect(underlayClampNote(clamped([]))).toBeNull();
    expect(underlayClampNote(undefined)).toBeNull();
  });

  test("⚠ names the resolution reached AND the target, both substituted", () => {
    const note = underlayClampNote(clamped([150]));
    expect(note).toContain("150");
    expect(note).toContain("300");
  });

  test("⚠⚠ the TARGET is substituted, never a literal in the prose", () => {
    // A literal beside the constant is the rot this repo produced all day. Move
    // the target and the sentence must move with it.
    expect(underlayClampNote(clamped([150], 600))).toContain("600");
    expect(underlayClampNote(clamped([150], 600))).not.toContain("300");
  });

  test("⚠⚠ the plural names the WORST page, which is what 'or below' can carry", () => {
    // Several pages clamp by different amounts, so no single figure describes
    // them. The plural says "at {actual} dpi OR BELOW", and the only figure that
    // sentence can carry truthfully is the worst: the first would be arbitrary
    // and the best would understate.
    const many = underlayClampNote(clamped([200, 90, 150]));
    expect(many).toContain("90");
    expect(many).toMatch(/or below/i);
    expect(many).not.toContain("200");
  });

  test("says what SURVIVED, which is the half a drafter acts on", () => {
    expect(underlayClampNote(clamped([150]))).toMatch(/geometry is unaffected/i);
  });

  test("⚠ the plural form is reachable and differs from the singular", () => {
    // One instance is not a dimension: a pair whose `.other` is never rendered
    // has never been read.
    const one = underlayClampNote(clamped([150]));
    const two = underlayClampNote(clamped([150, 120]));
    expect(one).not.toBe(two);
    expect(two).toContain("2 underlays");
  });
});

/**
 * The PDF sink's half of "where the ink lands", and whether pdf-lib takes it.
 *
 * ⚠⚠ **This is items 3 and 4 of what nothing watched.** The capability probe
 * proves WebKitGTK can MAKE JPEG bytes; it says nothing about pdf-lib accepting
 * them or about the page landing the right way up. Both are testable here,
 * headlessly, and a test that runs in the ordinary gate beats a probe that runs
 * only where WebKit exists.
 */

/** A real 1x1 JPEG. ⚠ Real bytes: a fake array would prove nothing about pdf-lib. */
const JPEG = Uint8Array.from(
  atob(
    "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof" +
      "Hh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAAB" +
      "AAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==",
  ),
  (c) => c.charCodeAt(0),
);

function pdfRaster(over: Partial<PlotRaster> = {}): PlotRaster {
  return {
    kind: "raster",
    at: { x: 1, y: 2 },
    rotation: 0,
    scale: 2,
    size: { width: 4, height: 3 },
    fade: 0.5,
    bytes: JPEG,
    mime: "image/jpeg",
    ...over,
  };
}

describe("the PDF sink places a page, and pdf-lib takes the bytes", () => {
  test("⚠⚠ pdf-lib EMBEDS these bytes and saves a real PDF", async () => {
    // Item 4. The capability probe proves the engine can encode; nothing proved
    // pdf-lib accepts what it encodes, or that the operators drawRaster pushes
    // leave a document that opens.
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 200]);
    const image = await doc.embedJpg(JPEG);
    new PdfSink(page, () => null as never, 1, { x: 0, y: 0 }, 1, () => image).draw(pdfRaster());
    const bytes = await doc.save();
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(JPEG.length);
  });

  test("⚠⚠ the concatenated matrix maps the UNIT SQUARE onto the placed corners", () => {
    // Item 3 for the PDF half. A PDF image occupies [0,1]^2 and the matrix
    // places it, so the corners of that square are what must land.
    const r = pdfRaster();
    const m = matrixFor(r);
    const page = placedCorners(r);
    // unit (0,0) -> page corner 0, (1,0) -> corner 1, (0,1) -> corner 3
    nearP({ x: m[4], y: m[5] }, page[0]);
    nearP({ x: m[0] + m[4], y: m[1] + m[5] }, page[1]);
    nearP({ x: m[2] + m[4], y: m[3] + m[5] }, page[3]);
  });

  test("⚠⚠ MIRRORED flips the handedness here too", () => {
    const det = (m: number[]) => m[0] * m[3] - m[1] * m[2];
    expect(Math.sign(det(matrixFor(pdfRaster({ mirrored: true }))))).toBe(
      -Math.sign(det(matrixFor(pdfRaster()))),
    );
  });

  test("⚠ with no resolver it draws nothing and does not throw", () => {
    const ops: unknown[][] = [];
    const page = {
      pushOperators: (...a: unknown[]) => ops.push(a),
      drawImage: (...a: unknown[]) => ops.push(a),
    };
    new PdfSink(page as never, () => null as never, 1, { x: 0, y: 0 }, 1).draw(pdfRaster());
    expect(ops).toEqual([]);
  });
});

/** The six numbers `drawRaster` concatenated, read off a recording page. */
function matrixFor(r: PlotRaster): number[] {
  let found: number[] | null = null;
  const page = {
    pushOperators: (...ops: { toString(): string }[]) => {
      for (const op of ops) {
        const m = /^([-\d.e ]+)cm$/.exec(String(op).trim());
        if (m) found = m[1].trim().split(/\s+/).map(Number);
      }
    },
    drawImage: () => {},
  };
  new PdfSink(page as never, () => null as never, 1, { x: 0, y: 0 }, 1, () => ({}) as never).draw(r);
  expect(found, "no transformation matrix was concatenated").not.toBeNull();
  return found as unknown as number[];
}

const nearP = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};
