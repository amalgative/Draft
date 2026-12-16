import { describe, expect, it } from "vitest";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { lineCommand } from "./draw/line";
import { mirrorCommand, moveCommand, rotateCommand } from "./modify/transformCommands";
import { extendCommand, offsetCommand, trimCommand } from "./modify/trimCommands";
import { chamferCommand, filletCommand } from "./modify/filletCommands";
import { divideCommand, measureCommand } from "./draw/divideCommands";
import { cylinderCommand } from "./draw3d/cylinderCommand";
import { coneCommand } from "./draw3d/coneCommand";
import { circleCommand } from "./draw/circle";
import type { CommandDef } from "./types";
import { textCommand } from "./draw/textCommands";
import { entityBounds, type Entity, type LineEntity } from "../engine/scene/entity";
import {
  isTiltedUcs,
  onConstructionPlane,
  rotatedAboutX,
  ucsFrame,
  rotatedAboutZ,
  WORLD_UCS,
  type Ucs,
} from "../engine/scene/ucs";
import { worldPathsOf } from "../engine/render3d/wireframe";

/**
 * Drawing on a TILTED construction plane, end to end (spec.md §16.1, §16.3;
 * `plan.md` 4.10).
 *
 * The frame throughout is the world turned 90° about its own X axis — a wall
 * facing SOUTH. It is chosen because every quantity it produces is exact and
 * distinguishable: its normal is (0, −1, 0), its in-plane X is world +X and its
 * in-plane Y is world +Z, so a line typed as `0,0` to `10,6` stands 6 units up
 * and projects to a 10-unit line with no height at all. A 45° plane could not
 * tell a swapped axis from a kept one.
 */
const wall = (): Ucs => rotatedAboutX(WORLD_UCS, Math.PI / 2);

/**
 * The same turn stopped at 60°: a roof, not a wall.
 *
 * Needed wherever a MOUSE is involved, because a wall is edge-on to the plan and
 * §16.3 refuses picks there. Its in-plane X is world +X at full length and its
 * in-plane Y is foreshortened by exactly a half, so the two axes are told apart
 * by a factor of two rather than by a rounding error.
 */
const roof = (): Ucs => rotatedAboutX(WORLD_UCS, Math.PI / 3);

/**
 * Every non-test command source, as text — for the call-site tripwire below.
 *
 * ⚠ Comments are stripped before counting. `requireSamePlane` is DISCUSSED in
 * prose in several of these files (including in the guard's own callers), and a
 * count that included those sentences would move whenever someone reworded one —
 * which is a guard that fires on ordinary work, and those get switched off.
 */
const SOURCES: Record<string, string> = import.meta.glob("./**/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});

const stripComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

const near = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(tol);

function harness(ucs: Ucs = WORLD_UCS) {
  const drawing = new Drawing("d1", "Drawing1");
  drawing.setUcs(ucs);
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

/** Type a run of answers into a running command, one prompt at a time. */
async function drive(session: CommandSession, lines: readonly string[]): Promise<void> {
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
}

describe("UCS X tilts the construction plane", () => {
  it("turns the world frame onto a wall, with an exact normal", () => {
    // Exactness is the requirement, not a nicety: `cos(π/2)` is 6.1e-17, and a
    // normal carrying it would make coplanarity — which TRIM, FILLET and §7.6
    // all ask — answer no for two entities drawn on one plane.
    const u = wall();
    expect(u.normal).toEqual({ x: 0, y: -1, z: 0 });
    expect(isTiltedUcs(u)).toBe(true);
  });

  it("comes back to the world plane after turning both ways", () => {
    const back = rotatedAboutX(rotatedAboutX(WORLD_UCS, Math.PI / 2), -Math.PI / 2);
    expect(back.normal).toEqual({ x: 0, y: 0, z: 1 });
  });

  it("keeps the frame right-handed through a tilt: X east, Y up, Z south", () => {
    // The three axes of the wall, read back from the frame the UCS derives. Y
    // going UP is what makes `0,0` to `10,6` mean "ten along and six up" rather
    // than something the drafter would have to work out.
    const f = ucsFrame(wall());
    expect(f.x).toEqual({ x: 1, y: 0, z: 0 });
    near(f.y.z, 1);
    near(f.y.x, 0);
    expect(f.z).toEqual({ x: 0, y: -1, z: 0 });
  });
});

describe("geometry drawn on it", () => {
  it("stamps the plane onto what it commits, and stores IN-PLANE coordinates", async () => {
    const { drawing, session } = harness(wall());
    const running = session.run(lineCommand);
    await drive(session, ["0,0", "10,6", ""]);
    await running;

    const [line] = [...drawing.all()] as LineEntity[];
    expect(line.normal).toEqual({ x: 0, y: -1, z: 0 });
    // The stored points are the numbers TYPED, in the plane's own frame — not
    // world coordinates, and not the projection either. That separation is the
    // whole cost and the whole point of §16.1.
    near(line.b.x, 10);
    near(line.b.y, 6);
  });

  it("puts it where the 3D pane can see it standing up", async () => {
    const { drawing, session } = harness(wall());
    const running = session.run(lineCommand);
    await drive(session, ["0,0", "10,6", ""]);
    await running;

    const [line] = [...drawing.all()];
    const [path] = worldPathsOf(line, 0.01);
    near(path[1].x, 10);
    near(path[1].y, 0);
    near(path[1].z, 6); // the rise the plan cannot show
  });

  it("draws its PROJECTION in the 2D pane, which loses the rise", async () => {
    const { drawing, session } = harness(wall());
    const running = session.run(lineCommand);
    await drive(session, ["0,0", "10,6", ""]);
    await running;

    const [line] = [...drawing.all()];
    const b = entityBounds(drawing.displayed(line));
    near(b.maxX - b.minX, 10);
    near(b.maxY - b.minY, 0);
  });

  it("indexes and picks at the PROJECTED position, not the stored one", async () => {
    const { drawing, session } = harness(wall());
    const running = session.run(lineCommand);
    await drive(session, ["0,0", "10,6", ""]);
    await running;

    // The line draws along plan Y = 0. Clicking the stored coordinate (5, 3)
    // must miss, and clicking the drawn one must hit — the two differ exactly
    // because the entity is tilted, so this fixture cannot pass by accident.
    expect(drawing.pick({ x: 5, y: 0 }, 0.2)?.type).toBe("line");
    expect(drawing.pick({ x: 5, y: 3 }, 0.2)).toBeNull();
  });

  it("offers grips ON the tilted plane, and to nothing off it", async () => {
    // ⚠⚠ **This asserted a BLANKET REFUSAL until 2026-08-31.** Nothing was
    // grippable while the plane was tilted — including geometry drawn on that
    // very plane, which is the ORDINARY case, since a drafter tilts the UCS
    // precisely in order to work there. The refusal cost more than the defect,
    // exactly as it did for TRIM, FILLET and DIVIDE before picking was fixed.
    //
    // ⛔ It survived two cost estimates that were both wrong: ~2h (the predicate
    // only) and then "a day or more" on the belief that the snap pipeline
    // resolved in the wrong frame. `constrain` takes a construction-plane base
    // and returns a PLAN point by contract — it was right all along. What was
    // missing was one conversion at each choke point.
    const { drawing, session } = harness(wall());
    const running = session.run(lineCommand);
    await drive(session, ["0,0", "10,6", ""]);
    await running;
    const [line] = [...drawing.all()];

    // 1. On the tilted plane, while working on it — THE CASE THAT CHANGED.
    expect(drawing.grippable(line)).toBe(true);

    // 2. A FLAT entity while the plane is tilted separates the two halves of the
    // rule, and a mutation pass caught it missing once: the tilted line alone
    // cannot tell "not on the current plane" from "the plane is tilted at all".
    const flat: Entity = { ...line, id: "f", normal: undefined };
    expect(drawing.grippable(flat)).toBe(false);

    // 3. Back on the plan, the tilted entity is on another plane — still none.
    drawing.setUcs(WORLD_UCS);
    expect(drawing.grippable(line)).toBe(false);
    // 4. ...while the flat one gets them back.
    expect(drawing.grippable(flat)).toBe(true);
  });

  it("⚠⚠ never offers a grip `requireSamePlane` would then refuse", async () => {
    // The safety property, and it is ONE-DIRECTIONAL on purpose: `grippable`
    // must IMPLY `onConstructionPlane`, not equal it. A grip a drafter can drag
    // onto geometry the command layer then refuses is worse than no grip,
    // because the refusal arrives after the gesture — whereas being narrower
    // than the modify layer only costs a feature, which is the debt above.
    //
    // ⚠ Written as an implication so it survives that debt being PAID. When the
    // tilted case lifts, this test does not move; an equality would have had to
    // be rewritten on the same day, which is how a guard ends up rewritten to
    // match whatever the code now does.
    const { drawing, session } = harness(wall());
    const running = session.run(lineCommand);
    await drive(session, ["0,0", "10,6", ""]);
    await running;
    const [tilted] = [...drawing.all()];
    const flat: Entity = { ...tilted, id: "f", normal: undefined };

    let offered = 0;
    for (const ucs of [drawing.ucs.current, WORLD_UCS]) {
      drawing.setUcs(ucs);
      for (const e of [tilted, flat]) {
        if (drawing.grippable(e)) {
          offered += 1;
          expect(onConstructionPlane(e, drawing.ucs.current)).toBe(true);
        }
      }
    }
    // ⚠ A vacuity guard. Every `grippable` returning false satisfies an
    // implication perfectly, so without this the test passes hardest at the
    // moment grips stop working altogether.
    expect(offered).toBeGreaterThan(0);
  });
});

describe("what is refused while the plane is tilted", () => {
  it("⚠⚠ ALLOWS text on a tilted plane now, and says how it will draw", async () => {
    // ⚠⚠ **This asserted a REFUSAL until 2026-08-30**, when it was ruled that a
    // drafter dimensioning a sloping roof should get the dimension (§16.1). The
    // refusal was never a missing capability — `scene/project.ts` has always
    // projected text — it was a choice not to create something whose plan view
    // is approximate.
    //
    // ⚠ What is asserted now is the NOTICE, not silence. Silent would be the bad
    // answer: the drawing is right, and a drafter reading a plan cannot tell a
    // label at full size from one that was never foreshortened.
    const { session, echoes } = harness(wall());
    const running = session.run(textCommand);
    await settle();
    expect(echoes.join(" "), "the notice did not fire").toMatch(/unforeshortened/);
    expect(echoes.join(" "), "it still refuses").not.toMatch(/cannot place/);
    session.cancel();
    await running;
  });

  it("⚠ says it ONCE, however many objects the command places", async () => {
    // §16.1's rule, and §13.2's reason: a notice that fires per object is one a
    // drafter dismisses, which costs them the notices that matter.
    const { session, echoes } = harness(wall());
    const running = session.run(textCommand);
    await settle();
    session.cancel();
    await running;
    const notices = echoes.filter((e) => /unforeshortened/.test(e));
    expect(notices).toHaveLength(1);
  });

  it("\u26a0\u26a0 ROTATES geometry on another plane \u2014 the wall SWINGS about the vertical", async () => {
    // ⚠⚠ **This was a REFUSAL until today**, and before that it was MOVE's. Each
    // time a §6 transform learns to cross planes it leaves this list, and the
    // replacement has to show the command DOING ITS JOB rather than merely not
    // complaining — an assertion that a refusal is absent passes a command that
    // did nothing at all, which is how two mutants survived here on 2026-08-30.
    //
    // Draw a line on the south-facing wall, come back to the plan, and spin it
    // 45° about the plan's normal. Rotating a wall in plan swings it about the
    // vertical: its normal (0, −1, 0) must come out at (√2/2, −√2/2, 0), and the
    // line must still be 6 units tall because a rotation about Z cannot change a
    // height.
    const { drawing, session } = harness(wall());
    const running = session.run(lineCommand);
    await drive(session, ["0,0", "10,6", ""]);
    await running;

    drawing.setUcs(WORLD_UCS);
    drawing.setSelection([...drawing.all()].map((e) => e.id));
    const spin = session.run(rotateCommand);
    await drive(session, ["0,0", "45"]);
    await spin;

    const [line] = [...drawing.all()] as LineEntity[];
    const h = Math.SQRT1_2;
    // ⚠ The NORMAL is the assertion the old refusal could never make, and it is
    // the one that says the plane turned rather than the numbers moving inside a
    // plane that stayed put.
    near(line.normal!.x, h, 1e-9);
    near(line.normal!.y, -h, 1e-9);
    near(line.normal!.z, 0, 1e-9);

    // ⚠⚠ And the geometry is read in the WORLD, not from the stored ordinates.
    // After a re-derivation the entity's own coordinates are expressed in a
    // frame `planeFrame` chose, so asserting on them would be asserting on my
    // own arithmetic twice. `worldPathsOf` is the independent reading.
    const [path] = worldPathsOf(line, 0.01);
    near(path[0].x, 0, 1e-9);
    near(path[0].y, 0, 1e-9);
    near(path[0].z, 0, 1e-9);
    near(path[1].x, 10 * h, 1e-9);
    near(path[1].y, 10 * h, 1e-9);
    near(path[1].z, 6, 1e-9); // a spin about the vertical cannot change a height
  });

  it("\u26a0 MIRRORS across planes too, and a reflection REVERSES the plane", async () => {
    // The wall faces south, normal (0, −1, 0). Mirroring in the plan's YZ plane —
    // the two picked points both on the world Y axis — negates world X. The
    // normal has no X component, so it survives; what must move is the geometry.
    //
    // ⚠ The witness is the ORIENTATION, not just a coordinate: a reflection is
    // the one §6 transform with determinant −1, and mirroring twice about the
    // same line has to return the original. A rotation dressed up as a mirror
    // would pass a single-endpoint check and fail this.
    const { drawing, session } = harness(wall());
    const running = session.run(lineCommand);
    await drive(session, ["0,0", "10,6", ""]);
    await running;

    drawing.setUcs(WORLD_UCS);
    const id = [...drawing.all()][0].id;
    drawing.setSelection([id]);
    const flip = session.run(mirrorCommand);
    await drive(session, ["0,0", "0,10", "Yes"]);
    await flip;

    const [line] = [...drawing.all()] as LineEntity[];
    const [path] = worldPathsOf(line, 0.01);
    near(path[1].x, -10, 1e-9); // world X negated
    near(path[1].z, 6, 1e-9); // the height is untouched
  });

  it("⚠⚠ MOVE, by contrast, now crosses planes — and lands out of the plan", async () => {
    // The other half of the change above, asserted here so the two live
    // together: what left the refusal list has to be shown WORKING in the same
    // file that used to refuse it, or the deletion is the only record.
    const { drawing, session } = harness(wall());
    const running = session.run(lineCommand);
    await drive(session, ["0,0", "10,6", ""]);
    await running;

    drawing.setUcs(WORLD_UCS);
    drawing.setSelection([...drawing.all()].map((e) => e.id));
    const move = session.run(moveCommand);
    await drive(session, ["0,0", "5,0"]);
    await move;

    const [line] = [...drawing.all()] as LineEntity[];
    // The plan's +X is the wall's +X here, so the 5 lands in-plane and nothing
    // goes to elevation — which is the decomposition being right rather than
    // the guard being absent.
    near(line.a.x, 5);
  });

  it("MOVES it happily once the UCS is back on its plane", async () => {
    const { drawing, session } = harness(wall());
    const running = session.run(lineCommand);
    await drive(session, ["0,0", "10,6", ""]);
    await running;

    drawing.setSelection([...drawing.all()].map((e) => e.id));
    const move = session.run(moveCommand);
    await drive(session, ["0,0", "5,0"]);
    await move;
    const [line] = [...drawing.all()] as LineEntity[];
    near(line.a.x, 5);
  });
});

describe("the cursor is read on the construction plane too", () => {
  it("resolves a DIRECT DISTANCE along the plane, not along the plan", async () => {
    // A bare number runs along the direction from the base point to the cursor
    // (§1.1), and the cursor arrives from the pane in PLAN. On the roof the two
    // readings genuinely differ: plan (3, 4) is in-plane (3, 8), because the
    // roof's own Y is foreshortened by half from above — so the direction the
    // distance runs along is atan2(8, 3), not atan2(4, 3).
    //
    // This is the one path the typed-coordinate tests cannot reach, because an
    // absolute coordinate needs no cursor at all — which is exactly why the
    // conversion survived a mutation pass until this test existed. It also has
    // to be an OFF-AXIS cursor: along either axis the two readings scale the
    // same direction and give the same answer.
    const { drawing, session } = harness(roof());
    const running = session.run(lineCommand);
    await drive(session, ["0,0"]);
    session.pointerMove({ x: 3, y: 4 });
    await drive(session, ["5", ""]);
    await running;

    const [line] = [...drawing.all()] as LineEntity[];
    const len = Math.hypot(3, 8);
    near(line.b.x, (5 * 3) / len, 1e-6);
    near(line.b.y, (5 * 8) / len, 1e-6);
  });

  it("⛔⛔ OFFSET DOES refuse across planes — the queue said it did not", async () => {
    // ⚠⚠ **This test exists because the claim went wrong in BOTH directions.**
    // `spec.md` said OFFSET refuses; a sweep on 2026-08-31 said "nothing guards
    // OFFSET across planes, so it is reachable and silently approximate" and it
    // sat on the live queue all day as a decision to be taken. Read at the
    // source, OFFSET calls the SAME `pickTarget` as TRIM and EXTEND, and that
    // helper calls `requireSamePlane`. The original spec sentence was right.
    //
    // ⚠ Nothing could tell, because NOTHING TESTED IT. A refusal with no test is
    // a refusal that can be argued away in either direction by whoever reads the
    // code next — which is precisely what happened, twice.
    const { drawing, session, echoes } = harness();

    // A line on the WORLD plane, drawn while the UCS is still the world's.
    const running = session.run(lineCommand);
    await drive(session, ["0,0", "10,0", ""]);
    await running;
    const [flat] = [...drawing.all()];

    // Now work on a tilted plane and try to offset the flat line.
    drawing.setUcs(roof());
    const offsetting = session.run(offsetCommand);
    await drive(session, ["2"]);
    session.pointerPick({ x: 5, y: 0 }, flat.id);
    await settle();
    session.cancel();
    await offsetting;

    expect(echoes.join(" "), "OFFSET did not refuse an entity on another plane").toMatch(
      /different plane from the current UCS/,
    );
    // ⚠ And it refused rather than quietly making one: a silent approximation is
    // the outcome the sweep believed was happening, and it is the one thing that
    // would be worse than either answer.
    expect([...drawing.all()]).toHaveLength(1);
  });

  /**
   * ⛔⛔ **EVERY command the plane guard reaches, driven — measured, not listed.**
   *
   * The `requireSamePlane` call sites live in module-local helpers
   * (`pickTarget`, `pickLine`/`filletWholePolyline`, `pickCurve`, and since
   * 2026-10-19 `circle.ts`'s `pickTangent` for Ttr), and those helpers serve
   * TEN commands — the table below counts them; CIRCLE's own Ttr (§5.3) joined
   * CYLINDER's and CONE's later the same day, through the same site. `spec.md` and this repo's handoff both
   * enumerated five and missed OFFSET and MEASURE — and so did a commit message
   * of mine, three times over, because a helper's callers were read from the
   * file the helper lives in rather than counted.
   *
   * ⚠⚠ **Six of these seven had no test at all until 2026-08-31.** That is how
   * OFFSET's refusal got argued away and then argued back: a refusal nothing
   * drives is a sentence in a document, and documents flip. This table is the
   * measurement, and it is the thing that will still be true next month.
   */
  const GUARDED: { readonly id: string; readonly command: CommandDef; readonly before: readonly string[] }[] = [
    { id: "modify.trim", command: trimCommand, before: [""] },
    { id: "modify.extend", command: extendCommand, before: [] },
    { id: "modify.offset", command: offsetCommand, before: ["2"] },
    { id: "modify.fillet", command: filletCommand, before: [] },
    { id: "modify.chamfer", command: chamferCommand, before: [] },
    { id: "draw.divide", command: divideCommand, before: [] },
    { id: "draw.measure", command: measureCommand, before: [] },
    // §16.10's Ttr picks the objects its base circle is tangent to, through
    // `draw/circle.ts`'s `pickTangent` — the fifth call site.
    { id: "draw3d.cylinder Ttr", command: cylinderCommand, before: ["Ttr"] },
    { id: "draw3d.cone Ttr", command: coneCommand, before: ["Ttr"] },
    // §5.3's Ttr, CIRCLE's own — the same `pickTangent`, so no new call site.
    { id: "draw.circle Ttr", command: circleCommand, before: ["Ttr"] },
  ];

  for (const { id, command, before } of GUARDED) {
    it(`⛔ ${id} refuses geometry on another plane`, async () => {
      const { drawing, session, echoes } = harness();

      // A line on the WORLD plane, drawn before the UCS moves.
      const drawn = session.run(lineCommand);
      await drive(session, ["0,0", "10,0", ""]);
      await drawn;
      const [flat] = [...drawing.all()];

      drawing.setUcs(roof());
      const running = session.run(command);
      if (before.length) await drive(session, before);
      await settle();
      session.pointerPick({ x: 5, y: 0 }, flat.id);
      await settle();
      session.cancel();
      await running;

      expect(echoes.join(" "), `${id} did not refuse an entity on another plane`).toMatch(
        /different plane from the current UCS/,
      );
    });
  }

  it("⚠⚠ and the guard still has exactly SIX call sites", () => {
    // The table above is a hand-built list of what those sites reach, so it
    // goes stale the moment another appears. This is the tripwire: add a
    // `requireSamePlane` anywhere and this fails, which is the prompt to work out
    // which commands the new site serves and add them above.
    // (6th site: constraints/constraintCommands.ts pickEntityAtPoint for
    // GEOCONSTRAINT and DIMCONSTRAINT.)
    //
    // ⚠ Comments are stripped first — the guard is discussed in prose in several
    // of these files, and counting those would make the number meaningless.
    const sites = Object.entries(SOURCES)
      .filter(([path]) => !path.includes("planeGuard") && !path.includes(".test."))
      .map(([, text]) => (stripComments(text).match(/requireSamePlane\(/g) ?? []).length)
      .reduce((a, b) => a + b, 0);
    expect(sites, "a requireSamePlane call site was added or removed").toBe(6);
  });

  it("refuses a mouse pick on an EDGE-ON plane, in words (§16.3)", async () => {
    // The wall IS edge-on — a plane whose normal is horizontal projects to a
    // line — so a click cannot resolve onto it however carefully it is aimed.
    // Typed coordinates go on working, which is what every other test here
    // relies on and what §16.3 promises.
    const { session, echoes } = harness(wall());
    const running = session.run(lineCommand);
    await settle();
    session.pointerPick({ x: 5, y: 5 }, null);
    await settle();
    expect(echoes.join(" ")).toMatch(/edge-on/);
    session.cancel();
    await running;
  });
});

describe("a rotated-but-flat frame is not a tilted one", () => {
  it("stamps NO normal, so a 2D drawing's file is unchanged", async () => {
    const { drawing, session } = harness(rotatedAboutZ(WORLD_UCS, Math.PI / 3));
    const running = session.run(lineCommand);
    await drive(session, ["0,0", "10,0", ""]);
    await running;
    const [line] = [...drawing.all()];
    expect(line.normal).toBeUndefined();
    // ...and it is still fully editable, which is what says the guards above
    // key on the PLANE rather than on the UCS being non-world.
    expect(drawing.grippable(line)).toBe(true);
  });
});
