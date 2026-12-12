import { describe, expect, it } from "vitest";
import { pressPullCommand } from "./pressPullCommand";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeCircle, makeLine, makePolyline, type Entity, type SolidEntity } from "../../engine/scene/entity";
import { loopArea2 } from "../../engine/scene/profile";
import { solidFootprint, toWorld, type ExtrusionParams, type RegionSource } from "../../engine/scene/solid";
import { cloneEntities, mirrorEntity, scaleEntity, translateEntity } from "../../engine/geometry/transform";
import { closeLoop, regionPick } from "../../engine/scene/region";
import { rotatedAboutX, WORLD_UCS } from "../../engine/scene/ucs";
import { extrusionFrom } from "./extrudeCommand";
import { sourceEditCommand } from "./sourceEditCommands";
import { pt } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";

/**
 * §16.11's BOUNDED AREA, driven end to end.
 *
 * The room here is four SEPARATE lines every time, because that is the case the
 * feature exists for: a plan drawn as overlapping walls has rooms and no closed
 * outlines, and every assertion below fails against the older command, which
 * could only extrude one closed entity.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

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

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

/** Four unrelated lines enclosing a square. No entity here is a profile. */
function room(drawing: Drawing, x = 0, y = 0, s = 10): string[] {
  const c = [pt(x, y), pt(x + s, y), pt(x + s, y + s), pt(x, y + s)];
  return c.map((p, i) => {
    const e = makeLine(drawing.nextId(), p, c[(i + 1) % 4], drawing.activeLayer);
    drawing.add(e);
    return e.id;
  });
}

const solidOf = (d: Drawing): SolidEntity =>
  [...d.all()].find((e): e is SolidEntity => e.type === "solid")!;

/** A region solid's extrusion params, with the region proved present. */
function regionOf(e: Entity): ExtrusionParams & { region: RegionSource } {
  if (e.type !== "solid" || e.primitive.kind !== "extrusion" || !e.primitive.region) {
    throw new Error("not a region extrusion");
  }
  return e.primitive as ExtrusionParams & { region: RegionSource };
}

const solids = (d: Drawing): SolidEntity[] =>
  [...d.all()].filter((e): e is SolidEntity => e.type === "solid");

/** The plan area of a solid as it actually draws, not as it is cached. */
const planArea = (s: SolidEntity) =>
  Math.abs(loopArea2(closeLoop(solidFootprint(s.at, s.rotation, s.primitive)[0]))) / 2;

describe("the seam between the two loop conventions", () => {
  // §7.6's arrangement returns faces with the closing edge IMPLIED; every solid
  // cache in §16.9 wants it written out. `closeLoop` is the one line between
  // them, and it has to be idempotent rather than merely correct on open input:
  // it is exported, both conventions meet at it, and a duplicated closing point
  // is a degenerate edge that the sweep walks and the area test cannot see.
  it("writes the closing point on an OPEN loop", () => {
    const out = closeLoop([pt(0, 0), pt(1, 0), pt(1, 1)]);
    expect(out).toHaveLength(4);
    expect(out[3]).toEqual({ x: 0, y: 0 });
  });

  it("leaves an ALREADY closed loop alone", () => {
    const out = closeLoop([pt(0, 0), pt(1, 0), pt(1, 1), pt(0, 0)]);
    expect(out).toHaveLength(4);
  });

  it("copies rather than aliasing, so the caller cannot deform its input", () => {
    const src = [pt(0, 0), pt(1, 0), pt(1, 1)];
    const out = closeLoop(src);
    out[0].x = 99;
    expect(src[0].x).toBe(0);
  });
});

describe("PRESSPULL on an area no entity describes (spec.md §16.11)", () => {
  it("masses the room four separate lines enclose", async () => {
    const { drawing, session } = harness();
    room(drawing);
    await run(session, pressPullCommand, ["5,5", "3"]);

    const s = solidOf(drawing);
    expect(s).toBeDefined();
    expect(s.primitive.kind).toBe("extrusion");
    expect(s.primitive.kind === "extrusion" && s.primitive.height).toBe(3);
    expect(planArea(s)).toBeCloseTo(100, 6);
  });

  it("takes the SMALLER room when a wall divides it", async () => {
    // Says the search finds the region containing the click rather than the
    // outermost thing around it — the same property §7.6 needs of a hatch.
    const { drawing, session } = harness();
    room(drawing);
    drawing.add(makeLine(drawing.nextId(), pt(0, 4), pt(10, 4), drawing.activeLayer));
    await run(session, pressPullCommand, ["5,2", "3"]);
    expect(planArea(solidOf(drawing))).toBeCloseTo(40, 6);
  });

  it("consumes NOTHING — the walls stay visible drawing content", async () => {
    // The rule §16.11 states for a SWEEP's path, arriving here for the same
    // reason: a plan whose walls vanished into the massing would be a plan
    // destroyed by pressing it. An ordinary EXTRUDE consumes its profile
    // because that outline IS the solid; four walls are not.
    const { drawing, session } = harness();
    const walls = room(drawing);
    await run(session, pressPullCommand, ["5,5", "3"]);
    for (const id of walls) {
      const w = drawing.get(id)!;
      expect(w.consumedBy).toBeUndefined();
      expect(drawing.visible(w)).toBe(true);
      expect(drawing.selectable(w)).toBe(true);
    }
  });

  it("refuses a point nothing encloses, in §7.6's words", async () => {
    const { drawing, session, echoes } = harness();
    room(drawing);
    await run(session, pressPullCommand, ["50,50"]);
    expect(solids(drawing)).toHaveLength(0);
    expect(echoes.join(" ")).toMatch(/not inside a closed area/);
    expect(echoes.join(" ")).toMatch(/HPGAPTOL/);
  });

  it("does not see a wall on a FROZEN layer", async () => {
    // §7.6: "everything VISIBLE contributes". A frozen layer is not drawn, so a
    // room it closes is a room the drafter cannot see — and massing one would
    // produce a body with no visible outline anywhere near it.
    const { drawing, session, echoes } = harness();
    drawing.addLayer({
      id: "GONE",
      name: "GONE",
      color: "#ff0000",
      lineweight: 0.25,
      linetype: "Continuous",
      on: true,
      frozen: true,
      locked: false,
      plot: true,
    });
    const c = [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)];
    // Three walls on layer 0 and the fourth frozen: enclosed only if the search
    // is willing to use geometry that is not on the screen.
    for (let i = 0; i < 3; i++) {
      drawing.add(makeLine(drawing.nextId(), c[i], c[i + 1], drawing.activeLayer));
    }
    drawing.add(makeLine(drawing.nextId(), c[3], c[0], "GONE"));

    await run(session, pressPullCommand, ["5,5"]);
    expect(solids(drawing)).toHaveLength(0);
    expect(echoes.join(" ")).toMatch(/not inside a closed area/);
  });

  it("takes its layer from the drawing, having no profile to inherit from", async () => {
    // An ordinary extrusion inherits its profile's appearance. A region has
    // several boundary objects that may sit on several layers, so there is
    // nothing to inherit and the active layer is the only non-arbitrary answer.
    const { drawing, session } = harness();
    drawing.addLayer({
      id: "WALLS",
      name: "WALLS",
      color: "#ff0000",
      lineweight: 0.25,
      linetype: "Continuous",
      on: true,
      frozen: false,
      locked: false,
      plot: true,
    });
    room(drawing);
    // The walls were drawn on layer 0; the drafter has since moved on.
    drawing.setActiveLayer("WALLS");
    await run(session, pressPullCommand, ["5,5", "3"]);
    expect(solidOf(drawing).layerId).toBe("WALLS");
  });

  it("gets §16.8's ELEVATION from the commit path, not from a second copy of the rule", async () => {
    // Recorded because the obvious implementation sets it in the constructor and
    // a mutation pass showed nothing could tell — `ctx.commit` stamps the
    // current elevation onto every new entity that carries none, and its
    // reading of the rule is the more complete one. So the constructor sets no
    // elevation at all and this is the test that says the stamp reaches a
    // region solid.
    const { drawing, session } = harness();
    room(drawing);
    drawing.currentElevation = 12;
    await run(session, pressPullCommand, ["5,5", "3"]);
    expect(solidOf(drawing).elevation).toBe(12);
  });

  it("puts `at` where an ordinary EXTRUDE would, so the two behave alike", async () => {
    // A solid's `at` is its position — what the properties palette reports and
    // what a rotation turns about — and a region solid has to use the same
    // convention `extrusionFrom` does, or two bodies with identical outlines
    // would answer differently to the same command. Any origin at all produces
    // the right SHAPE, because `place` adds `at` back; only this says where the
    // body thinks it is.
    const { drawing, session } = harness();
    room(drawing);
    await run(session, pressPullCommand, ["5,5", "3"]);

    const mine = solidOf(drawing);
    const equivalent = extrusionFrom(
      makePolyline(
        "P",
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 10, y: 0, bulge: 0 },
          { x: 10, y: 10, bulge: 0 },
          { x: 0, y: 10, bulge: 0 },
        ],
        true,
        "0",
      ),
      [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10), pt(0, 0)],
      3,
      "S",
    ).solid;
    expect(mine.at.x).toBeCloseTo(equivalent.at.x, 6);
    expect(mine.at.y).toBeCloseTo(equivalent.at.y, 6);
  });

  it("refuses to pick at all while the construction plane is TILTED", async () => {
    // The command resolves its click against the 2D pane's plan, and §7.6's
    // arrangement is built from entity coordinates rather than projections —
    // so on a tilted plane both the pick and the search are answering about
    // somewhere the drafter was not pointing (§16.1, plan.md 4.10b).
    const { drawing, session, echoes } = harness();
    room(drawing);
    // A 60° roof rather than a wall: a wall is edge-on to the plan, so no mouse
    // test can run on one at all.
    drawing.setUcs(rotatedAboutX(WORLD_UCS, Math.PI / 3));
    await run(session, pressPullCommand, ["5,5", "3"]);
    expect(solids(drawing)).toHaveLength(0);
    expect(echoes.join(" ")).toMatch(/tilted/);
  });

  it("masses THROUGH an island and says so, rather than silently", async () => {
    // §16.11 already settled the behaviour — "a profile with a HOLE is not
    // expressible... a courtyard plan extrudes as if it were solid" — so the
    // only decision was whether to say it. A column in the middle of a room is
    // exactly the case a drafter would not otherwise notice.
    const { drawing, session, echoes } = harness();
    room(drawing);
    drawing.add(makeCircle(drawing.nextId(), pt(5, 5), 2, drawing.activeLayer));
    await run(session, pressPullCommand, ["1,1", "3"]);

    expect(planArea(solidOf(drawing))).toBeCloseTo(100, 6);
    expect(echoes.join(" ")).toMatch(/1 island/);
    expect(echoes.join(" ")).toMatch(/SUBTRACT/);
  });

  it("still consumes a closed OUTLINE when one is pointed at", async () => {
    // The ordering that keeps this change from altering anything that worked:
    // an object the drafter pointed at wins over the area around it.
    const { drawing, session } = harness();
    const poly = makePolyline(
      drawing.nextId(),
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
        { x: 0, y: 10, bulge: 0 },
      ],
      true,
      drawing.activeLayer,
    );
    drawing.add(poly);
    // ON the outline, not inside it.
    await run(session, pressPullCommand, ["0,5", "3"]);

    const s = solidOf(drawing);
    expect(s.primitive.kind === "extrusion" && s.primitive.profileId).toBe(poly.id);
    expect(s.primitive.kind === "extrusion" && s.primitive.region).toBeUndefined();
    expect(drawing.get(poly.id)!.consumedBy).toBe(s.id);
  });

  it("keeps an open polyline's own refusal rather than answering about areas", async () => {
    // The polyline's OWN refusal is advice about the thing pointed at; "that point
    // is not inside a closed area" is a fact about somewhere the drafter was not
    // pointing.
    // ⚠ Asserted on the REMEDY, not on a command name. This read `/PEDIT/` and had
    // to change when `PEDIT` turned out not to be a command in this app at all —
    // see `instructionsNameRealCommands.test.ts`, which gates the whole class.
    const { drawing, session, echoes } = harness();
    drawing.add(
      makePolyline(
        drawing.nextId(),
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 10, y: 0, bulge: 0 },
          { x: 10, y: 10, bulge: 0 },
        ],
        false,
        drawing.activeLayer,
      ),
    );
    await run(session, pressPullCommand, ["0,0"]);
    expect(solids(drawing)).toHaveLength(0);
    expect(echoes.join(" ")).toMatch(/closing segment and JOIN/);
  });
});

describe("the region half beside the two that already worked", () => {
  it("still PRESSES a solid pointed at, rather than treating it as an outline", async () => {
    // The branch order matters and nothing was watching it: a solid that fell
    // through to the outline path would be told it is "already a solid" and the
    // press half of the command would be gone.
    const { drawing, session } = harness();
    room(drawing);
    await run(session, pressPullCommand, ["5,5", "3"]);
    expect(regionOf(solidOf(drawing)).height).toBe(3);

    // Point at the solid's own OUTLINE — a corner of the room — and pull it.
    await run(session, pressPullCommand, ["0,5", "4"]);
    expect(solids(drawing)).toHaveLength(1);
    expect(regionOf(solidOf(drawing)).height).toBe(7);
  });

  it("tells SOURCE the truth about a region solid — no hidden source, edit the walls", async () => {
    // "That solid is a primitive" would be wrong twice: it is derived, and it
    // does follow its inputs. A drafter told that would conclude the massing is
    // frozen and redraw it.
    const { drawing, session, echoes } = harness();
    room(drawing);
    await run(session, pressPullCommand, ["5,5", "3"]);
    await run(session, sourceEditCommand, ["0,5"]);
    expect(echoes.join(" ")).toMatch(/made from an AREA/);
    expect(echoes.join(" ")).not.toMatch(/is a primitive/);
  });
});

describe("a region solid is FOUND again, not looked up", () => {
  /** Push the room's right-hand wall out to `x`, with the two it meets. */
  function widen(drawing: Drawing, walls: readonly string[], x: number) {
    const at = (i: number) => drawing.get(walls[i])!;
    drawing.replace({ ...at(1), a: pt(x, 0), b: pt(x, 10) } as Entity);
    drawing.replace({ ...at(0), a: pt(0, 0), b: pt(x, 0) } as Entity);
    drawing.replace({ ...at(2), a: pt(x, 10), b: pt(0, 10) } as Entity);
  }

  it("follows a wall that moves, growing the massing with the room", async () => {
    const { drawing, session } = harness();
    const walls = room(drawing);
    await run(session, pressPullCommand, ["5,5", "3"]);
    expect(planArea(solidOf(drawing))).toBeCloseTo(100, 6);

    widen(drawing, walls, 20);
    expect(planArea(solidOf(drawing))).toBeCloseTo(200, 6);
    // The HEIGHT is a parameter of the solid, not of the region, so it survives.
    expect(regionOf(solidOf(drawing)).height).toBe(3);
    // And the re-derived cache keeps the CLOSED convention every solid cache
    // follows. An arrangement face is open — its closing edge is implied — and a
    // loop stored that way sweeps a body with a hairline slit down one side,
    // which no area measurement can see.
    const cached = regionOf(solidOf(drawing)).loop;
    expect(cached[0]).toEqual(cached[cached.length - 1]);
    expect(cached.length).toBeGreaterThan(4);
  });

  it("KEEPS its last body when the boundary breaks, rather than vanishing", async () => {
    const { drawing, session } = harness();
    const walls = room(drawing);
    await run(session, pressPullCommand, ["5,5", "3"]);
    drawing.remove([walls[0]]);
    expect(planArea(solidOf(drawing))).toBeCloseTo(100, 6);
  });

  it("excludes its OWN outline from the search", async () => {
    // The load-bearing exclusion, and it needs a fixture that can see it. A
    // solid sitting exactly where it was found is indistinguishable either way —
    // its outline is the room's own edges, which dedupe. Moved so that it
    // OVERLAPS the room instead, its outline is two extra walls: included, they
    // divide the widened room and the search returns the solid's own footprint
    // back to it, which looks exactly like a body that correctly did not change.
    const { drawing, session } = harness();
    const walls = room(drawing);
    await run(session, pressPullCommand, ["5,5", "3"]);

    // Slide it 3 to the right: its outline now spans x 3..13 across the room.
    drawing.replace(translateEntity(solidOf(drawing), 3, 0));
    widen(drawing, walls, 20);

    // 200 is the widened room. 100 would be the solid's own outline, found as
    // though it were a pair of walls that are not in the drawing.
    expect(planArea(solidOf(drawing))).toBeCloseTo(200, 6);
  });

  it("does not regenerate from its OWN outline once it has been moved", async () => {
    // The load-bearing exclusion. A region solid's plan outline lies exactly on
    // the walls it was found from; moved off them, it is a closed loop sitting
    // somewhere else in the drawing, and a search that could see it would find
    // that loop instead of the room.
    const { drawing, session } = harness();
    const walls = room(drawing);
    await run(session, pressPullCommand, ["5,5", "3"]);

    // Move the solid clear of the room. Its pick travels with it, so it now
    // points at open space and there is nothing to follow.
    const moved = translateEntity(solidOf(drawing), 100, 0);
    drawing.replace(moved);
    if (moved.type !== "solid") throw new Error("not a solid");
    expect(regionPick(moved.at, moved.rotation, regionOf(moved).region).x).toBeCloseTo(105, 6);

    // Widening the room now leaves the moved solid exactly as it was.
    widen(drawing, walls, 20);
    expect(planArea(solidOf(drawing))).toBeCloseTo(100, 6);
  });

  it("watches the AREA, so a wall drawn later that divides the room is picked up", async () => {
    // The trigger list is a region query rather than the boundary objects,
    // which is what lets a wall that was not there at creation still reach it —
    // as long as it overlaps something already being watched.
    const { drawing, session } = harness();
    const walls = room(drawing);
    await run(session, pressPullCommand, ["5,2", "3"]);
    expect(planArea(solidOf(drawing))).toBeCloseTo(100, 6);

    // Divide the room by shortening a wall and adding the divider — the edit to
    // the wall is what fires the pass, and the search then sees both.
    drawing.add(makeLine(drawing.nextId(), pt(0, 4), pt(10, 4), drawing.activeLayer));
    const bottom = drawing.get(walls[0])!;
    drawing.replace({ ...bottom, a: pt(0, 0), b: pt(10, 0) } as Entity);
    expect(planArea(solidOf(drawing))).toBeCloseTo(40, 6);
  });
});

describe("a region solid under the transforms", () => {
  it("MIRRORS its pick with its loop", async () => {
    // A pick left un-mirrored regenerates as whatever is at the un-reflected
    // click — which on a symmetrical plan is a different room that looks right.
    //
    // The click is OFF the room's horizontal centreline, and that is the whole
    // fixture. A mirror in a vertical axis turns `rotation` from 0 to π, and a
    // half turn already negates BOTH local coordinates — so a click whose local
    // y is zero comes out in the right place whether or not the flip happened,
    // and the obvious 5,5 fixture cannot see the line it is testing.
    const { drawing, session } = harness();
    room(drawing, 0, 0, 10);
    await run(session, pressPullCommand, ["2,3", "3"]);

    const s = solidOf(drawing);
    // Reflect in x = 0. The body lands on −10..0 and its click with it.
    const m = mirrorEntity(s, pt(0, 0), pt(0, 1));
    if (m.type !== "solid") throw new Error("not a solid");
    const world = regionPick(m.at, m.rotation, regionOf(m).region);
    expect(world.x).toBeCloseTo(-2, 6);
    expect(world.y).toBeCloseTo(3, 6);
    // And it is still inside the mirrored body's own outline.
    const outline = toWorld(m.at, m.rotation, regionOf(m).loop);
    expect(Math.min(...outline.map((p) => p.x))).toBeCloseTo(-10, 6);
  });

  it("SCALES its pick with its loop, so the click stays inside the body", async () => {
    const { drawing, session } = harness();
    room(drawing);
    await run(session, pressPullCommand, ["2,2", "3"]);

    const s = solidOf(drawing);
    const big = scaleEntity(s, pt(0, 0), 3);
    if (big.type !== "solid") throw new Error("not a solid");
    const world = regionPick(big.at, big.rotation, regionOf(big).region);
    expect(world.x).toBeCloseTo(6, 6);
    expect(world.y).toBeCloseTo(6, 6);
  });

  it("COPIED alone, keeps watching the walls it was found in", async () => {
    // The rule a SWEEP's path follows, not the one a consumed profile follows:
    // the sources are visible drawing content, so pointing at them is a live
    // association rather than a dangling reference.
    const { drawing, session } = harness();
    const walls = room(drawing);
    await run(session, pressPullCommand, ["5,5", "3"]);

    const s = solidOf(drawing);
    const [copy] = cloneEntities([s], () => drawing.nextId());
    const ids = regionOf(copy).region.sourceIds;
    for (const id of walls) expect(ids).toContain(id);
  });

  it("COPIED WITH its walls, watches the copies instead", async () => {
    const { drawing, session } = harness();
    const walls = room(drawing);
    await run(session, pressPullCommand, ["5,5", "3"]);

    const s = solidOf(drawing);
    const originals = walls.map((id) => drawing.get(id)!);
    const cloned = cloneEntities([...originals, s], () => drawing.nextId());
    const copy = cloned.find((e): e is SolidEntity => e.type === "solid")!;
    const ids = regionOf(copy).region.sourceIds;
    for (const id of walls) expect(ids).not.toContain(id);
    for (const c of cloned.filter((e) => e.type === "line")) expect(ids).toContain(c.id);
  });
});
