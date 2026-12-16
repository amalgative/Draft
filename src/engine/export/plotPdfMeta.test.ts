import { describe, expect, test } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildPlotPdfMeta, parsePlotPdfMeta, plotLayoutsToPdf, POINTS_PER_INCH } from "./plotPdf";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type ViewportEntity } from "../scene/entity";
import { PAPER_SIZES, makeViewportFields } from "../scene/layout";
import { pt } from "../geometry/vec";

function sampleDrawing() {
  const d = new Drawing("meta-1", "Meta");
  d.add(makeLine(d.nextId(), pt(0, 0), pt(480, 0), d.activeLayer));

  const a1 = d.addLayout("A-101 Plan", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(a1.id);
  const vpSmall: ViewportEntity = {
    id: d.nextId(),
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(6, 6), 4, 4, { target: pt(0, 0), scale: 1 / 96 }),
  };
  const vpMain: ViewportEntity = {
    id: d.nextId(),
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(18, 12), 20, 14, { target: pt(240, 0), scale: 1 / 48 }),
  };
  d.add(vpSmall);
  d.add(vpMain);

  const d1 = d.addLayout("D-201 Details", PAPER_SIZES["ARCH-B"].size);
  return { d, a1, d1 };
}

describe("PDF auto-calibration & sheet metadata", () => {
  test("embeds Creator, Producer, Title, Subject, and parseable Keywords across sheets", async () => {
    const { d, a1, d1 } = sampleDrawing();
    const res = await plotLayoutsToPdf(d, [{ layout: a1 }, { layout: d1 }], {
      units: "inches",
      title: "Permit Set A",
    });

    const loaded = await PDFDocument.load(res.bytes);
    expect(loaded.getCreator()).toBe("Amalgative Draft");
    expect(loaded.getTitle()).toBe("Permit Set A");
    expect(loaded.getSubject()).toContain("Draft inches");

    const parsed = parsePlotPdfMeta(loaded.getKeywords());
    expect(parsed).not.toBeNull();
    expect(parsed?.version).toBe("v1");
    expect(parsed?.units).toBe("inches");
    expect(parsed?.sheets).toHaveLength(2);

    expect(parsed?.sheets[0]).toMatchObject({
      page: 1,
      name: "A-101 Plan",
      paper: "ARCH-D",
      widthIn: 36,
      heightIn: 24,
    });
    expect(parsed?.sheets[0]?.scale).toBeCloseTo(1 / 48, 5);

    expect(parsed?.sheets[1]).toMatchObject({
      page: 2,
      name: "D-201 Details",
      paper: "ARCH-B",
      widthIn: 18,
      heightIn: 12,
      scale: 1,
    });
  });

  test("infers metric paper dimensions in inches from pointsPerPaperUnit", () => {
    const d = new Drawing("meta-mm", "MM");
    const a4 = d.addLayout("S1", PAPER_SIZES.ISO_A4.size);
    const meta = buildPlotPdfMeta(d, [
      { layout: a4, options: { pointsPerPaperUnit: POINTS_PER_INCH / 25.4 } },
    ]);
    expect(meta.units).toBe("millimeters");
    expect(meta.sheets[0]?.paper).toBe("ISO_A4");
    expect(meta.sheets[0]?.widthIn).toBeCloseTo(297 / 25.4, 3);
    expect(meta.sheets[0]?.heightIn).toBeCloseTo(210 / 25.4, 3);
  });

  test("returns null when keywords lack Draft calibration tokens", () => {
    expect(parsePlotPdfMeta(undefined)).toBeNull();
    expect(parsePlotPdfMeta("cad, drawing, viewer")).toBeNull();
  });
});
