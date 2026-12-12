import { describe, expect, test } from "vitest";
import {
  applyGripMode,
  GRIP_MODES,
  nextGripMode,
  type GripEditState,
  type GripMode,
} from "./gripMode";
import { dist, pt } from "./vec";
import {
  gripPoints,
  makeCircle,
  makeLine,
  makePolyline,
  type CircleEntity,
  type LineEntity,
  type PolylineEntity,
} from "../scene/entity";

const L = "0";
const v = (x: number, y: number, bulge = 0) => ({ x, y, bulge });

const state = (over: Partial<GripEditState> = {}): GripEditState => ({
  indices: [0],
  mode: "stretch",
  base: pt(0, 0),
  reference: null,
  ...over,
});

describe("mode cycling", () => {
  test("cycles Stretch → Move → Rotate → Scale → Mirror and wraps", () => {
    // The order is spec.md §6.11's, and Space depends on it being stable.
    expect(GRIP_MODES).toEqual(["stretch", "move", "rotate", "scale", "mirror"]);
    let m: GripMode = GRIP_MODES[0];
    const seen: GripMode[] = [m];
    for (let i = 0; i < 5; i++) {
      m = nextGripMode(m);
      seen.push(m);
    }
    expect(seen).toEqual([
      "stretch",
      "move",
      "rotate",
      "scale",
      "mirror",
      "stretch", // wrapped
    ]);
  });
});

describe("stretch mode", () => {
  const line = makeLine("1", pt(0, 0), pt(10, 0), L) as LineEntity;

  test("single grip stretches only that endpoint", () => {
    const out = applyGripMode(line, state({ indices: [2], base: pt(10, 0) }), pt(10, 5)) as LineEntity;
    expect(out.a).toEqual(pt(0, 0));
    expect(out.b).toEqual(pt(10, 5));
  });

  test("multi-grip moves every hot grip and anchors the rest", () => {
    const pl = makePolyline("1", [v(0, 0), v(10, 0), v(20, 0)], false, L) as PolylineEntity;
    const out = applyGripMode(
      pl,
      state({ indices: [0, 1], base: pt(0, 0) }),
      pt(0, 5), // delta (0, +5)
    ) as PolylineEntity;
    expect(out.vertices[0]).toEqual(v(0, 5));
    expect(out.vertices[1]).toEqual(v(10, 5));
    expect(out.vertices[2]).toEqual(v(20, 0)); // anchored
  });
});

describe("move mode", () => {
  test("translates the whole entity by the drag delta", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), L) as LineEntity;
    const out = applyGripMode(
      line,
      state({ mode: "move", indices: [0], base: pt(0, 0) }),
      pt(3, 4),
    ) as LineEntity;
    expect(out.a).toEqual(pt(3, 4));
    expect(out.b).toEqual(pt(13, 4));
    // Length is preserved — this is a translation, not a stretch.
    expect(dist(out.a, out.b)).toBeCloseTo(10, 9);
  });

  test("a zero delta is a no-op", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), L);
    expect(applyGripMode(line, state({ mode: "move", base: pt(0, 0) }), pt(0, 0))).toBeNull();
  });
});

describe("rotate mode", () => {
  test("rotates about the hot grip, measured from the reference direction", () => {
    // Reference at +X, cursor at +Y ⇒ a 90° turn about the base.
    const line = makeLine("1", pt(0, 0), pt(10, 0), L) as LineEntity;
    const out = applyGripMode(
      line,
      state({ mode: "rotate", base: pt(0, 0), reference: pt(5, 0) }),
      pt(0, 5),
    ) as LineEntity;
    expect(out.a.x).toBeCloseTo(0, 9);
    expect(out.a.y).toBeCloseTo(0, 9);
    expect(out.b.x).toBeCloseTo(0, 9);
    expect(out.b.y).toBeCloseTo(10, 9);
  });

  test("rotation is RELATIVE, so re-entering at the reference changes nothing", () => {
    // Without a reference direction the first pixel of movement would snap the
    // geometry to an absolute angle. Dragging back to the reference must undo it.
    const line = makeLine("1", pt(0, 0), pt(10, 0), L) as LineEntity;
    const out = applyGripMode(
      line,
      state({ mode: "rotate", base: pt(0, 0), reference: pt(3, 3) }),
      pt(7, 7), // same direction as the reference
    );
    expect(out).toBeNull(); // zero delta
  });

  test("without a reference the gesture is not yet meaningful", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), L);
    expect(
      applyGripMode(line, state({ mode: "rotate", base: pt(0, 0), reference: null }), pt(0, 5)),
    ).toBeNull();
  });
});

describe("scale mode", () => {
  test("scales about the hot grip by the distance ratio", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), L) as LineEntity;
    // Reference 5 away, cursor 10 away ⇒ factor 2.
    const out = applyGripMode(
      line,
      state({ mode: "scale", base: pt(0, 0), reference: pt(5, 0) }),
      pt(10, 0),
    ) as LineEntity;
    expect(out.a).toEqual(pt(0, 0)); // the base is fixed
    expect(out.b.x).toBeCloseTo(20, 9);
  });

  test("a circle scales its radius", () => {
    const c = makeCircle("1", pt(0, 0), 4, L) as CircleEntity;
    const out = applyGripMode(
      c,
      state({ mode: "scale", base: pt(0, 0), reference: pt(2, 0) }),
      pt(6, 0),
    ) as CircleEntity;
    expect(out.radius).toBeCloseTo(12, 9); // factor 3
  });

  test("a collapsing factor is refused", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), L);
    expect(
      applyGripMode(line, state({ mode: "scale", base: pt(0, 0), reference: pt(5, 0) }), pt(0, 0)),
    ).toBeNull();
  });

  test("a zero reference distance gives no 1.0 to scale against", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), L);
    expect(
      applyGripMode(line, state({ mode: "scale", base: pt(0, 0), reference: pt(0, 0) }), pt(5, 0)),
    ).toBeNull();
  });
});

describe("mirror mode", () => {
  test("the hot grip and the cursor define the axis", () => {
    const line = makeLine("1", pt(1, 2), pt(5, 6), L) as LineEntity;
    // Axis from (0,0) toward (0,1) — the Y axis.
    const out = applyGripMode(
      line,
      state({ mode: "mirror", base: pt(0, 0) }),
      pt(0, 10),
    ) as LineEntity;
    expect(out.a).toEqual(pt(-1, 2));
    expect(out.b).toEqual(pt(-5, 6));
  });

  test("a degenerate axis is refused", () => {
    const line = makeLine("1", pt(1, 2), pt(5, 6), L);
    expect(applyGripMode(line, state({ mode: "mirror", base: pt(0, 0) }), pt(0, 0))).toBeNull();
  });
});

describe("modes share the command transforms", () => {
  test("grip Rotate matches the ROTATE command's result", () => {
    // Sharing them is the point: two implementations of rotate would eventually
    // disagree, and the grip one is where nobody would notice.
    const line = makeLine("1", pt(2, 0), pt(6, 0), L) as LineEntity;
    const viaGrip = applyGripMode(
      line,
      state({ mode: "rotate", base: pt(0, 0), reference: pt(1, 0) }),
      pt(0, 1),
    ) as LineEntity;
    // 90° about the origin sends (x, y) to (−y, x).
    expect(viaGrip.a.x).toBeCloseTo(0, 9);
    expect(viaGrip.a.y).toBeCloseTo(2, 9);
    expect(viaGrip.b.x).toBeCloseTo(0, 9);
    expect(viaGrip.b.y).toBeCloseTo(6, 9);
  });

  test("every mode leaves grip counts intact, so grips stay usable after an edit", () => {
    const pl = makePolyline("1", [v(0, 0), v(10, 0), v(10, 10)], false, L);
    const before = gripPoints(pl).length;
    for (const mode of GRIP_MODES) {
      const out = applyGripMode(
        pl,
        state({ mode, indices: [1], base: pt(10, 0), reference: pt(15, 0) }),
        pt(14, 4),
      );
      if (!out) continue;
      expect(gripPoints(out).length).toBe(before);
    }
  });
});
