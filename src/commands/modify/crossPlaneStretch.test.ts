import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, makePolyline, normalOf, type Entity, type LineEntity, type PolylineEntity } from "../../engine/scene/entity";
import { rotatedAboutX, WORLD_UCS, type Ucs } from "../../engine/scene/ucs";
import { stretchCommand } from "./stretchArrayCommands";
import { worldPathsOf } from "../../engine/render3d/wireframe";
import { pt } from "../../engine/geometry/vec";
import { isWorldNormal, place, planeFrame, unplace } from "../../engine/geometry/plane";
import type { CommandDef } from "../types";

/**
 * §6.6 across planes — the last of §6's five, and the only one whose answer was
 * a RULING rather than arithmetic (decided 2026-08-31).
 *
 * The other four move a whole entity, so a world delta always decomposes into
 * its frame. STRETCH moves SOME vertices, and a delta with a component along the
 * entity's NORMAL applied to part of it leaves the entity non-planar, which
 * §16.1 cannot store. Three cases:
 *
 *     delta lies IN the entity's plane -> stretch, exactly
 *     the whole entity is captured     -> it is a MOVE, exact too
 *     partial AND out of plane         -> REFUSE, naming the reason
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
    onEcho: (m) => echoes.push(m),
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

/** A line lying in the plan, added directly so its plane is unambiguous. */
function planLine(d: Drawing, a = pt(0, 0), b = pt(10, 0)): Entity {
  const line = makeLine("L", a, b, d.activeLayer);
  d.add(line);
  return line;
}

describe("§6.6 STRETCH across planes", () => {
  /**
   * ⚠⚠ **THIS USED TO ASSERT THE LINE WAS REFUSED, AND THE REASON IT GAVE WAS
   * FALSE.** The comment read "an entity that is no longer planar, which §16.1
   * has nowhere to put" — but a line through two points is planar BY DEFINITION.
   * Stretched out of plane it lands on a DIFFERENT plane, not on none, and §16.1
   * stores that: `rotateEntityInWorld` on a plan line, 45° about world X, yields
   * endpoints at world Z 0 and 7.071 held as 2D coordinates plus a normal, and
   * that ships today. The rule was true of the union's general member — three or
   * more vertices genuinely can leave a plane — and was applied to all of them.
   *
   * So the subject here is now a THREE-VERTEX polyline, which is what the rule
   * was always about, and the line's own behaviour is asserted below.
   */
  it("⚠⚠ REFUSES a 3-vertex polyline, which genuinely would go non-planar", async () => {
    const { drawing, session, echoes } = harness(wall());
    drawing.add(
      makePolyline(
        "P",
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 10, y: 0, bulge: 0 },
          { x: 10, y: 5, bulge: 0 },
        ],
        false,
        drawing.activeLayer,
      ),
    );
    await run(session, stretchCommand, ["C", "5,-5", "20,10", "", "0,0", "0,10"]);
    expect(echoes.join(" "), "it did not refuse").toMatch(/no longer on one plane/);
    const after = [...drawing.all()][0] as PolylineEntity;
    expect(after.vertices[2], "geometry moved despite the refusal").toEqual({ x: 10, y: 5, bulge: 0 });
  });

  /**
   * §6.6's ruling: a two-point entity dragged out of its plane lands on the
   * plane NEAREST the one it had — `n' = normalize(n − (n·d)d)`. The drafter
   * moved a point, so the entity belongs where they put it and the normal is
   * bookkeeping that should change as little as possible; anything else turns a
   * drag into a rotation nobody asked for.
   */
  it("⚠⚠ a LINE stretches OUT of plane and lands on the nearest plane", async () => {
    const { drawing, session, echoes } = harness(wall());
    planLine(drawing);
    // The wall's +Y is world +Z, so this lifts the right-hand end by 10.
    await run(session, stretchCommand, ["C", "5,-5", "20,5", "", "0,0", "0,10"]);
    expect(echoes.join(" "), "still refused").not.toMatch(/no longer on one plane/);

    // ⚠ Asserted in the WORLD, not in the stored 2D coordinates: the whole point
    // is where the geometry ended up, and the frame is bookkeeping underneath it.
    const world = worldPathsOf(lineOf(drawing), 0.01)[0]!;
    expect(world[0]!.x).toBeCloseTo(0, 9);
    expect(world[0]!.z, "the anchored end moved").toBeCloseTo(0, 9);
    expect(world[1]!.x).toBeCloseTo(10, 9);
    expect(world[1]!.z, "the captured end did not rise by the delta").toBeCloseTo(10, 9);
  });

  /**
   * ⚠ The PROPERTY that makes the result storable at all: `n'` is perpendicular
   * to the new direction, so the plane through one endpoint contains the other.
   * Both therefore sit at ONE elevation — if they did not, the entity would be
   * exactly the non-planar thing the refusal was written against.
   */
  it("⚠⚠ and both endpoints end up at the SAME elevation, which is what makes it storable", async () => {
    const { drawing, session } = harness(wall());
    planLine(drawing);
    await run(session, stretchCommand, ["C", "5,-5", "20,5", "", "0,0", "0,10"]);
    const line = lineOf(drawing);
    /**
     * ⚠⚠ A VACUITY GUARD, and a surviving mutant is why it is here. Restoring
     * the old blanket refusal leaves the line untouched in the plan plane, where
     * both endpoints share elevation 0 trivially — so this test PASSED while the
     * behaviour it exists for was gone. It must first establish that the entity
     * actually left the world plane.
     */
    expect(isWorldNormal(normalOf(line)), "nothing was stretched out of plane").toBe(false);
    const f = planeFrame(normalOf(line));
    expect(unplace(place(line.a, f, line.elevation ?? 0), f).elevation).toBeCloseTo(
      unplace(place(line.b, f, line.elevation ?? 0), f).elevation,
      9,
    );
  });

  /**
   * ⚠⚠ **The one refusal that survives, and it is a POINT singularity rather
   * than a band.** When the moving end lands exactly over the fixed one, the new
   * direction is parallel to the old normal and `n − (n·d)d` is zero — there is
   * no nearest plane, because every plane containing the line is equally near.
   *
   * Measured before this was written, as a reachability check: every residual
   * `r > 0` gives a definite answer, and at `r = 1e-9` six bearings around the
   * circle give six DIFFERENT planes, as far apart as at `r = 1`. The limit is
   * decided entirely by the direction of a vanishing vector, so no tolerance is
   * chosen here — `normalize3` returning null IS the condition.
   */
  it("⚠⚠ REFUSES only when the end lands exactly over the other — no plane is nearest", async () => {
    const { drawing, session, echoes } = harness(wall());
    planLine(drawing);
    // World (−10, 0, +10): the right end lands directly above the left one.
    await run(session, stretchCommand, ["C", "5,-5", "20,5", "", "0,0", "-10,10"]);
    expect(echoes.join(" "), "it did not refuse the degenerate case").toMatch(
      /no longer on one plane/,
    );
    expect(lineOf(drawing).b, "geometry moved despite the refusal").toEqual(pt(10, 0));
  });

  it("⚠ STRETCHES when the delta lies IN the entity's plane", async () => {
    // The wall's +X is world +X, which is in the plan line's own plane — so this
    // is exact and must NOT refuse. The control that stops the refusal being
    // applied to every cross-plane stretch rather than the case that earned it.
    const { drawing, session, echoes } = harness(wall());
    planLine(drawing);
    await run(session, stretchCommand, ["C", "5,-5", "20,5", "", "0,0", "4,0"]);

    expect(echoes.join(" "), "an in-plane stretch was refused").not.toMatch(/off (its|their) own/);
    const after = lineOf(drawing);
    expect(after.b.x, "the captured end did not move").toBeCloseTo(14, 6);
    expect(after.a.x, "the anchored end moved").toBeCloseTo(0, 6);
  });

  it("⚠⚠ MOVES, rather than refusing, when the WHOLE entity is captured", async () => {
    // The ruling's second case, and the one that makes the refusal narrow rather
    // than a blanket "no out-of-plane stretching". Everything is inside the
    // window, so this is a translation — which decomposes exactly, elevation and
    // all — and `translateEntityInWorld` does it.
    const { drawing, session, echoes } = harness(wall());
    planLine(drawing);
    await run(session, stretchCommand, ["C", "-50,-50", "50,50", "", "0,0", "0,10"]);

    expect(echoes.join(" "), "a whole-object move was refused").not.toMatch(/off (its|their) own/);
    const after = lineOf(drawing);
    // The wall's +Y is out of the plan, so a 10 there is an ELEVATION change and
    // the entity's own coordinates must not have moved at all.
    expect(after.a).toEqual(pt(0, 0));
    expect(after.b).toEqual(pt(10, 0));
    expect(Math.abs(after.elevation ?? 0), "the out-of-plane move vanished").toBeCloseTo(10, 6);
  });

  it("⚠ the PLAN case is untouched — same numbers as before", async () => {
    const { drawing, session } = harness();
    planLine(drawing);
    await run(session, stretchCommand, ["C", "5,-5", "20,5", "", "0,0", "0,3"]);

    const after = lineOf(drawing);
    expect([after.b.x, after.b.y]).toEqual([10, 3]);
    // ⚠ And NO elevation field appears: a drawing that never leaves the plan
    // must serialise exactly as it did.
    expect(after.elevation).toBeUndefined();
  });

  it("⚠⚠ the plan WINDOW asks about the PROJECTION, not the raw ordinates", async () => {
    // A wall entity seen from the plan: its in-plane Y is world Z, which the 2D
    // pane cannot show — so a vertex at in-plane (10, 40) projects to plan
    // (10, 0). A window drawn around the plan position must catch it, and a
    // capture that compared the raw ordinates would miss it entirely.
    const { drawing, session } = harness();
    const line: Entity = {
      ...makeLine("L", pt(0, 0), pt(10, 40), drawing.activeLayer),
      normal: { x: 0, y: -1, z: 0 },
    };
    drawing.add(line);

    // In PLAN the far end sits at (10, 0). This window is nowhere near y = 40.
    await run(session, stretchCommand, ["C", "5,-5", "20,5", "", "0,0", "3,0"]);

    const after = lineOf(drawing);
    expect(after.b.x, "the plan window did not catch the projected vertex").toBeCloseTo(13, 6);
    expect(after.a.x, "the anchored end moved").toBeCloseTo(0, 6);
  });
});

describe("⚠⚠ a plane whose axes are NOT the world's", () => {
  /**
   * **Added because a mutant SURVIVED.** Replacing the frame-decomposed
   * `dx, dy` with the raw construction-plane `d.x, d.y` killed nothing — every
   * fixture above uses a plane whose in-plane X happens to BE world X, so the
   * two readings coincide and neither can be told from the other.
   *
   * A normal of (0.6, 0, 0.8) derives an in-plane X of world **Y**. A plan
   * delta of (0, 4) then lies IN that plane (dz is exactly 0, so it is the
   * ruling's first case and must not refuse) while reading as (4, 0) in the
   * entity's own frame — where the raw numbers would say (0, 4). The two send
   * the vertex to different places in the world, which is the only way to see
   * which one the code used.
   */
  const TILTED = { x: 0.6, y: 0, z: 0.8 };

  it("reads the delta in the ENTITY's frame, not the construction plane's", async () => {
    const { drawing, session, echoes } = harness();
    // In-plane (10, 0) sits at world (0, 10, 0), so it PROJECTS to plan (0, 10).
    const line: Entity = {
      ...makeLine("L", pt(0, 0), pt(10, 0), drawing.activeLayer),
      normal: TILTED,
    };
    drawing.add(line);

    // A crossing window around plan (0, 10) — the far end only — then 0,4.
    await run(session, stretchCommand, ["C", "-5,5", "5,15", "", "0,0", "0,4"]);

    expect(echoes.join(" "), "an IN-PLANE delta was refused").not.toMatch(/off (its|their) own/);
    const [path] = worldPathsOf(lineOf(drawing), 0.01);
    // Correct: the vertex moves by the world delta (0, 4, 0).
    expect(path[1].x).toBeCloseTo(0, 6);
    expect(path[1].y, "the delta was not read in the entity's frame").toBeCloseTo(14, 6);
    expect(path[1].z).toBeCloseTo(0, 6);
    // ⚠ Named outright: the raw reading would have put it here instead.
    expect(path[1].z, "the raw construction-plane numbers were used").not.toBeCloseTo(2.4, 3);
  });
});

describe("§6.6 the wall's own geometry, read in the world", () => {
  it("stretches a wall entity along the wall", async () => {
    // ⚠ Read through `worldPathsOf` rather than from the stored ordinates: after
    // any plane work the entity's own numbers are expressed in a frame
    // `planeFrame` chose, so asserting on them asserts on my arithmetic twice.
    const { drawing, session } = harness(wall());
    const line: Entity = {
      ...makeLine("L", pt(0, 0), pt(10, 0), drawing.activeLayer),
      normal: { x: 0, y: -1, z: 0 },
    };
    drawing.add(line);
    await run(session, stretchCommand, ["C", "5,-5", "20,5", "", "0,0", "4,0"]);

    const [path] = worldPathsOf(lineOf(drawing), 0.01);
    expect(path[1].x).toBeCloseTo(14, 6);
    expect(path[1].z).toBeCloseTo(0, 6);
  });
});
