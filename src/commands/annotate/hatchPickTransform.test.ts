import { describe, expect, it } from "vitest";
import { hatchCommand } from "./hatchCommand";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type Entity, type HatchEntity, type LineEntity } from "../../engine/scene/entity";
import { makeHatchFields } from "../../engine/scene/hatch";
import { makeBlockRefFields } from "../../engine/scene/block";
import { explodeCommand } from "../block/blockCommands";
import { projectBy } from "../../engine/scene/project";
import {
  copyCommand,
  mirrorCommand,
  moveCommand,
  rotateCommand,
  scaleCommand,
} from "../modify/transformCommands";
import { alignCommand } from "../draw3d/alignCommands";
import { scaleEntity } from "../../engine/geometry/transform";
import { applyGripMode, type GripMode } from "../../engine/geometry/gripMode";
import { signedArea } from "../../engine/hatch/arrangement";
import { pt, type Point } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";

/**
 * §7.6's PICK-POINT hatch under every §6 transform.
 *
 * A hatch found by clicking inside an area stores the CLICK, and re-runs the
 * search from it whenever the walls around it move. Until 2026-10-30 no
 * transform carried that click: MOVE, COPY, ROTATE, SCALE and MIRROR moved the
 * loops and the pattern and left `pickPoint` where it was. Measured before the
 * fix, with the drives below:
 *
 * - **COPY put the copy's fill back in the ORIGINAL room**: the copy re-ran its
 *   search from the original click, which is inside the original room.
 * - **After MOVE, ROTATE, SCALE, MIRROR or ALIGN the hatch stopped following
 *   its room**: pushing a wall out left the fill at its old size, because the
 *   search now started from a point outside the room.
 *
 * ALIGN and the grip modes go through the same five functions, so they are
 * checked here too rather than assumed. EXPLODE under an UNEQUAL scale and the
 * plan projection (`projectBy`) each map a hatch with their own walk, and both
 * dropped the click the same way.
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
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

/** Four separate lines round the square (0,0)-(10,10), hatched by a click at 5,5. */
async function hatchedRoom(): Promise<ReturnType<typeof harness> & { walls: string[]; hatch: string }> {
  const h = harness();
  const c = [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)];
  const walls = c.map((p, i) => {
    const e = makeLine(h.drawing.nextId(), p, c[(i + 1) % 4]!, h.drawing.activeLayer);
    h.drawing.add(e);
    return e.id;
  });
  await run(h.session, hatchCommand, ["5,5", "ANSI31", "1", "Normal"]);
  const hatch = hatches(h.drawing)[0]!;
  expect(hatch.pickPoint).toEqual({ x: 5, y: 5 });
  h.drawing.setSelection([...walls, hatch.id]);
  return { ...h, walls, hatch: hatch.id };
}

const hatches = (d: Drawing): HatchEntity[] =>
  [...d.all()].filter((e): e is HatchEntity => e.type === "hatch");
const hatchById = (d: Drawing, id: string) => d.get(id) as HatchEntity;
const area = (h: HatchEntity) => Math.abs(signedArea(h.loops[0]!));
const near = (p: Point | undefined, x: number, y: number) => {
  expect(p).toBeDefined();
  expect(p!.x).toBeCloseTo(x, 9);
  expect(p!.y).toBeCloseTo(y, 9);
};
const centre = (h: HatchEntity): Point => {
  const l = h.loops[0]!;
  return { x: l.reduce((s, p) => s + p.x, 0) / l.length, y: l.reduce((s, p) => s + p.y, 0) / l.length };
};

/**
 * Grow the room by 1.2 about its own middle by editing its WALLS only — what a
 * drafter does with STRETCH or grips — and return the hatch's area after.
 *
 * ⚠ This is the observable: the fill follows only if its stored click is still
 * inside the room the walls now make.
 *
 * ⚠⚠ **1.2, not 2, and that is load-bearing.** Doubling grew the rotated and
 * the scaled rooms far enough to swallow the STALE click at 5,5 again, so the
 * fill followed for the wrong reason and both tests passed with the defect in
 * place (measured). At 1.2 no grown room reaches 5,5.
 */
function growRoom(d: Drawing, walls: readonly string[]): void {
  const ends = walls.flatMap((id) => {
    const l = d.get(id) as LineEntity;
    return [l.a, l.b];
  });
  const mid = {
    x: ends.reduce((s, p) => s + p.x, 0) / ends.length,
    y: ends.reduce((s, p) => s + p.y, 0) / ends.length,
  };
  for (const id of walls) d.replace(scaleEntity(d.get(id) as Entity, mid, 1.2));
}

describe("§7.6 a pick-point hatch carries its CLICK through every transform", () => {
  it("⚠⚠ MOVE carries it, and the fill still follows its room afterwards", async () => {
    const { drawing, session, walls, hatch } = await hatchedRoom();
    await run(session, moveCommand, ["0,0", "@100,0"]);
    growRoom(drawing, walls);
    expect(area(hatchById(drawing, hatch))).toBeCloseTo(144, 6);
    near(hatchById(drawing, hatch).pickPoint, 105, 5);
  });

  it("⚠⚠ COPY carries it — the copy's fill stays in the COPIED room, not the original", async () => {
    const { drawing, session, hatch } = await hatchedRoom();
    await run(session, copyCommand, ["0,0", "@100,0", ""]);
    const copy = hatches(drawing).find((h) => h.id !== hatch)!;
    expect(copy).toBeDefined();
    near(centre(copy), 105, 5);
    near(copy.pickPoint, 105, 5);
    // And the original is where it was.
    near(centre(hatchById(drawing, hatch)), 5, 5);
  });

  it("⚠⚠ ROTATE carries it", async () => {
    const { drawing, session, walls, hatch } = await hatchedRoom();
    await run(session, rotateCommand, ["0,0", "90"]);
    growRoom(drawing, walls);
    expect(area(hatchById(drawing, hatch))).toBeCloseTo(144, 6);
    near(hatchById(drawing, hatch).pickPoint, -5, 5);
  });

  it("⚠⚠ SCALE carries it", async () => {
    // About 20,20 so the old click (5,5) lands OUTSIDE the scaled room
    // [-20,0]² — scaling about the origin would leave it inside by luck.
    const { drawing, session, walls, hatch } = await hatchedRoom();
    await run(session, scaleCommand, ["20,20", "2"]);
    growRoom(drawing, walls);
    expect(area(hatchById(drawing, hatch))).toBeCloseTo(576, 6);
    near(hatchById(drawing, hatch).pickPoint, -10, -10);
  });

  it("⚠⚠ MIRROR carries it", async () => {
    const { drawing, session } = await hatchedRoom();
    await run(session, mirrorCommand, ["-5,0", "-5,10", "Yes"]);
    // Erasing the source re-adds the mirrored set; find the hatch that is left.
    const h = hatches(drawing);
    expect(h).toHaveLength(1);
    const mirroredWalls = [...drawing.all()].filter((e) => e.type === "line").map((e) => e.id);
    expect(mirroredWalls).toHaveLength(4);
    growRoom(drawing, mirroredWalls);
    expect(area(hatches(drawing)[0]!)).toBeCloseTo(144, 6);
    near(hatches(drawing)[0]!.pickPoint, -15, 5);
  });

  it("⚠⚠ ALIGN carries it (two pairs: a quarter turn and a move)", async () => {
    const { drawing, session, walls, hatch } = await hatchedRoom();
    await run(session, alignCommand, ["0,0", "100,0", "10,0", "100,10", "", "No"]);
    growRoom(drawing, walls);
    expect(area(hatchById(drawing, hatch))).toBeCloseTo(144, 6);
    near(hatchById(drawing, hatch).pickPoint, 95, 5);
  });

  /**
   * EXPLODE places a block's parts in the world through `transformEntityParts`:
   * the five functions for a turn-and-scale, and its own affine walk for an
   * UNEQUAL scale — which mapped the loops and left the click in block space.
   */
  it.each<[string, { rotation?: number; scale?: number | { x: number; y: number } }, number, Point]>([
    ["turned a quarter", { rotation: Math.PI / 2 }, 144, pt(95, 5)],
    ["scaled unequally, 2 by 1", { scale: { x: 2, y: 1 } }, 288, pt(110, 5)],
  ])("⚠⚠ EXPLODE of a block %s carries it", async (_how, opts, grown, click) => {
    const { drawing, session } = harness();
    const c = [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)];
    const walls: Entity[] = c.map((p, i) => makeLine(`w${i}`, p, c[(i + 1) % 4]!, "0"));
    const fill: Entity = {
      id: "h",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([], [c]),
      pickPoint: pt(5, 5),
    };
    drawing.setBlock({ id: "B", name: "B", basePoint: pt(0, 0), entities: [...walls, fill] });
    drawing.add({ id: "r", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("B", pt(100, 0), opts) } as Entity);
    drawing.setSelection(["r"]);
    await run(session, explodeCommand, []);
    const lines = [...drawing.all()].filter((e) => e.type === "line").map((e) => e.id);
    expect(lines).toHaveLength(4);
    growRoom(drawing, lines);
    // ⚠ An exploded hatch has no live boundary ids to be told about the walls
    // by (EXPLODE does not remap them — a separate gap), so the search re-runs
    // the next time the hatch itself is edited. A pattern-scale change is that.
    const h = hatches(drawing)[0]!;
    drawing.replace({ ...h, patternScale: 2 });
    expect(area(hatches(drawing)[0]!)).toBeCloseTo(grown, 6);
    near(hatches(drawing)[0]!.pickPoint, click.x, click.y);
  });

  it("⚠ a PROJECTION (projectBy, a hatch off the plan drawn in it) maps the click with the loops", () => {
    const h: HatchEntity = {
      id: "h",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([], [[pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)]]),
      pickPoint: pt(5, 5),
    };
    // An unequal map, which no similarity can stand in for.
    const out = projectBy(h, { a: 2, b: 0, c: 0, d: 1, e: 100, f: 0 }) as HatchEntity;
    near(out.loops[0]![2], 120, 10);
    near(out.pickPoint, 110, 5);
  });

  it.each<[GripMode, Point, Point | null, Point]>([
    ["move", pt(30, 0), null, pt(35, 5)],
    ["rotate", pt(0, 10), pt(10, 0), pt(-5, 5)],
    ["scale", pt(20, 0), pt(10, 0), pt(10, 10)],
    ["mirror", pt(0, 10), null, pt(-5, 5)],
  ])("⚠⚠ the %s GRIP mode carries it", async (mode, to, reference, expected) => {
    const { drawing, hatch } = await hatchedRoom();
    const out = applyGripMode(hatchById(drawing, hatch), { indices: [0], mode, base: pt(0, 0), reference }, to);
    expect(out?.type).toBe("hatch");
    near((out as HatchEntity).pickPoint, expected.x, expected.y);
  });
});
