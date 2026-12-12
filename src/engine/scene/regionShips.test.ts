import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { makePolyline, type PolyVertex, type RegionEntity } from "./entity";
import { DEFAULT_SNAPS, findSnap, type SnapSettings } from "../snap/snap";
import { geometricCentreOf } from "../geometry/centroid";
import { plotPrimitives } from "../export/plotGeometry";
import { testPlotContext } from "../export/__fixtures__/plotContext";
import { applyGripStretch, gripRoles } from "../geometry/gripEdit";
import { pt } from "../geometry/vec";
import { resolveAppearance } from "./appearance";
import { encodeClipboard, decodeClipboard } from "./clipboard";
import { flattenBlockRef } from "./blockGeometry";
import { makeBlockRefFields } from "./block";
import { editableFields } from "./properties";
import { regionCommand } from "../../commands/draw/regionCommand";
import { CommandSession } from "../../commands/session";
import { historyFor } from "../commands/historyFor";
import type { CommandDef } from "../../commands/types";

/**
 * What `COMMAND_REGISTER.html` CLAIMS §5.14's REGION already ships, driven.
 *
 * The register's sentence is "REGION converts closed polylines and circles into
 * areas — rendering, snapping, gripping, transforming, plotting and exporting".
 * Rendering, transforming, the two round trips and the booleans are each gated
 * elsewhere (`regionRender`, `region`, `dxfRegion`, `regionBoolean`). This file
 * is the rest, and it exists because one of those words was not true.
 *
 * ⚠⚠ **"Snapping" was FALSE, and the commit that shipped REGION said it in its
 * own message**: "bounds, hit-testing, box intersection, flattening, snapping,
 * transforms and the DXF writer are each one line, because every one already
 * knew how to walk a closed polyline" (`58deaf4`). It was one line in the two
 * `regionSegments` helpers behind Nearest and Perpendicular, and NO lines in
 * `characteristicPoints` — so a region offered Nearest and nothing else. No
 * Endpoint on its own corners, no Midpoint on its own edges, no geometric
 * centre. `tsc` could not enumerate it: the switch is followed by a `return`, so
 * a missing case is legal rather than an error.
 *
 * ⚠ **Every claim here is checked against an identical closed POLYLINE**, which
 * is the control that found the gap. A region's loops are `PolyVertex[]` on
 * exactly a polyline's terms, so "what the polyline answers" is the standard a
 * region has to meet, and a test that only asserted a region answers *something*
 * would have passed on the broken version for Nearest alone.
 */

const only = (k: keyof SnapSettings): SnapSettings =>
  ({ ...Object.fromEntries(Object.keys(DEFAULT_SNAPS).map((x) => [x, false])), [k]: true }) as SnapSettings;

/** The 10x10 square both shapes below are built from. */
const SQUARE: PolyVertex[] = [
  { x: 0, y: 0, bulge: 0 },
  { x: 10, y: 0, bulge: 0 },
  { x: 10, y: 10, bulge: 0 },
  { x: 0, y: 10, bulge: 0 },
];

const region = (...loops: PolyVertex[][]): RegionEntity => ({
  id: "r1",
  layerId: "0",
  color: "ByLayer",
  lineweight: "ByLayer",
  linetype: "ByLayer",
  type: "region",
  loops: loops.map((l) => l.map((v) => ({ ...v }))),
});

const inDrawing = (e: RegionEntity): Drawing => {
  const d = new Drawing("d1", "D");
  d.add({ ...e, id: d.nextId(), layerId: d.activeLayer });
  return d;
};

const regionsIn = (d: Drawing): RegionEntity[] =>
  [...d.all()].filter((e): e is RegionEntity => e.type === "region");

const settle = () => new Promise((r) => setTimeout(r, 0));

/** A session with its own History, so undo/redo can be driven directly. */
function commandHarness() {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  // ⚠ `historyFor` is the per-drawing registry the session itself uses; a fresh
  // History built here would record nothing the command did.
  return { drawing, session, history: historyFor(drawing) };
}

async function drive(session: CommandSession, def: CommandDef): Promise<void> {
  const running = session.run(def);
  await settle();
  session.cancel();
  await settle();
  await running;
}

const polyDrawing = (vs: PolyVertex[], closed = true): Drawing => {
  const d = new Drawing("d1", "D");
  d.add(makePolyline(d.nextId(), vs.map((v) => ({ ...v })), closed, d.activeLayer));
  return d;
};

describe("§5.14 the register says REGION SNAPS, and a closed polyline is the control", () => {
  const at = (d: Drawing, kind: keyof SnapSettings, cursor: ReturnType<typeof pt>) =>
    findSnap(d, { cursor, aperture: 1.5, enabled: only(kind) });

  it("⚠⚠ offers ENDPOINT on its own corners — it offered none", () => {
    const s = at(inDrawing(region(SQUARE)), "endpoint", pt(0.2, 0.2));
    expect(s?.kind).toBe("endpoint");
    expect(s?.point).toEqual(pt(0, 0));
    // and the control answers the same thing, which is what makes it a standard
    expect(at(polyDrawing(SQUARE), "endpoint", pt(0.2, 0.2))?.point).toEqual(s?.point);
  });

  it("⚠⚠ offers MIDPOINT on its own edges — it offered none", () => {
    const s = at(inDrawing(region(SQUARE)), "midpoint", pt(5.1, 0.2));
    expect(s?.kind).toBe("midpoint");
    expect(s?.point).toEqual(pt(5, 0));
    expect(at(polyDrawing(SQUARE), "midpoint", pt(5.1, 0.2))?.point).toEqual(s?.point);
  });

  it("⚠ NEAREST already worked — the one that did, so the fixture is not the reason", () => {
    const s = at(inDrawing(region(SQUARE)), "nearest", pt(3, 0.3));
    expect(s?.kind).toBe("nearest");
    expect(s?.point.y).toBeCloseTo(0, 9);
  });

  /**
   * ⚠⚠ A HOLE's edge offers what the outer boundary offers, and §5.14 already
   * decided this everywhere else: `hitTest` picks a region on its hole edge and
   * every loop has grips so a hole can be reshaped. A hole a drafter can pick
   * and drag but cannot snap to would be the one place the rule stopped.
   */
  it("⚠⚠ offers ENDPOINT and MIDPOINT on a HOLE's edge, not just the outer loop", () => {
    const hole: PolyVertex[] = [
      { x: 4, y: 4, bulge: 0 },
      { x: 6, y: 4, bulge: 0 },
      { x: 6, y: 6, bulge: 0 },
      { x: 4, y: 6, bulge: 0 },
    ];
    const d = inDrawing(region(SQUARE, hole));
    expect(at(d, "endpoint", pt(4.2, 4.2))?.point).toEqual(pt(4, 4));
    expect(at(d, "midpoint", pt(5, 4.1))?.point).toEqual(pt(5, 4));
  });

  it("⚠ a BULGED loop offers the arc's midpoint and its CENTRE, as a polyline's does", () => {
    // A circle of radius 5 about (5,0), written as two half-turn bulges.
    const circle: PolyVertex[] = [
      { x: 0, y: 0, bulge: 1 },
      { x: 10, y: 0, bulge: 1 },
    ];
    const d = inDrawing(region(circle));
    const c = at(d, "center", pt(5.1, 0.2));
    expect(c?.kind).toBe("center");
    expect(c?.point.x).toBeCloseTo(5, 9);
    expect(c?.point.y).toBeCloseTo(0, 9);
    const m = at(d, "midpoint", pt(5.1, 5.2));
    expect(m?.kind).toBe("midpoint");
    expect(m?.point.y).toBeCloseTo(5, 9);
  });
});

/**
 * §2.5's GEOMETRIC CENTRE defines itself as "a closed REGION's area centroid",
 * and a region was the one entity that did not offer it.
 *
 * ⚠⚠ **The recorded reason was refuted by the code beside it.** `centroid.ts`
 * listed a closed spline and "§16.11's REGION" together as needing "a
 * tessellation this module would have to choose a tolerance for". That sentence
 * was written 2026-09-01; `RegionEntity` landed 2026-09-04, and its loops carry
 * BULGES — so the exact arc machinery already in that file answers it with no
 * tolerance chosen and nothing that moves when the view zooms. The spline still
 * genuinely needs one. Older sibling written first.
 */
describe("§2.5 a region's GEOMETRIC CENTRE, exactly", () => {
  it("⚠ a plain square's is its middle, and equals the polyline control's", () => {
    expect(geometricCentreOf(region(SQUARE))).toEqual(
      geometricCentreOf(makePolyline("p" as never, SQUARE, true, "0")),
    );
    expect(geometricCentreOf(region(SQUARE))?.x).toBeCloseTo(5, 12);
  });

  /**
   * ⚠⚠ The hole is OFF-CENTRE on purpose. A hole at the middle of a square moves
   * the centroid nowhere, so a fixture using one agrees with an implementation
   * that ADDS the hole, one that subtracts it, and one that ignores it entirely.
   * Here: outer 100 at (5,5), hole 4 at (2,2), so (100·5 − 4·2)/96 = 5.125.
   * Adding the hole instead gives 4.885 and ignoring it gives 5.
   */
  it("⚠⚠ a HOLE is SUBTRACTED, and the fixture can tell that from adding it", () => {
    const hole: PolyVertex[] = [
      { x: 1, y: 1, bulge: 0 },
      { x: 3, y: 1, bulge: 0 },
      { x: 3, y: 3, bulge: 0 },
      { x: 1, y: 3, bulge: 0 },
    ];
    const g = geometricCentreOf(region(SQUARE, hole));
    expect(g?.x).toBeCloseTo(5.125, 12);
    expect(g?.y).toBeCloseTo(5.125, 12);
  });

  /**
   * ⚠⚠ Subtracted by MAGNITUDE rather than by winding, which is the rule the
   * hatch branch already follows: nothing promises a region's hole is wound
   * opposite its outer loop, and a co-wound hole would otherwise be ADDED to the
   * area it removes — putting the marker outside the material.
   */
  it("⚠⚠ a CO-WOUND hole still subtracts", () => {
    const ccw: PolyVertex[] = [
      { x: 1, y: 1, bulge: 0 },
      { x: 3, y: 1, bulge: 0 },
      { x: 3, y: 3, bulge: 0 },
      { x: 1, y: 3, bulge: 0 },
    ];
    const cw = [...ccw].reverse();
    expect(geometricCentreOf(region(SQUARE, ccw))?.x).toBeCloseTo(
      geometricCentreOf(region(SQUARE, cw))!.x,
      12,
    );
    expect(geometricCentreOf(region(SQUARE, cw))?.x).toBeCloseTo(5.125, 12);
  });

  /**
   * ⚠⚠ **The arc case, and it is the one a tessellation would get wrong.** A
   * half-disc of radius r has its centroid at 4r/(3π) above the flat side — an
   * exact number this can be held to. Its chord polygon has TWO vertices and
   * therefore no area at all, so every square unit of the answer comes from the
   * circular segment: an implementation that read only the chords would return
   * null here, and one that tessellated would be close but never equal.
   */
  it("⚠⚠ a HALF-DISC lands at 4r/3pi, which chords alone cannot produce", () => {
    const r = 2;
    const exact = (4 * r) / (3 * Math.PI);
    const halfDisc = (bulge: number): PolyVertex[] => [
      { x: -r, y: 0, bulge },
      { x: r, y: 0, bulge: 0 },
    ];

    /**
     * ⚠ **A POSITIVE bulge sweeps counter-clockwise**, so running from (−r,0) to
     * (r,0) it passes through (0,−r) and the disc hangs BELOW the chord. Both
     * signs are asserted because the magnitude alone cannot tell a correct
     * centroid from one reflected in the chord — and that is exactly what this
     * fixture got wrong on its first run, agreeing in all fifteen digits and in
     * neither direction.
     */
    const below = geometricCentreOf(region(halfDisc(1)));
    expect(below).not.toBeNull();
    expect(below!.x).toBeCloseTo(0, 12);
    expect(below!.y).toBeCloseTo(-exact, 12);

    const above = geometricCentreOf(region(halfDisc(-1)));
    expect(above!.y).toBeCloseTo(exact, 12);
    // and the two are genuinely distinct, so neither reading is the other's
    expect(below!.y).not.toBeCloseTo(above!.y, 6);
  });
});

/**
 * §2.5's PERPENDICULAR on a region, at the scales a site plan actually reaches.
 *
 * ⚠⚠ **The flat `1e-9` in `perpendicularOnSegments` returned ANOTHER EDGE's
 * foot.** `closestOnSegment` re-derives its `t` from `foot` rather than from
 * `from`, and `foot − a` is quantised once `a` is large, so a foot genuinely
 * inside its span missed its own re-projection by about one ulp of the
 * coordinates and was refused. `perpendicularOn` then answered with whichever
 * OTHER edge survived — wrong by a full side length. Measured before the floor:
 * 1/120 wrong at 1e7, 9 refusals and 6 wrong at 1e7.5, 13/120 wrong at 1e8.
 *
 * ⚠ 1e7 is ten kilometres drawn in millimetres. Site plan, not adversarial.
 *
 * ⚠ **Swept, not sampled.** At 1e7 only 1 rotation in 120 misfires, so four
 * single measurements agree with the broken version — which is exactly how
 * `regionSelfIntersect`'s "exact for straight edges at any scale" survived.
 */
describe("§2.5 PERPENDICULAR on a region survives survey coordinates", () => {
  /** The square rotated by `theta`, centred at `(cx,cy)`, side `s`. */
  const rotated = (s: number, theta: number, cx: number, cy: number): PolyVertex[] => {
    const c = Math.cos(theta);
    const sn = Math.sin(theta);
    const h = s / 2;
    return [
      [-h, -h],
      [h, -h],
      [h, h],
      [-h, h],
    ].map(([x, y]) => ({ x: cx + x! * c - y! * sn, y: cy + x! * sn + y! * c, bulge: 0 }));
  };

  const SWEEP = 120;

  it.each([1e6, 1e7, 10 ** 7.5, 1e8, 1e9])(
    "at a reach of %p every one of 120 rotations returns its OWN edge's foot",
    (s) => {
      let wrong = 0;
      let missing = 0;
      for (let i = 0; i < SWEEP; i++) {
        const loop = rotated(s, (i * Math.PI) / (2 * SWEEP), s, s);
        const a = loop[0]!;
        const b = loop[1]!;
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        // The pick sits square off the MIDDLE of edge 0, so its foot is
        // unambiguously inside that span at every rotation.
        const from = pt(midX + (dy / len) * (s / 4), midY - (dx / len) * (s / 4));
        const got = findSnap(inDrawing(region(loop)), {
          cursor: from,
          aperture: s,
          enabled: only("perpendicular"),
          basePoint: from,
        });
        if (!got) {
          missing++;
          continue;
        }
        // Wrong by a side length is the wrong EDGE; a few ulps is the right one.
        if (Math.hypot(got.point.x - midX, got.point.y - midY) > s * 1e-6) wrong++;
      }
      expect({ wrong, missing }).toEqual({ wrong: 0, missing: 0 });
    },
  );

  /**
   * ⚠⚠ **The foot AT THE ORIGIN of a large drawing, which the sweep above cannot
   * see.** Every square it rotates is centred at `(s,s)`, so the foot's own
   * coordinates are large too and a floor derived from the FOOT is accidentally
   * the right size. Mutating `reachOfPoints(seg.a, seg.b, from)` to
   * `reachOfPoints(foot)` survived all 120 rotations at all five scales.
   *
   * Here the span passes through the origin, so the answer's coordinates are
   * ~5e-10 while the arithmetic ran at `s`: measured, `ulp(foot)` is about 1e-24
   * and the actual error is up to 1.5e-8, tracking `ulp(span)` instead. A
   * foot-derived floor is therefore `EPS` exactly where the error is largest, and
   * 54 of 120 rotations exceed it at 1e8. `regionSelfIntersect` records the
   * identical blind spot — "every fixture that verified the floor had its
   * vertices out at radius `s`; none had one on the origin, so all of them agreed
   * with the wrong version".
   *
   * ⚠⚠ **The span is ASYMMETRIC on purpose.** A span from `(−s,0)` to `(s,0)`
   * puts `t` at exactly 0.5 and the foot at exactly `(0,0)` — every step
   * representable, error identically zero, and the first version of this test
   * was that and could not tell the two floors apart at any scale.
   */
  it("⚠⚠ finds the foot when the FOOT is at the origin and the span is not", () => {
    const SKEW = 0.3;
    for (const s of [1e7, 1e8, 1e9]) {
      let missing = 0;
      for (let i = 0; i < SWEEP; i++) {
        const th = (i * Math.PI) / (2 * SWEEP);
        const ux = Math.cos(th);
        const uy = Math.sin(th);
        const d = polyDrawing(
          [
            { x: -ux * s * SKEW, y: -uy * s * SKEW, bulge: 0 },
            { x: ux * s, y: uy * s, bulge: 0 },
          ],
          false,
        );
        // Off the span's side, so the foot lands within a whisker of the origin.
        const from = pt(-uy * s * 0.1, ux * s * 0.1);
        const got = findSnap(d, {
          cursor: from,
          aperture: s,
          enabled: only("perpendicular"),
          basePoint: from,
        });
        if (!got) missing++;
      }
      expect(missing, `reach ${s}`).toBe(0);
    }
  });

  /**
   * ⚠⚠ The floor WIDENS a containment test, so the thing it could break is the
   * refusal. A foot far off the end of the span must still be refused at every
   * scale — otherwise the fix bought its zeros by answering everything.
   */
  it("⚠⚠ still REFUSES a foot genuinely off the end of the span", () => {
    for (const s of [1, 1e7, 1e9]) {
      const d = polyDrawing([
        { x: 0, y: 0, bulge: 0 },
        { x: s, y: 0, bulge: 0 },
      ]);
      // The foot lands at x = 5s, four side-lengths past the end.
      const got = findSnap(d, {
        cursor: pt(5 * s, s / 10),
        aperture: 10 * s,
        enabled: only("perpendicular"),
        basePoint: pt(5 * s, s / 10),
      });
      expect(got).toBeNull();
    }
  });
});

describe("§5.14 the register says REGION PLOTS", () => {
  const drawing = new Drawing("d1", "D");
  const context = () => testPlotContext(drawing);

  it("⚠ emits strokes for BOTH loops, so a hole reaches the paper", () => {
    const hole: PolyVertex[] = [
      { x: 4, y: 4, bulge: 0 },
      { x: 6, y: 4, bulge: 0 },
      { x: 6, y: 6, bulge: 0 },
      { x: 4, y: 6, bulge: 0 },
    ];
    const one = plotPrimitives(region(SQUARE), context());
    const two = plotPrimitives(region(SQUARE, hole), context());
    expect(one.length).toBeGreaterThan(0);
    // The hole is not free: it has to ADD ink, not merely not crash.
    expect(two.length).toBeGreaterThan(one.length);
  });

  it("⚠ every loop is CLOSED on the paper — an open outline would fill wrongly", () => {
    const strokes = plotPrimitives(region(SQUARE), context()).filter(
      (p): p is Extract<typeof p, { points: unknown }> => "points" in p,
    );
    const pts = strokes.flatMap((s) => s.points as { x: number; y: number }[]);
    // Four corners, and the run returns to where it started.
    expect(pts.length).toBeGreaterThanOrEqual(5);
    expect(pts[0]).toEqual(pts[pts.length - 1]);
  });
});

describe("§5.14 the register says REGION GRIPS, and a hole is reshapeable", () => {
  const hole: PolyVertex[] = [
    { x: 4, y: 4, bulge: 0 },
    { x: 6, y: 4, bulge: 0 },
    { x: 6, y: 6, bulge: 0 },
    { x: 4, y: 6, bulge: 0 },
  ];

  it("⚠ every vertex of every loop has a grip", () => {
    expect(gripRoles(region(SQUARE, hole))).toHaveLength(8);
  });

  /**
   * ⚠⚠ Grip enumeration was already gated; DRAGGING one was not. The index runs
   * across every loop in order, so grip 4 is the HOLE's first vertex — and a
   * stretch that moved the outer loop's instead would still return eight grips
   * and still look right to a test that only counted them.
   */
  it("⚠⚠ dragging the HOLE's grip moves the hole and leaves the boundary alone", () => {
    const moved = applyGripStretch(region(SQUARE, hole), 4, pt(4.5, 4.5)) as RegionEntity;
    expect(moved.loops[0]).toEqual(SQUARE);
    expect(moved.loops[1]![0]).toEqual({ x: 4.5, y: 4.5, bulge: 0 });
    // and nothing else in the hole moved
    expect(moved.loops[1]!.slice(1)).toEqual(hole.slice(1));
  });
});

/**
 * The rest of the register's list, and the parts of it a drafter would notice
 * missing before they noticed a snap: does a region come BACK.
 *
 * ⚠ These paths are all generic over `Entity` rather than switching on its type,
 * so the risk here is not a missing `case` — it is a region's LOOPS, which are
 * the one field no other entity has. A test that only checked a region survived
 * would pass on an implementation that brought back an empty one, so every
 * assertion below is about the holes and the bulges.
 */
describe("§5.14 a region survives undo, the clipboard, and a block", () => {
  const HOLE: PolyVertex[] = [
    { x: 4, y: 4, bulge: 1 },
    { x: 6, y: 4, bulge: 1 },
  ];

  /**
   * ⚠⚠ **THIS WAS A PINNED DEFECT AND IS NOW THE ASSERTION OF CORRECT
   * BEHAVIOUR. It was authored to FAIL the moment the fix landed, and it did.**
   *
   * REGION calls `ctx.erase(consumed)` then `ctx.commit(made)`, which pushed two
   * history entries. Measured then, from one closed polyline:
   *
   *     after REGION    1 entity  [region]     source polyline present? no
   *     after undo x1   0 entities []          source polyline present? NO   ← never existed
   *     after undo x2   1 entity  [polyline]   source polyline present? yes
   *
   * One Ctrl-Z left the drawing EMPTY — outline gone and region gone — the state
   * a drafter is most likely to read as "undo destroyed my work", on the
   * operation where trusting undo matters most. `drawing.ts` argues exactly this
   * about the tab strip: such an undo "is the kind that makes a drafter distrust
   * undo on the operation where trusting it matters most".
   *
   * ⚠ **The fix is NOT in REGION.** `CommandSession.run` now groups everything a
   * command executed into one `History` entry, so the same defect is gone from
   * all six commands that pair erase with commit, and from the seventh nobody
   * has written yet. Keeping this test here anyway is deliberate: §5.14 is where
   * a drafter meets it, and a guard that lives beside the general mechanism
   * would not fail if REGION alone stopped going through that door.
   */
  it("⚠⚠ ONE undo takes the region back to the outline it was made from", async () => {
    const { drawing, session, history } = commandHarness();
    const p = makePolyline(
      drawing.nextId(),
      SQUARE.map((v) => ({ ...v })),
      true,
      drawing.activeLayer,
    );
    drawing.add(p);
    drawing.setSelection([p.id]);
    await drive(session, regionCommand);

    const made = regionsIn(drawing);
    expect(made, "REGION did not run").toHaveLength(1);
    expect(drawing.get(p.id), "the source should have been consumed").toBeUndefined();
    // ⚠ ONE entry, not two. This is the assertion the old defect inverted.
    expect(history.entries().map((e) => e.label)).toEqual(["Region"]);

    history.undo();
    expect(regionsIn(drawing), "the region should be gone").toHaveLength(0);
    // ⚠⚠ THE FIX: the outline is BACK, in the same gesture that removed the
    // region. The drawing is never in a state it was not in before.
    expect(drawing.get(p.id), "one undo must restore the source").toBeDefined();
    expect([...drawing.all()], "and nothing else").toHaveLength(1);

    // ⚠ And ONE redo returns the region with its loops intact — a group that
    // undid as a unit but redid in pieces would be the same defect mirrored.
    history.redo();
    const again = regionsIn(drawing);
    expect(again, "one redo did not bring the region back").toHaveLength(1);
    expect(again[0]!.loops).toEqual(made[0]!.loops);
    expect(drawing.get(p.id), "redo left the consumed source behind").toBeUndefined();
  });

  /**
   * ⚠⚠ **A SECOND DEFECT THE GROUPING FIXED, found while building it and not
   * part of the original report.**
   *
   * `History.lastErased` walks down the undo stack for the first entry that
   * erased and nothing else — §4.5's `OOPS`. With REGION's two entries, the top
   * one created and the one below it erased, so `OOPS` after REGION returned the
   * consumed polyline: it would have put the outline back **while the region
   * still stood**, leaving the drawing holding both, one drawn on top of the
   * other. Measured before the fix: `lastErased()` → `["polyline"]`.
   *
   * ⚠ The group leaves `erased` undefined because not every part erased — which
   * is the rule already written at `Command.erased` ("a step that also created
   * or modified something leaves it undefined, so OOPS cannot resurrect the
   * 'before' half of a TRIM"). The fix is that rule finally applying to REGION,
   * not a new mechanism.
   */
  it("⚠⚠ OOPS does not resurrect the outline REGION consumed", async () => {
    const { drawing, session, history } = commandHarness();
    const p = makePolyline(
      drawing.nextId(),
      SQUARE.map((v) => ({ ...v })),
      true,
      drawing.activeLayer,
    );
    drawing.add(p);
    drawing.setSelection([p.id]);
    await drive(session, regionCommand);

    expect(regionsIn(drawing), "REGION did not run").toHaveLength(1);
    expect(
      history.lastErased(),
      "OOPS would restore the consumed outline on top of the region",
    ).toBeNull();
  });

  it("⚠⚠ the clipboard carries every loop, its holes and their bulges", () => {
    const r = region(SQUARE, HOLE);
    const text = encodeClipboard({
      entities: [r],
      blocks: [],
      layers: [],
      textStyles: [],
      dimStyles: [],
      plotStyleTables: [],
    });
    const back = decodeClipboard(text);
    expect(back, "the clipboard payload did not decode").not.toBeNull();
    const got = back!.content.entities.filter((e): e is RegionEntity => e.type === "region");
    expect(got, "the region did not survive the clipboard").toHaveLength(1);
    // ⚠ Against the ORIGINAL, never against a second encode: two encodings agree
    // about a field the WRITER dropped.
    expect(got[0]!.loops).toEqual(r.loops);
    expect(got[0]!.loops[1]![0]!.bulge, "the hole's curve was flattened").toBe(1);
  });

  it("⚠⚠ inside a BLOCK it is placed with its holes, not just its boundary", () => {
    const d = new Drawing("d1", "D");
    const def = {
      id: "b1",
      name: "AREA",
      basePoint: pt(0, 0),
      entities: [{ ...region(SQUARE, HOLE), id: "inner", layerId: "0" }],
    };
    /**
     * ⚠ Built through `makeBlockRefFields`, NOT as a literal. Written by hand
     * this carried `scale: pt(2, 2)` — a Point where the field is a uniform
     * NUMBER (§7.4 narrows the conventional X/Y/Z deliberately) — and every coordinate
     * came out NaN. Third hand-built fixture in this session to be short or wrong
     * by a field; the builder is the only version that cannot be.
     */
    const ref = {
      id: "ref1",
      ...makeBlockRefFields("b1", pt(100, 200), { scale: 2 }),
      layerId: d.activeLayer,
      color: "ByLayer" as const,
      lineweight: "ByLayer" as const,
      linetype: "ByLayer" as const,
    };
    const placed = flattenBlockRef(ref as never, () => def as never);
    const got = placed.filter((e): e is RegionEntity => e.type === "region");
    expect(got, "the region did not survive placement").toHaveLength(1);
    expect(got[0]!.loops, "the HOLE was dropped on placement").toHaveLength(2);
    // Scaled by two and moved to the insertion point.
    expect(got[0]!.loops[0]![1]!.x).toBeCloseTo(100 + 20, 9);
    expect(got[0]!.loops[1]![0]!.x).toBeCloseTo(100 + 8, 9);
    // ⚠ The bulge is a RATIO and must not be scaled — a hole that scaled its
    // bulge would come back as a different curve at every insertion.
    expect(got[0]!.loops[1]![0]!.bulge).toBe(1);
  });
});

describe("§7.3 a region inherits its layer's ink like anything else", () => {
  const layer = {
    id: "0",
    name: "0",
    color: "#ff0000",
    lineweight: 0.5,
    linetype: "Continuous",
    visible: true,
    locked: false,
    plottable: true,
  };
  const defaults = { color: "#000000", lineweight: 0.25 };

  it("⚠ ByLayer takes the LAYER's colour and weight", () => {
    const look = resolveAppearance(region(SQUARE), layer as never, defaults);
    expect(look.color).toBe("#ff0000");
    expect(look.lineweight).toBe(0.5);
    // and the identical polyline resolves identically — the control again
    expect(resolveAppearance(makePolyline("p" as never, SQUARE, true, "0"), layer as never, defaults)).toEqual(look);
  });

  it("⚠ an OVERRIDE on the region beats the layer", () => {
    const r = { ...region(SQUARE), color: "#00ff00", lineweight: 1.4 };
    const look = resolveAppearance(r as never, layer as never, defaults);
    expect(look.color).toBe("#00ff00");
    expect(look.lineweight).toBe(1.4);
  });
});

/**
 * §5.14 in the PROPERTIES palette: an empty field list, and the question is
 * whether that emptiness was decided about a REGION or inherited.
 *
 * ⚠⚠ That question is not rhetorical here — it is the one that caught `gcenter`,
 * where "§16.11's REGION needs a tessellation" was written three days before a
 * region existed and was true about something else. Checked the same way: this
 * comment was written IN `58deaf4`, the commit that created `RegionEntity`, and
 * it argues specifically about a region's own boundary rather than about closed
 * outlines in general. It is a decision about this entity, and it stands.
 *
 * ⚠ What is gated is that the emptiness is DELIBERATE — the case exists and
 * returns `[]` — rather than a region falling off the end of the switch. Those
 * are indistinguishable from the return value alone, which is exactly how the
 * snapping gap survived, so the sibling that DOES have fields is the control.
 */
describe("§5.14 a region's PROPERTIES are deliberately empty, not accidentally", () => {
  it("⚠ offers no editable geometry field, as a polyline does not", () => {
    expect(editableFields(region(SQUARE))).toEqual([]);
    expect(editableFields(makePolyline("p" as never, SQUARE, true, "0"))).toEqual([]);
  });

  it("⚠⚠ and the function is not simply empty for everything — a CIRCLE has fields", () => {
    const circle = {
      id: "c1",
      type: "circle" as const,
      center: pt(0, 0),
      radius: 5,
      layerId: "0",
      color: "ByLayer" as const,
      lineweight: "ByLayer" as const,
      linetype: "ByLayer" as const,
    };
    expect(editableFields(circle as never).length).toBeGreaterThan(0);
  });
});
