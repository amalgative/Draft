import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, type LineEntity } from "../../engine/scene/entity";
import { rotatedAboutX, WORLD_UCS, type Ucs } from "../../engine/scene/ucs";
import { scaleEntityInWorld, translateEntityInWorld } from "../../engine/geometry/transform";
import { copyCommand, moveCommand, scaleCommand } from "./transformCommands";
import { mirrorCommand, rotateCommand } from "./transformCommands";
import { fromUcs } from "../../engine/scene/ucs";
import { WORLD_NORMAL } from "../../engine/geometry/plane";
import { worldPathsOf } from "../../engine/render3d/wireframe";
import { lineCommand } from "../draw/line";
import { pt } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";

/**
 * §16.1's MOVE and COPY across planes (`plan.md` 4.10(b), first slice).
 *
 * ⚠⚠ **The fixture is a WALL**, borrowed from `point3d.test.ts` for the reason
 * it was chosen there: a construction plane with normal (0, −1, 0) is EDGE-ON to
 * the 2D pane, so nothing about these tests can be passing by accident of the
 * plan and the plane agreeing.
 *
 * ⚠ **The control is ROTATE**, which is still refused across planes and must
 * stay refused: it TURNS the plane, so the entity's normal changes and its axes
 * have to be re-derived. A test that only proved MOVE works would not notice the
 * exemption being applied to all five transforms at once.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));
const wall = (): Ucs => rotatedAboutX(WORLD_UCS, Math.PI / 2);

function harness(ucs: Ucs = WORLD_UCS) {
  const drawing = new Drawing("d", "D");
  drawing.setUcs(ucs);
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (msg) => echoes.push(msg),
  });
  return { drawing, session, echoes };
}

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
}

const lineOf = (d: Drawing): LineEntity =>
  [...d.all()].find((e): e is LineEntity => e.type === "line")!;

describe("§16.1 MOVE and COPY across planes", () => {
  it("⚠⚠ MOVES a plan entity while the construction plane is a WALL", async () => {
    const { drawing, session } = harness(wall());
    const line = makeLine("L", pt(0, 0), pt(10, 0), drawing.activeLayer);
    drawing.add(line);
    drawing.setSelection([line.id]);

    // On the wall, +Y of the construction plane points along world −Z... so a
    // delta of (0,10) there is a move OUT of the plan, which is an ELEVATION
    // change for an entity that lives in the plan. That is the whole feature:
    // the delta is decomposed in the ENTITY's frame, not applied to its numbers.
    await run(session, moveCommand, ["0,0", "5,10"]);

    const moved = lineOf(drawing);
    expect(moved.a.x, "the in-plane component did not arrive").toBeCloseTo(5, 6);
    // The wall's +Y is world −Z (or +Z; either way it is NOT world Y), so the
    // entity's own Y must NOT have taken the 10.
    expect(moved.a.y, "the wall's Y was applied as if it were the plan's").toBeCloseTo(0, 6);
    expect(Math.abs(moved.elevation ?? 0), "the out-of-plane component vanished").toBeCloseTo(10, 6);
  });

  it("⚠ the PLAN case is untouched — same numbers as before", async () => {
    const { drawing, session } = harness();
    const line = makeLine("L", pt(0, 0), pt(10, 0), drawing.activeLayer);
    drawing.add(line);
    drawing.setSelection([line.id]);
    await run(session, moveCommand, ["0,0", "3,4"]);

    const moved = lineOf(drawing);
    expect([moved.a.x, moved.a.y]).toEqual([3, 4]);
    // ⚠ And NO elevation field appears. A drawing that never leaves the plan
    // must serialise exactly as it did — a `0` where there was nothing is a
    // file that differs for a feature it never used.
    expect(moved.elevation).toBeUndefined();
  });

  it("COPY places the clone across planes too", async () => {
    const { drawing, session } = harness(wall());
    const line = makeLine("L", pt(0, 0), pt(10, 0), drawing.activeLayer);
    drawing.add(line);
    drawing.setSelection([line.id]);
    await run(session, copyCommand, ["0,0", "5,10"]);

    const lines = [...drawing.all()].filter((e) => e.type === "line");
    expect(lines, "no copy was placed").toHaveLength(2);
    const clone = lines.find((e) => e.id !== "L")!;
    expect(clone.type === "line" && clone.a.x).toBeCloseTo(5, 6);
    expect(Math.abs(clone.elevation ?? 0)).toBeCloseTo(10, 6);
    // The original did not move.
    expect(lineOf(drawing).id === "L" ? lineOf(drawing).a.x : 0).toBeCloseTo(0, 6);
  });

  it("\u26a0\u26a0 ROTATE turns a PLAN entity onto a new plane, about the wall's normal", async () => {
    // ⚠⚠ **This test asserted a REFUSAL until today.** Its job was to catch the
    // exemption being applied to `getOperands` instead of to the transforms that
    // had earned it. That hazard is gone with the flag: all five cross planes, so
    // `getOperands` has no plane check left to widen. The job now is the
    // opposite and harder one — showing the rotation is REAL, because an
    // implementation that returned the entity untouched would also stop refusing.
    //
    // A plan line along +X, rotated 90° about the WALL's normal (0, −1, 0). That
    // axis lies in the plan, so the entity's own plane is turned on its side: the
    // line must stand straight up, and its normal must leave (0, 0, 1).
    const { drawing, session } = harness(wall());
    const line = makeLine("L", pt(0, 0), pt(10, 0), drawing.activeLayer);
    drawing.add(line);
    drawing.setSelection([line.id]);
    await run(session, rotateCommand, ["0,0", "90"]);

    const out = lineOf(drawing);
    // The plane TURNED — the assertion the refusal could never make.
    expect(out.normal, "the entity kept the plan's normal, so nothing turned").toBeDefined();
    expect(out.normal).toEqual({ x: -1, y: 0, z: 0 });

    // And in the world: a horizontal line in a south-facing wall's plane, spun a
    // quarter turn, is a vertical one.
    const [path] = worldPathsOf(out, 0.01);
    expect(path[1].x).toBeCloseTo(0, 9);
    expect(path[1].y).toBeCloseTo(0, 9);
    expect(path[1].z).toBeCloseTo(10, 9);
  });

  it("\u26a0 ROTATE by ZERO across planes is the identity, not a re-derivation drift", async () => {
    // ⚠ The frame is re-derived whatever the angle, so a no-op rotation is where
    // an off-by-one in the reframing would show up as geometry that crept. It
    // also fails a mutant that returns `planeFrame(normal)`'s axes rather than
    // the mapped ones.
    const { drawing, session } = harness(wall());
    const line = makeLine("L", pt(3, 4), pt(10, 0), drawing.activeLayer);
    drawing.add(line);
    drawing.setSelection([line.id]);
    await run(session, rotateCommand, ["2,7", "0"]);

    const out = lineOf(drawing);
    expect(out.a.x).toBeCloseTo(3, 9);
    expect(out.a.y).toBeCloseTo(4, 9);
    expect(out.b.x).toBeCloseTo(10, 9);
    expect(out.b.y).toBeCloseTo(0, 9);
  });

  it("\u26a0\u26a0 MIRROR across planes reverses ORIENTATION \u2014 twice is the identity", async () => {
    // ⚠⚠ A reflection is the only §6 transform with determinant −1, and that is
    // exactly what a rotation-shaped implementation gets wrong while passing a
    // single-coordinate check. Mirroring twice about the same line must return
    // the original geometry AND the original normal; a rotation composed twice
    // would give a double turn instead.
    const { drawing, session } = harness(wall());
    const line = makeLine("L", pt(2, 3), pt(10, 5), drawing.activeLayer);
    drawing.add(line);
    drawing.setSelection([line.id]);

    await run(session, mirrorCommand, ["0,0", "0,10", "Yes"]);
    const once = lineOf(drawing);
    expect(once.a.x, "the mirror did nothing at all").not.toBeCloseTo(2, 6);

    drawing.setSelection([once.id]);
    await run(session, mirrorCommand, ["0,0", "0,10", "Yes"]);
    const twice = lineOf(drawing);
    expect(twice.a.x).toBeCloseTo(2, 9);
    expect(twice.a.y).toBeCloseTo(3, 9);
    expect(twice.b.x).toBeCloseTo(10, 9);
    expect(twice.b.y).toBeCloseTo(5, 9);
    expect(twice.normal ?? WORLD_NORMAL).toEqual(WORLD_NORMAL);
  });

});

describe("\u00a716.1 a base point the two frames READ DIFFERENTLY", () => {
  /**
   * ⚠⚠ **THREE MUTANTS SURVIVED THE FIRST DRAFT OF THIS FILE, ALL ONE SHAPE.**
   *
   * Dropping the translation, dropping the elevation shift, and never applying
   * the mirrored normal all passed every cross-plane test written above. None of
   * them was a subtle mutant — each deleted a whole line — and the reason is the
   * fixtures: every rotation used a base point whose reading in the OLD frame
   * and the NEW one happen to coincide, so the correction was zero and skipping
   * it was indistinguishable from doing it. That is the same fault the 08-30
   * session recorded about a scale about `(0,0,0)`, made again with a rotation.
   */
  const h = Math.SQRT1_2;
  const wallLine = (d: Drawing) => {
    const line = { ...makeLine("L", pt(0, 0), pt(10, 6), d.activeLayer), normal: { x: 0, y: -1, z: 0 } };
    d.add(line);
    d.setSelection([line.id]);
    return line;
  };

  it("\u26a0\u26a0 rotates about a vertical NOT through the world origin", async () => {
    // The wall's frame reads (5,0,0) as in-plane (5, 0) at elevation 0. The
    // frame derived for the TURNED normal reads the same world point as
    // (5/\u221a2, 0) at elevation 5/\u221a2 — so both the in-plane translation and
    // the elevation shift are non-zero, and a version that skips either lands
    // somewhere else entirely.
    const { drawing, session } = harness();
    wallLine(drawing);
    await run(session, rotateCommand, ["5,0", "45"]);

    const [path] = worldPathsOf(lineOf(drawing), 0.01);
    // Rotating the world endpoints about the vertical through (5,0,0) by 45°.
    expect(path[0].x, "the in-plane correction was skipped").toBeCloseTo(5 - 5 * h, 8);
    expect(path[0].y).toBeCloseTo(-5 * h, 8);
    expect(path[0].z).toBeCloseTo(0, 8);
    expect(path[1].x).toBeCloseTo(5 + 5 * h, 8);
    expect(path[1].y).toBeCloseTo(5 * h, 8);
    expect(path[1].z, "a spin about the vertical changed a height").toBeCloseTo(6, 8);
  });

  it("\u26a0 the entity's PLANE moves with it \u2014 the elevation shift is real", async () => {
    // The turned plane still has to contain the base point. Its normal is
    // (1,\u22121,0)/\u221a2 and it passes through (5,0,0), so the entity's elevation —
    // the distance along that normal — must come out 5/\u221a2 rather than the 0 it
    // started with. Dropping the shift leaves the plane through the origin.
    const { drawing, session } = harness();
    wallLine(drawing);
    await run(session, rotateCommand, ["5,0", "45"]);

    const out = lineOf(drawing);
    expect(out.normal!.x).toBeCloseTo(h, 9);
    expect(out.normal!.y).toBeCloseTo(-h, 9);
    expect(out.elevation ?? 0, "the plane stayed through the world origin").toBeCloseTo(5 * h, 8);
  });

  it("\u26a0\u26a0 mirroring a wall IN ITS OWN PLANE reverses only its NORMAL", async () => {
    // ⚠⚠ The fixture that separates "applied the mirrored normal" from "kept the
    // old one": the mirror plane IS the entity's plane, so the geometry cannot
    // move and the normal is the only thing that can answer. (0,−1,0) reflects
    // to (0,1,0) — the same geometric plane, and deliberately NOT the same frame,
    // per `sameNormal`'s own comment.
    const { drawing, session } = harness();
    wallLine(drawing);
    await run(session, mirrorCommand, ["0,0", "10,0", "Yes"]);

    const out = lineOf(drawing);
    expect(out.normal, "the mirrored normal was never applied").toEqual({ x: 0, y: 1, z: 0 });
    const [path] = worldPathsOf(out, 0.01);
    expect(path[1].x, "geometry moved, and this mirror cannot move it").toBeCloseTo(10, 8);
    expect(path[1].z).toBeCloseTo(6, 8);
  });
});

describe("§16.1 the translation itself", () => {
  it("decomposes a world delta into the ENTITY's frame", () => {
    // A line on a wall (normal −Y): a world +Y delta is along its NORMAL, so it
    // must become elevation and not touch the stored coordinates at all.
    const line: LineEntity = {
      ...makeLine("L", pt(0, 0), pt(10, 0), "0"),
      normal: { x: 0, y: -1, z: 0 },
    };
    const out = translateEntityInWorld(line, { x: 0, y: 7, z: 0 }) as LineEntity;
    expect(out.a).toEqual({ x: 0, y: 0 });
    expect(out.b).toEqual({ x: 10, y: 0 });
    expect(Math.abs(out.elevation ?? 0)).toBeCloseTo(7, 9);
  });

  it("⚠ a world-plane entity takes the fast path and keeps its shape", () => {
    const line = makeLine("L", pt(0, 0), pt(10, 0), "0");
    const out = translateEntityInWorld(line, { x: 2, y: 3, z: 0 }) as LineEntity;
    expect(out.a).toEqual({ x: 2, y: 3 });
    expect(out.elevation).toBeUndefined();
  });
});

describe("§16.1 SCALE joins them, for the same reason", () => {
  it("scales a plan entity from a WALL, moving its plane rather than shearing it", async () => {
    const { drawing, session } = harness(wall());
    const line = makeLine("L", pt(10, 0), pt(20, 0), drawing.activeLayer);
    drawing.add(line);
    drawing.setSelection([line.id]);

    // Base point at the construction-plane origin, factor 2.
    await run(session, scaleCommand, ["0,0", "2"]);

    const out = lineOf(drawing);
    expect(out.a.x, "the in-plane ordinates did not scale").toBeCloseTo(20, 6);
    expect(out.b.x).toBeCloseTo(40, 6);
  });

  it("⚠ a uniform scale leaves the NORMAL alone — that is why it is here", () => {
    // The property the whole family rests on: scaling preserves directions, so
    // the entity is still planar with the plane it had. If this ever fails, the
    // transform has started shearing and does not belong beside translation.
    const line = {
      ...makeLine("L", pt(0, 0), pt(10, 0), "0"),
      normal: { x: 0, y: -1, z: 0 },
    };
    const out = scaleEntityInWorld(line, { x: 0, y: 0, z: 0 }, 3);
    expect(out.normal).toEqual({ x: 0, y: -1, z: 0 });
    expect(out.type === "line" && out.b.x).toBeCloseTo(30, 9);
  });

  it("⚠⚠ decomposes the ORIGIN into the entity's frame, not just the geometry", () => {
    // ⚠⚠ **Every other test here scales about (0,0,0), where the decomposition
    // is the identity — so a mutant that skipped it entirely passed them all.**
    // The fixture was hiding the bug. This one uses an origin whose components
    // land differently in the wall's frame than in the world's.
    //
    // Wall normal (0,−1,0) derives the frame x=(1,0,0), y=(0,0,1), z=(0,−1,0).
    // World origin (4,0,6) reads as (4, 6) in-plane with 0 along the normal;
    // taken raw it would read as (4, 0) with 6 along the normal instead.
    const line = {
      ...makeLine("L", pt(10, 0), pt(20, 0), "0"),
      normal: { x: 0, y: -1, z: 0 },
    };
    const out = scaleEntityInWorld(line, { x: 4, y: 0, z: 6 }, 2);
    expect(out.type === "line" && out.a.x).toBeCloseTo(16, 6);
    // The ordinate that separates the two: 6 + (0 − 6) × 2.
    expect(out.type === "line" && out.a.y, "the origin was not read in the entity's frame").toBeCloseTo(-6, 6);
    expect(out.elevation ?? 0).toBeCloseTo(0, 6);
  });

  it("⚠ scaling about a point OFF the entity's plane moves the plane", () => {
    // A line on a wall at elevation 5, scaled x2 about the world origin: the
    // plane itself is twice as far away afterwards. An implementation that
    // scaled only the in-plane numbers would leave it where it was, which is a
    // scale that quietly is not one.
    const line = {
      ...makeLine("L", pt(0, 0), pt(10, 0), "0"),
      normal: { x: 0, y: -1, z: 0 },
      elevation: 5,
    };
    const out = scaleEntityInWorld(line, { x: 0, y: 0, z: 0 }, 2);
    expect(out.elevation).toBeCloseTo(10, 9);
  });
});

/**
 * ⚠⚠ A UCS ROTATED WITHIN ITS PLANE — the case every fixture above is blind to.
 *
 * `rotatedAboutX` and `WORLD_UCS` both leave `angle: 0`, and at `angle: 0`
 * `ucsFrame` and `ucsPlane` ARE the same frame. So every test above passes
 * whichever of the two `worldDelta` decomposes through, which is the definition
 * of a fixture that cannot tell the right answer from the wrong one. It shipped
 * one: 4.10(b)'s first slice replaced `translateEntity(e, d.x, d.y)` with a
 * decomposition through `ucsFrame`, and a delta was rotated by TWICE the angle.
 *
 * ⚠ Note the plane here is the PLAN. This was never a 3D defect — it reached
 * any drawing whose drafter had spun the UCS, which is most of §16.3's reason
 * for existing.
 */
describe("\u00a716.1 a UCS spun WITHIN the plan", () => {
  const spun = (angle: number): Ucs => ({ ...WORLD_UCS, name: "Spun", angle });

  it("\u26a0\u26a0 MOVE by the drafter's 10,0 goes where LINE's 10,0 goes", async () => {
    // ⚠⚠ **The oracle is another COMMAND, not a number I computed.** The whole
    // defect was two commands reading one typed coordinate two different ways,
    // so the assertion that catches it has to compare them rather than compare
    // one of them against my own arithmetic — which is how the wrong answer got
    // written down as the right one in the first place.
    const u = spun(Math.PI / 2);

    const drawn = harness(u);
    await run(drawn.session, lineCommand, ["0,0", "10,0"]);
    const target = lineOf(drawn.drawing).b;

    const moved = harness(u);
    const line = makeLine("L", pt(0, 0), pt(0, 0), moved.drawing.activeLayer);
    moved.drawing.add(line);
    moved.drawing.setSelection([line.id]);
    await run(moved.session, moveCommand, ["0,0", "10,0"]);
    const got = lineOf(moved.drawing).a;

    expect(got.x, "MOVE and LINE disagree about the drafter's X").toBeCloseTo(target.x, 9);
    expect(got.y, "MOVE and LINE disagree about the drafter's X").toBeCloseTo(target.y, 9);
    // And named outright, so a reader does not have to run LINE in their head:
    // the drafter's +X is world +Y at 90 degrees.
    expect(got.x).toBeCloseTo(0, 9);
    expect(got.y).toBeCloseTo(10, 9);
  });

  it("\u26a0 an angle where a sign error and a transpose differ", async () => {
    // 90 degrees is a poor sole witness: sin is 1 and cos is 0, so a transposed
    // frame and a negated one land in some of the same places. 30 degrees has
    // both ordinates non-zero and unequal.
    const angle = Math.PI / 6;
    const u = spun(angle);
    const { drawing, session } = harness(u);
    const line = makeLine("L", pt(0, 0), pt(0, 0), drawing.activeLayer);
    drawing.add(line);
    drawing.setSelection([line.id]);
    await run(session, moveCommand, ["0,0", "10,4"]);

    // `fromUcs` IS the conversion the picked point already went through, so the
    // delta between two picked points is this and nothing further.
    const want = fromUcs(u, { x: 10, y: 4 });
    const got = lineOf(drawing).a;
    expect(got.x).toBeCloseTo(want.x, 9);
    expect(got.y).toBeCloseTo(want.y, 9);
    // ⚠ And it must NOT be the twice-rotated answer, named explicitly: at
    // `angle: 0` these two coincide, and that is what let it ship.
    const twice = fromUcs(u, fromUcs(u, { x: 10, y: 4 }));
    expect(Math.hypot(got.x - twice.x, got.y - twice.y)).toBeGreaterThan(1);
  });

  it("\u26a0 the delta is unchanged at angle 0 \u2014 the control", async () => {
    const { drawing, session } = harness(spun(0));
    const line = makeLine("L", pt(0, 0), pt(0, 0), drawing.activeLayer);
    drawing.add(line);
    drawing.setSelection([line.id]);
    await run(session, moveCommand, ["0,0", "10,4"]);
    expect([lineOf(drawing).a.x, lineOf(drawing).a.y]).toEqual([10, 4]);
  });
});
