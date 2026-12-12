import { afterEach, describe, expect, it, vi } from "vitest";
import { registry } from "../registry";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  makePolyline,
  type DimensionEntity,
  type Entity,
  type HatchEntity,
  type PolylineEntity,
} from "../../engine/scene/entity";
import { makeHatchFields } from "../../engine/scene/hatch";
import { makeDimensionFields } from "../../engine/scene/dimension";
import { makeBlockRefFields } from "../../engine/scene/block";
import { explodeCommand } from "../block/blockCommands";
import { copyCommand, mirrorCommand } from "../modify/transformCommands";
import { scaleEntity } from "../../engine/geometry/transform";
import { signedArea } from "../../engine/hatch/arrangement";
import { pt, type Point } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";

/**
 * A hatch made from SELECTED boundaries (§7.6) names its walls by id, and so
 * does an attached dimension (§8.4). Every operation that makes a COPY of such
 * an object mints new ids — and has to say what the copy's references now mean.
 *
 * Measured before the fix (2026-10-30), with the drives below:
 *
 * - **COPY, MIRROR keeping the source, and COPYCLIP/PASTECLIP of a hatched
 *   room**, with its walls or without: the copy's hatch still named the
 *   ORIGINAL walls and was re-derived from them at once — its fill sat on the
 *   original room (centre 5,5, not 105,5) and the copied room stood empty.
 * - **EXPLODE of a block holding a hatched room**: the exploded hatch named the
 *   DEFINITION's ids. It did not follow the exploded walls (100, not 144), and
 *   where an unrelated object carries one of those ids the next edit of the
 *   hatch rebuilt it from THAT (centre 566, not 105).
 * - **COPY of a line with its attached dimension**: the copy's dimension named
 *   the original line and measured it — drawn back on the original.
 *
 * The rule: a reference to something copied in the same operation follows the
 * copy; one to something NOT copied cannot be kept (following the original would
 * pull the copy back onto it), so the hatch becomes non-associative — it keeps
 * the outline it has — and EXPLODE says so. A dimension's end does what a
 * dimension does when its geometry goes: it detaches and keeps its point.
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
    onEcho: (m) => echoes.push(m),
  });
  return { drawing, session, echoes };
}

const SQUARE = [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)];
/**
 * The room's boundary: a closed polyline and a circle island.
 *
 * ⚠ CLOSED objects, because that is what a boundary-by-selection hatch can
 * name: `loopOf` takes one closed path per id, and four separate lines give it
 * nothing (a pick-point hatch is what handles those, by its click instead).
 */
const wallsOf = (prefix: string, layer: string): Entity[] => [
  makePolyline(`${prefix}0`, SQUARE.map((q) => ({ ...q, bulge: 0 })), true, layer),
  makeCircle(`${prefix}1`, pt(5, 5), 2, layer),
];
const hatchNaming = (id: string, ids: readonly string[], layer: string): HatchEntity => ({
  id,
  layerId: layer,
  ...DEFAULT_APPEARANCE,
  ...makeHatchFields(ids, [SQUARE]),
});

/** A hatched room drawn straight into the drawing, hatch associated by ids. */
function hatchedRoom(d: Drawing): { walls: string[]; hatch: string } {
  const walls = wallsOf("w", d.activeLayer);
  for (const w of walls) d.add(w);
  d.add(hatchNaming("h", walls.map((w) => w.id), d.activeLayer));
  return { walls: walls.map((w) => w.id), hatch: "h" };
}

const hatches = (d: Drawing): HatchEntity[] =>
  [...d.all()].filter((e): e is HatchEntity => e.type === "hatch");
/** The boundary objects — everything that is neither a hatch nor a dimension. */
const lines = (d: Drawing): Entity[] =>
  [...d.all()].filter((e) => e.type === "polyline" || e.type === "circle" || e.type === "line");
/** The OUTER loop's area. */
const area = (h: HatchEntity) => Math.max(...h.loops.map((l) => Math.abs(signedArea(l))));
const centre = (h: HatchEntity): Point => {
  const l = h.loops.reduce((a, b) => (Math.abs(signedArea(b)) > Math.abs(signedArea(a)) ? b : a));
  return { x: l.reduce((s, p) => s + p.x, 0) / l.length, y: l.reduce((s, p) => s + p.y, 0) / l.length };
};
const near = (p: Point, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 9);
  expect(p.y).toBeCloseTo(y, 9);
};

/** Grow these walls by 1.2 about their middle — the edit that a following hatch follows. */
function grow(d: Drawing, ids: readonly string[]): void {
  const room = ids.map((id) => d.get(id)!).find((e): e is PolylineEntity => e.type === "polyline")!;
  const vs = room.vertices;
  const mid = { x: vs.reduce((s, p) => s + p.x, 0) / vs.length, y: vs.reduce((s, p) => s + p.y, 0) / vs.length };
  for (const id of ids) d.replace(scaleEntity(d.get(id) as Entity, mid, 1.2));
}

/**
 * Edit the hatch ITSELF (its pattern scale), which re-derives it from whatever
 * its boundary ids name now — the moment a stale id shows.
 */
function touch(d: Drawing, h: HatchEntity): void {
  d.replace({ ...h, patternScale: h.patternScale * 2 });
}

describe("§7.6 a COPIED associative hatch follows the copied walls", () => {
  it("⚠⚠ COPY of the room WITH its walls: the copy's fill is in the copy, and follows the copy", async () => {
    const { drawing, session } = harness();
    const { walls, hatch } = hatchedRoom(drawing);
    drawing.setSelection([...walls, hatch]);
    await run(session, copyCommand, ["0,0", "@100,0", ""]);

    const copyOf = () => hatches(drawing).find((h) => h.id !== hatch)!;
    near(centre(copyOf()), 105, 5);
    const copiedWalls = lines(drawing).filter((l) => !walls.includes(l.id)).map((l) => l.id);

    // It FOLLOWS the copied walls: grow the copied room, and the copy's fill grows.
    grow(drawing, copiedWalls);
    expect(area(copyOf())).toBeCloseTo(144, 6);
    // And NOT the original's: grow those, and the copy stays in its own room.
    grow(drawing, walls);
    near(centre(copyOf()), 105, 5);
    expect([...copyOf().boundaryIds].sort()).toEqual([...copiedWalls].sort());
  });

  it("⚠ COPY of the hatch ALONE: the copy keeps its own outline and lets go of walls it was not copied with", async () => {
    const { drawing, session } = harness();
    const { walls, hatch } = hatchedRoom(drawing);
    drawing.setSelection([hatch]);
    await run(session, copyCommand, ["0,0", "@100,0", ""]);

    const copyOf = () => hatches(drawing).find((h) => h.id !== hatch)!;
    near(centre(copyOf()), 105, 5);
    // Growing the ORIGINAL room does not reach the copy — not even when the
    // copy is next re-derived, which is when a stale id pulls it back.
    grow(drawing, walls);
    touch(drawing, copyOf());
    near(centre(copyOf()), 105, 5);
    expect(area(copyOf())).toBeCloseTo(100, 6);
    expect(copyOf().boundaryIds).toEqual([]);
  });

  it("⚠⚠ MIRROR keeping the source: the mirrored fill is in the mirrored room", async () => {
    const { drawing, session } = harness();
    const { walls, hatch } = hatchedRoom(drawing);
    drawing.setSelection([...walls, hatch]);
    await run(session, mirrorCommand, ["-5,0", "-5,10", "No"]);
    const copyOf = () => hatches(drawing).find((h) => h.id !== hatch)!;
    near(centre(copyOf()), -15, 5);
    grow(drawing, lines(drawing).filter((l) => !walls.includes(l.id)).map((l) => l.id));
    expect(area(copyOf())).toBeCloseTo(144, 6);
    grow(drawing, walls);
    near(centre(copyOf()), -15, 5);
  });
});

describe("§6.15 a PASTED associative hatch follows the pasted walls", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("⚠⚠ COPYCLIP then PASTECLIP in one drawing: the pasted fill is in the pasted room", async () => {
    let held = "";
    vi.stubGlobal("navigator", {
      clipboard: {
        writeText: (text: string) => {
          held = text;
          return Promise.resolve();
        },
        readText: () => Promise.resolve(held),
      },
    });
    const { drawing, session } = harness();
    const { walls, hatch } = hatchedRoom(drawing);
    drawing.setSelection([...walls, hatch]);
    await run(session, registry.get("edit.copyclip")!, []);
    await run(session, registry.get("edit.pasteclip")!, ["100,0"]);

    const pasted = () => hatches(drawing).find((h) => h.id !== hatch)!;
    expect(pasted()).toBeDefined();
    near(centre(pasted()), 105, 5);
    grow(drawing, lines(drawing).filter((l) => !walls.includes(l.id)).map((l) => l.id));
    expect(area(pasted())).toBeCloseTo(144, 6);
  });
});

describe("§7.4 EXPLODE re-points an associative hatch at the exploded walls", () => {
  function blockWithRoom(d: Drawing, hatchIds: readonly string[]) {
    const walls = wallsOf("bw", "0");
    d.setBlock({ id: "B", name: "B", basePoint: pt(0, 0), entities: [...walls, hatchNaming("bh", hatchIds, "0")] });
    d.add({ id: "r", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("B", pt(100, 0)) } as Entity);
    d.setSelection(["r"]);
  }

  it("⚠⚠ the exploded hatch names the exploded walls, and follows them", async () => {
    const { drawing, session } = harness();
    blockWithRoom(drawing, ["bw0", "bw1"]);
    await run(session, explodeCommand, []);
    const wallIds = lines(drawing).map((l) => l.id);
    grow(drawing, wallIds);
    expect(area(hatches(drawing)[0]!)).toBeCloseTo(144, 6);
    expect([...hatches(drawing)[0]!.boundaryIds].sort()).toEqual([...wallIds].sort());
  });

  it("⚠⚠ a definition id that an UNRELATED object happens to carry is not followed", async () => {
    // The stale id is not merely dangling: ids are per drawing, and the
    // definition's `bw0` can be a live object here.
    const { drawing, session } = harness();
    drawing.add(makePolyline("bw0", [pt(500, 500), pt(600, 500), pt(600, 600)].map((q) => ({ ...q, bulge: 0 })), true, drawing.activeLayer));
    blockWithRoom(drawing, ["bw0", "bw1"]);
    await run(session, explodeCommand, []);
    // Re-derive the hatch: one still naming `bw0` is rebuilt from that line.
    touch(drawing, hatches(drawing)[0]!);
    near(centre(hatches(drawing)[0]!), 105, 5);
    expect(hatches(drawing)[0]!.boundaryIds).not.toContain("bw0");
  });

  it("⚠ a boundary NOT in the block makes the hatch non-associative, and EXPLODE says so", async () => {
    const { drawing, session, echoes } = harness();
    // `outside` is no part of the definition: nothing exploded can stand in for it.
    blockWithRoom(drawing, ["bw0", "outside"]);
    await run(session, explodeCommand, []);
    const h = hatches(drawing)[0]!;
    expect(h.boundaryIds).toEqual([]);
    near(centre(h), 105, 5);
    expect(echoes).toContain(
      "1 hatch lost its boundary in the explosion and no longer follows it.",
    );
  });
});

describe("§8.4 a COPIED attached dimension measures the copied line", () => {
  it("⚠⚠ COPY of a line with its dimension: the copy's dimension measures the copy", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("L", pt(0, 0), pt(10, 0), drawing.activeLayer));
    const dim: DimensionEntity = {
      id: "D",
      layerId: drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("aligned", pt(0, 0), pt(10, 0), pt(5, -5), {
        measurement: 10,
        ref1: { entityId: "L", gripIndex: 0 },
        ref2: { entityId: "L", gripIndex: 2 },
      }),
    };
    drawing.add(dim);
    drawing.setSelection(["L", "D"]);
    await run(session, copyCommand, ["0,0", "@100,0", ""]);
    const copy = [...drawing.all()].find((e): e is DimensionEntity => e.type === "dimension" && e.id !== "D")!;
    near(copy.origin1, 100, 0);
    near(copy.origin2, 110, 0);
    expect(copy.ref1?.entityId).not.toBe("L");
    expect(copy.ref2?.entityId).toBe(copy.ref1?.entityId);
  });
});
