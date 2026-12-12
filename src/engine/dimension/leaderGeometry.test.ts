import { describe, expect, it } from "vitest";
import { leaderGeometry } from "./leaderGeometry";
import { dimensionGeometry, measureDimension } from "./geometry";
import { trimDimLineUnderArrows } from "./arrowhead";
import { makeDimensionFields } from "../scene/dimension";
import { defaultDimStyles, scaledDimStyle, type DimStyle } from "../scene/dimStyle";
import { pt } from "../geometry/vec";

/**
 * §8.11's leader geometry.
 *
 * ⚠ **Every fixture is drawn to the RIGHT and then to the LEFT**, because the
 * landing direction and the text alignment are the two decisions this module
 * makes and a leader drawn one way cannot tell either of them from a constant.
 */
const style = (over: Partial<DimStyle> = {}): DimStyle => ({
  ...defaultDimStyles()[0],
  ...over,
});

/** Arrow at `arrow`, bend at `bend`, note `note`. */
const leader = (arrow: { x: number; y: number }, bend: { x: number; y: number }, note = "NOTE") =>
  makeDimensionFields("leader", arrow, bend, bend, { styleId: "Standard", textOverride: note });

describe("the shape it draws", () => {
  it("runs arrow → bend → landing, in that order", () => {
    const g = leaderGeometry(leader(pt(0, 0), pt(5, 5)), style({ leaderLanding: 3 }), "")!;
    expect(g.dimLine).toEqual([
      [
        { x: 0, y: 0 },
        { x: 5, y: 5 },
      ],
      [
        { x: 5, y: 5 },
        { x: 8, y: 5 },
      ],
    ]);
  });

  it("puts the arrowhead at the POINT, aimed along the leader", () => {
    const g = leaderGeometry(leader(pt(0, 0), pt(5, 0)), style(), "")!;
    expect(g.arrows).toHaveLength(1);
    expect(g.arrows[0].at).toEqual({ x: 0, y: 0 });
    // Pointing FROM the bend TO the arrow: due west, which is π.
    expect(Math.abs(g.arrows[0].angle)).toBeCloseTo(Math.PI, 9);
    expect(g.arrows[0].kind).toBe(defaultDimStyles()[0].arrow);
  });

  it("draws no arrowhead when the style has none", () => {
    const g = leaderGeometry(leader(pt(0, 0), pt(5, 0)), style({ arrow: "none" }), "")!;
    expect(g.arrows).toEqual([]);
    // And still draws the line — a leader with no head is a style choice, not a
    // reason to draw nothing.
    expect(g.dimLine).toHaveLength(2);
  });

  it("runs the LANDING the way the leader was travelling, both ways", () => {
    const right = leaderGeometry(leader(pt(0, 0), pt(5, 2)), style({ leaderLanding: 3 }), "")!;
    const left = leaderGeometry(leader(pt(10, 0), pt(5, 2)), style({ leaderLanding: 3 }), "")!;
    expect(right.dimLine[1][1].x).toBeCloseTo(8);
    expect(left.dimLine[1][1].x).toBeCloseTo(2);
    // §8.11: the text is aligned AWAY from the landing, or a right-to-left
    // leader would put its note back across its own line.
    expect(right.text.hAlign).toBe("left");
    expect(left.text.hAlign).toBe("right");
    expect(right.text.at.x).toBeGreaterThan(right.dimLine[1][1].x);
    expect(left.text.at.x).toBeLessThan(left.dimLine[1][1].x);
  });

  it("keeps the note HORIZONTAL however the leader runs", () => {
    for (const bend of [pt(5, 5), pt(-5, 5), pt(-5, -5), pt(5, -5)]) {
      const g = leaderGeometry(leader(pt(0, 0), bend), style(), "")!;
      expect(g.text.rotation).toBe(0);
    }
  });

  it("refuses a leader with no length, rather than drawing a degenerate one", () => {
    expect(leaderGeometry(leader(pt(4, 4), pt(4, 4)), style(), "")).toBeNull();
  });
});

describe("the note", () => {
  it("IS the text override — nothing measured reaches it", () => {
    const g = leaderGeometry(leader(pt(0, 0), pt(5, 0), "SEE DETAIL 3"), style(), "12.5")!;
    expect(g.text.content).toBe("SEE DETAIL 3");
    expect(g.measurement).toBe(0);
  });

  it("substitutes NOTHING for `<>`, because there is no measurement", () => {
    // ⚠ The fixture has to contain `<>`. `applyTextOverride` only substitutes
    // there, so a note without one reads the same whatever is passed as the
    // measurement — a mutation swapping in `formatted` survived exactly that,
    // and this is the case that can tell them apart.
    const g = leaderGeometry(leader(pt(0, 0), pt(5, 0), "TYP <> OFF"), style(), "12.5")!;
    expect(g.text.content).toBe("TYP  OFF");
    expect(g.text.content).not.toContain("12.5");
  });

  it("is EMPTY when there is no note, and the line is still drawn", () => {
    const g = leaderGeometry(leader(pt(0, 0), pt(5, 0), ""), style(), "")!;
    expect(g.text.content).toBe("");
    expect(g.dimLine).toHaveLength(2);
    expect(g.arrows).toHaveLength(1);
  });

  it("takes its height from the dimension STYLE", () => {
    const g = leaderGeometry(leader(pt(0, 0), pt(5, 0)), style({ textHeight: 7 }), "")!;
    expect(g.text.height).toBe(7);
  });

  it("scales with the annotation scale, landing included (§8.8)", () => {
    const at5 = leaderGeometry(
      leader(pt(0, 0), pt(5, 0)),
      scaledDimStyle(style({ leaderLanding: 3, textHeight: 2.5 }), 5),
      "",
    )!;
    expect(at5.text.height).toBe(12.5);
    // A leader at 1:100 whose landing did not scale would have a metre of
    // horizontal line under a 2.5 mm note.
    expect(at5.dimLine[1][1].x - at5.dimLine[1][0].x).toBeCloseTo(15);
  });
});

describe("it is a DIMENSION, and reaches through the dispatcher", () => {
  it("is dispatched by dimType, like every other kind", () => {
    const d = leader(pt(0, 0), pt(5, 0), "N");
    const direct = leaderGeometry(d, style(), "")!;
    // ⚠ The dispatcher also stops the line at a closed filled head's base
    // (`arrowhead.ts`) — the ONE thing it adds, for every kind alike.
    trimDimLineUnderArrows(direct);
    const dispatched = dimensionGeometry(d, style(), "");
    expect(dispatched).toEqual(direct);
    expect(direct.dimLine[0]![0]).toEqual({ x: 1.5, y: 0 });
  });

  it("measures nothing, and says so as zero", () => {
    expect(measureDimension(leader(pt(0, 0), pt(5, 5)))).toBe(0);
  });
});
