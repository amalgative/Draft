import { describe, expect, test } from "vitest";
import { Drawing } from "./drawing";
import { DEFAULT_APPEARANCE, type HatchEntity } from "./entity";
import {
  GRADIENT_KINDS,
  gradientBlendFactor,
  gradientGeometry,
  gradientStops,
  interpolateHexColor,
  makeHatchFields,
} from "./hatch";
import { rotateEntity, mirrorEntity } from "../geometry/transform";
import { serialize, deserialize } from "../../io/amdr";
import { PAPER_SIZES } from "./layout";
import { plotPrimitives } from "../export/plotGeometry";
import { plotSheet } from "../export/plotSheet";
import { plotLayoutToPdf } from "../export/plotPdf";
import { exportDxf } from "../export/dxf";

const SQUARE = [
  { x: 1, y: 1 },
  { x: 9, y: 1 },
  { x: 9, y: 7 },
  { x: 1, y: 7 },
];

describe("gradient hatch engine and exports", () => {
  test("interpolates hex colors and computes stops across all 6 gradient kinds", () => {
    expect(interpolateHexColor("#000000", "#ffffff", 0)).toBe("#000000");
    expect(interpolateHexColor("#000000", "#ffffff", 1)).toBe("#ffffff");
    expect(interpolateHexColor("#1e40af", "#93c5fd", 0.5)).toBe("#5983d6");

    for (const kind of GRADIENT_KINDS) {
      const stops = gradientStops({
        kind,
        color1: "#ff0000",
        color2: "#0000ff",
        angle: 0,
      });
      expect(stops.length).toBeGreaterThanOrEqual(2);
      expect(gradientBlendFactor(kind, 0)).toBeGreaterThanOrEqual(0);
      expect(gradientBlendFactor(kind, 1)).toBeLessThanOrEqual(1);
    }

    const lin = gradientGeometry(
      { minX: 0, minY: 0, maxX: 10, maxY: 4 },
      { kind: "linear", color1: "#ff0000", color2: "#0000ff", angle: 0 },
    );
    expect(lin.radial).toBe(false);
    expect(lin.p0.x).toBeCloseTo(0);
    expect(lin.p1.x).toBeCloseTo(10);

    const sph = gradientGeometry(
      { minX: 0, minY: 0, maxX: 10, maxY: 10 },
      { kind: "spherical", color1: "#ff0000", color2: "#0000ff", angle: 0 },
    );
    expect(sph.radial).toBe(true);
    expect(sph.radius).toBeGreaterThan(5);
  });

  test("rotateEntity and mirrorEntity preserve and update gradient angle", () => {
    const h: HatchEntity = {
      id: "h1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([], [SQUARE], {
        patternName: "SOLID",
        gradient: { kind: "linear", color1: "#112233", color2: "#445566", angle: 0.25 },
      }),
    };
    const rotated = rotateEntity(h, { x: 0, y: 0 }, Math.PI / 2) as HatchEntity;
    expect(rotated.gradient?.angle).toBeCloseTo(0.25 + Math.PI / 2);

    const mirrored = mirrorEntity(
      h,
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ) as HatchEntity;
    expect(mirrored.gradient?.angle).toBeCloseTo(-0.25);
  });

  test("amdr serialize/deserialize round-trips gradient hatch fields", () => {
    const d = new Drawing("g-rt", "Gradient RoundTrip");
    const h: HatchEntity = {
      id: d.nextId(),
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([], [SQUARE], {
        patternName: "SOLID",
        gradient: {
          kind: "cylinder",
          color1: "#0f766e",
          color2: "#99f6e4",
          angle: Math.PI / 4,
          centered: true,
        },
      }),
    };
    d.add(h);

    const raw = serialize(d);
    const reloaded = deserialize(raw, "g-rt").drawing;
    const got = reloaded.get(h.id) as HatchEntity | undefined;
    expect(got?.gradient).toEqual(h.gradient);
  });

  test("plotPrimitives, plotSheet monochrome, plotPdf, and DXF handle linear and spherical gradients", async () => {
    const linHatch: HatchEntity = {
      id: "hlin",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([], [SQUARE], {
        patternName: "SOLID",
        gradient: { kind: "linear", color1: "#1e40af", color2: "#93c5fd", angle: Math.PI / 6 },
      }),
    };
    const sphHatch: HatchEntity = {
      id: "hsph",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([], [SQUARE], {
        patternName: "SOLID",
        gradient: { kind: "spherical", color1: "#dc2626", color2: "#fef08a", angle: 0 },
      }),
    };

    const prims = plotPrimitives(linHatch as never, {
      color: "#ffffff",
      lineweight: 0.25,
      linetype: "Continuous",
    } as never);
    expect(prims).toHaveLength(1);
    expect(prims[0]).toMatchObject({ kind: "fill", gradient: linHatch.gradient });

    // PDF rendering for both linear and spherical gradient hatches
    const d = new Drawing("g-pdf", "Gradient PDF");
    const layout = d.addLayout("Sheet", PAPER_SIZES["ANSI-A"].size);
    d.setActiveSpace(layout.id);
    d.add({ ...linHatch, id: d.nextId(), layerId: d.activeLayer });
    d.add({ ...sphHatch, id: d.nextId(), layerId: d.activeLayer });

    const pdfResult = await plotLayoutToPdf(d, layout);
    expect(pdfResult.bytes.length).toBeGreaterThan(500);

    // Monochrome plot flattens gradient colors to black ink cleanly via plotSheet
    const recorded: unknown[] = [];
    plotSheet(
      d,
      layout,
      {
        draw(p) {
          if (p.kind === "fill") recorded.push(p);
        },
        pushClip() {},
        popClip() {},
      },
      { ink: "mono" },
    );
    expect(recorded.length).toBe(2);
    for (const fill of recorded as Array<{ gradient?: { color1: string; color2: string } }>) {
      expect(fill.gradient?.color1).toBe("#000000");
      expect(fill.gradient?.color2).toBe("#000000");
    }

    // DXF export falls back to SOLID hatch using gradient color1 (model space)
    const dModel = new Drawing("g-dxf", "Gradient DXF");
    dModel.add({ ...linHatch, id: dModel.nextId() });
    const dxfOut = exportDxf(dModel);
    expect(dxfOut.text).toContain("SOLID");
    expect(dxfOut.text).toContain("HATCH");
  });
});
