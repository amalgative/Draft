import { describe, expect, it } from "vitest";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { makeLine, type LineEntity } from "../engine/scene/entity";
import { pt, TAU } from "../engine/geometry/vec";
import { constrain, type ConstraintSettings } from "../engine/snap/constrain";
import { DEFAULT_SNAPS } from "../engine/snap/snap";
import { rotatedAboutZ, withOrigin, WORLD_UCS, type Ucs } from "../engine/scene/ucs";
import type { CommandDef } from "./types";

/**
 * What the UCS actually CHANGES (spec.md §16.3).
 *
 * The frame's own arithmetic is `scene/ucs.test.ts`. This is the part a drafter
 * would notice: a typed coordinate lands somewhere else, Ortho locks to
 * different axes, and grid snap rounds to a different lattice. Each of these was
 * world-only before, and §2.4 said so in a comment.
 */

/** Moved to (10,5) and turned 90°, so nothing can pass by ignoring either. */
const frame = (): Ucs => rotatedAboutZ(withOrigin(WORLD_UCS, { x: 10, y: 5, z: 0 }), Math.PI / 2);

function harness(ucs: Ucs = WORLD_UCS) {
  const drawing = new Drawing("d1", "Drawing1");
  drawing.setUcs(ucs);
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

/** Run a one-point command and report where the point landed, in WORLD space. */
async function pointFrom(ucs: Ucs, typed: string[], basePoint?: { x: number; y: number }) {
  const { session } = harness(ucs);
  let got: { x: number; y: number } | null = null;
  const def: CommandDef = {
    id: "probe",
    title: "probe",
    aliases: ["probe"],
    run: async (ctx) => {
      const r = await ctx.getPoint({ prompt: "p", basePoint });
      if (r.kind === "point") got = r.point;
    },
  };
  const running = session.run(def);
  for (const t of typed) {
    await settle();
    session.submitText(t);
  }
  await running;
  return got as { x: number; y: number } | null;
}

const near = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe("a typed coordinate is read in the UCS", () => {
  it("puts an ABSOLUTE coordinate at the frame's own reading of it", async () => {
    // 3,0 in a frame moved to (10,5) and turned a quarter turn is three units
    // along the frame's X — which points north — so (10, 8) in the world.
    const p = (await pointFrom(frame(), ["3,0"]))!;
    near(p.x, 10);
    near(p.y, 8);
  });

  it("is unchanged under World, which is the guarantee", async () => {
    const p = (await pointFrom(WORLD_UCS, ["3,0"]))!;
    expect(p).toEqual(pt(3, 0));
  });

  it("steps a RELATIVE coordinate along the frame's axes", async () => {
    // `@2,0` from a world base point moves two units along the FRAME's X, not
    // the world's. Converting only the absolute form would leave this pointing
    // the wrong way with nothing on screen to say why.
    const p = (await pointFrom(frame(), ["@2,0"], pt(0, 0)))!;
    near(p.x, 0);
    near(p.y, 2);
  });

  it("measures a POLAR bearing from the frame's X axis", async () => {
    // `@5<0` is five units along the frame's X. Under a quarter turn that is
    // due north.
    const p = (await pointFrom(frame(), ["@5<0"], pt(0, 0)))!;
    near(p.x, 0);
    near(p.y, 5);
  });
});

/**
 * ⚠⚠ What a typed, picked or defaulted ANGLE means — by what the request
 * measures (`AngleRequest.measures`, fix/066-ucs-commands).
 *
 * Until that branch EVERY typed angle had the frame's angle added: "ROTATE 90
 * under a frame turned 90 is a half turn of the world" was this file's first
 * assertion. It was ruled (2026-10-06) that a typed TURN turns exactly what is
 * typed, as the conventional ROTATE does, while a typed DIRECTION — TEXT's rotation,
 * a hatch angle — stays a bearing in the UCS (§16.3).
 *
 * The frame here is the quarter-turned one above, so a frame-free answer and a
 * frame-read one differ by 90° and neither can pass for the other.
 */
describe("an ANGLE is read by what it measures", () => {
  type Ask = Parameters<CommandDef["run"]>[0]["getAngle"] extends (r: infer R) => unknown ? R : never;
  async function answer(ucs: Ucs, req: Ask, input: { typed: string } | { pick: { x: number; y: number } }) {
    const { session } = harness(ucs);
    let got: number | null = null;
    const running = session.run({
      id: "probe",
      title: "probe",
      aliases: ["probe"],
      run: async (ctx) => {
        const r = await ctx.getAngle(req);
        if (r.kind === "angle") got = r.radians;
      },
    });
    await settle();
    if ("typed" in input) session.submitText(input.typed);
    else session.pointerPick(input.pick, null);
    await running;
    return got as number | null;
  }
  const deg = (d: number) => (d * Math.PI) / 180;
  /** Angles compared as directions, so 2π apart is the same answer. */
  const same = (a: number | null, b: number) => {
    expect(a).not.toBeNull();
    near(Math.atan2(Math.sin(a! - b), Math.cos(a! - b)), 0);
  };
  const turn = { prompt: "a", measures: "turn", basePoint: pt(10, 5) } as const;
  const direction = { prompt: "a", measures: "direction", basePoint: pt(10, 5) } as const;

  it("⛔ a typed TURN is exactly what was typed, whatever the frame", async () => {
    same(await answer(frame(), turn, { typed: "90" }), deg(90));
    same(await answer(frame(), turn, { typed: "-37.5" }), deg(-37.5));
    same(await answer(WORLD_UCS, turn, { typed: "90" }), deg(90));
  });

  it("a typed DIRECTION is a bearing in the UCS, which is the frame's angle plus it", async () => {
    // 90 in a frame turned 90 is world West: the frame's +Y is world −X.
    same(await answer(frame(), direction, { typed: "90" }), deg(180));
    same(await answer(WORLD_UCS, direction, { typed: "90" }), deg(90));
  });

  it("⛔ a PICKED turn is measured from the UCS X axis, so it agrees with the typed one", async () => {
    // Base (10, 5) is the frame's origin; a pick due WEST of it lies along the
    // frame's +Y, which is a quarter turn from the frame's X — the
    // conventional reading.
    same(await answer(frame(), turn, { pick: pt(4, 5) }), deg(90));
    // Along the frame's own X (world North): no turn at all, as a typed 0 is none.
    same(await answer(frame(), turn, { pick: pt(10, 12) }), 0);
  });

  it("a PICKED direction is the bearing in the plane, so it agrees with the typed one", async () => {
    same(await answer(frame(), direction, { pick: pt(4, 5) }), deg(180));
  });

  it("⛔ a typed POINT and a typed <a are directions in the UCS, read the way a pick is", async () => {
    // `0,3` in the frame is three along its +Y from its origin — the base point.
    same(await answer(frame(), turn, { typed: "0,3" }), deg(90));
    same(await answer(frame(), direction, { typed: "0,3" }), deg(180));
    same(await answer(frame(), turn, { typed: "<90" }), deg(90));
    same(await answer(frame(), direction, { typed: "<90" }), deg(180));
  });

  it("⛔ a turn off a stated REFERENCE takes a typed number as typed, and a pick or <a from the reference", async () => {
    // ELLIPSE's arc angles, off the major axis at 30°. A typed 0 is the axis end
    // itself — it used to be the reference ADDED, 30° round from it, while a
    // pick had the reference subtracted.
    const offAxis = { ...turn, referenceAngle: deg(30) };
    same(await answer(WORLD_UCS, offAxis, { typed: "0" }), 0);
    same(await answer(frame(), offAxis, { typed: "50" }), deg(50));
    // A pick due North of the base, in the world frame: 90° in the plane, 60° off the axis.
    same(await answer(WORLD_UCS, offAxis, { pick: pt(10, 9) }), deg(60));
    // `<90` in the quarter-turned frame is 180° in the plane, 150° off the axis.
    same(await answer(frame(), offAxis, { typed: "<90" }), deg(150));
  });

  it("an empty Enter returns the default as it stands", async () => {
    same(await answer(frame(), { ...turn, defaultValue: deg(12) }, { typed: "" }), deg(12));
    same(await answer(frame(), { ...direction, defaultValue: deg(12) }, { typed: "" }), deg(12));
  });
});

describe("Ortho locks to the UCS axes (§2.4)", () => {
  const base = (over: Partial<ConstraintSettings> = {}): ConstraintSettings => ({
    gridSnap: false,
    snapSpacing: 1,
    ortho: false,
    polar: false,
    polarIncrement: 15,
    polarThreshold: 5,
    osnap: false,
    snaps: { ...DEFAULT_SNAPS },
    ...over,
  });

  it("locks along the frame's X, not the world's", () => {
    const d = new Drawing("d", "t");
    // A frame turned 45°. From the origin, a cursor at (10, 8) is dominantly
    // along the frame's X (the 45° diagonal), so Ortho should put the point ON
    // that diagonal — not on the world's horizontal.
    const u = rotatedAboutZ(WORLD_UCS, Math.PI / 4);
    const r = constrain(d, pt(10, 8), 1, base({ ortho: true, ucs: u }), pt(0, 0));
    near(r.point.x, r.point.y, 1e-9);
    near(r.trackingAngle!, Math.PI / 4, 1e-9);
  });

  it("locks along world axes when the UCS is World, exactly as before", () => {
    const d = new Drawing("d", "t");
    const r = constrain(d, pt(10, 8), 1, base({ ortho: true }), pt(0, 0));
    expect(r.point).toEqual(pt(10, 0));
    near(r.trackingAngle!, 0);
  });

  it("reports the tracking angle in WORLD bearings, for the canvas", () => {
    // The vector is drawn on the canvas. A UCS-relative angle there would draw
    // the guide pointing somewhere the point is not.
    const d = new Drawing("d", "t");
    const u = rotatedAboutZ(WORLD_UCS, Math.PI / 2);
    const r = constrain(d, pt(0.5, 10), 1, base({ ortho: true, ucs: u }), pt(0, 0));
    near(r.trackingAngle!, Math.PI / 2, 1e-9);
  });
});

describe("grid snap rounds to the UCS lattice (§2.3)", () => {
  const settings = (ucs: Ucs): ConstraintSettings => ({
    gridSnap: true,
    snapSpacing: 1,
    ortho: false,
    polar: false,
    polarIncrement: 15,
    polarThreshold: 5,
    osnap: false,
    snaps: { ...DEFAULT_SNAPS },
    ucs,
  });

  it("rounds in the frame's coordinates, not the world's", () => {
    const d = new Drawing("d", "t");
    // Under a frame at the origin turned 45°, the world point (1.4, 1.4) is
    // about (1.98, 0) in the frame — so it rounds to the frame's (2, 0), which
    // is world (1.414, 1.414). A world-space round would have produced (1, 1).
    const u = rotatedAboutZ(WORLD_UCS, Math.PI / 4);
    const r = constrain(d, pt(1.4, 1.4), 1, settings(u), null);
    near(r.point.x, Math.SQRT2, 1e-9);
    near(r.point.y, Math.SQRT2, 1e-9);
  });

  it("rounds to the frame's ORIGIN too, not the world's", () => {
    const d = new Drawing("d", "t");
    // The lattice hangs off the frame's origin. At (0.3, 0.25) the frame reads
    // (0.05, 0.25), which rounds to (0, 0) — the frame's origin, at world
    // (0.25, 0).
    const u = withOrigin(WORLD_UCS, { x: 0.25, y: 0, z: 0 });
    const r = constrain(d, pt(0.3, 0.25), 1, settings(u), null);
    near(r.point.x, 0.25, 1e-9);
    near(r.point.y, 0, 1e-9);
  });
});

describe("what the UCS does NOT touch", () => {
  it("leaves stored geometry in the world", async () => {
    // A frame is an input convention. If it reached the entities, changing
    // frames would move the drawing — and every file would depend on which
    // frame it was drawn in.
    const { drawing } = harness(frame());
    drawing.add(makeLine("l", pt(0, 0), pt(1, 0), "0"));
    drawing.setUcs(rotatedAboutZ(frame(), TAU / 3));
    const l = drawing.get("l") as LineEntity;
    expect(l.a).toEqual(pt(0, 0));
    expect(l.b).toEqual(pt(1, 0));
  });

  it("leaves OBJECT SNAP in the world", () => {
    // Snapping finds geometry, and geometry does not move because a drafter
    // changed frames. The snapped point comes back in world coordinates.
    const d = new Drawing("d", "t");
    d.add(makeLine("l", pt(0, 0), pt(10, 0), "0"));
    const r = constrain(
      d,
      pt(0.1, 0.1),
      1,
      {
        gridSnap: false,
        snapSpacing: 1,
        ortho: false,
        polar: false,
        polarIncrement: 15,
        polarThreshold: 5,
        osnap: true,
        snaps: { ...DEFAULT_SNAPS },
        ucs: frame(),
      },
      null,
    );
    expect(r.snap?.kind).toBe("endpoint");
    expect(r.point).toEqual(pt(0, 0));
  });
});
