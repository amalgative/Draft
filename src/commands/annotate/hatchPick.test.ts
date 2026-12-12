import { describe, expect, it } from "vitest";
import { hatchCommand, gapToleranceCommand } from "./hatchCommand";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeCircle, makeLine, makePolyline, type Entity, type HatchEntity } from "../../engine/scene/entity";
import { signedArea } from "../../engine/hatch/arrangement";
import { islandLoops, pointInLoop } from "../../engine/hatch/clip";
import { pt } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";

/**
 * §7.6's boundary by PICK POINT, driven end to end.
 *
 * The room is four SEPARATE lines, which is the case the feature exists for and
 * the one boundary-by-selection cannot express at all: no entity here describes
 * a closed loop, so every assertion below would fail against the older path.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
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

/** Four unrelated lines enclosing a square, each with a knowable id. */
function room(drawing: Drawing, x = 0, y = 0, s = 10): string[] {
  const c = [pt(x, y), pt(x + s, y), pt(x + s, y + s), pt(x, y + s)];
  return c.map((p, i) => {
    const e = makeLine(drawing.nextId(), p, c[(i + 1) % 4], drawing.activeLayer);
    drawing.add(e);
    return e.id;
  });
}

const hatchOf = (d: Drawing): HatchEntity =>
  [...d.all()].find((e): e is HatchEntity => e.type === "hatch")!;

const area = (l: { x: number; y: number }[]) => Math.abs(signedArea(l));

/** HATCH's prompts after the boundary: pattern, scale, island mode. */
const REST = ["ANSI31", "1", "Normal"];

describe("hatching an area no entity describes", () => {
  it("finds the room four separate lines enclose", async () => {
    const { drawing, session } = harness();
    room(drawing);
    await run(session, hatchCommand, ["5,5", ...REST]);

    const h = hatchOf(drawing);
    expect(h).toBeDefined();
    expect(h.loops).toHaveLength(1);
    expect(area(h.loops[0])).toBeCloseTo(100, 6);
    // The CLICK is stored, not only the loops — that is what lets the boundary
    // be found again when the walls move.
    expect(h.pickPoint).toEqual({ x: 5, y: 5 });
  });

  it("takes the SMALLER room when a wall divides it", async () => {
    // The case that says the search finds the region containing the click
    // rather than the outermost thing around it.
    const { drawing, session } = harness();
    room(drawing);
    drawing.add(makeLine(drawing.nextId(), pt(0, 4), pt(10, 4), drawing.activeLayer));
    await run(session, hatchCommand, ["5,2", ...REST]);
    expect(area(hatchOf(drawing).loops[0])).toBeCloseTo(40, 6);
  });

  it("treats a circle inside the room as an ISLAND", async () => {
    const { drawing, session } = harness();
    room(drawing);
    drawing.add(makeCircle(drawing.nextId(), pt(5, 5), 2, drawing.activeLayer));
    await run(session, hatchCommand, ["1,1", ...REST]);

    const h = hatchOf(drawing);
    expect(h.loops).toHaveLength(2);
    expect(area(h.loops[0])).toBeCloseTo(100, 6);
    // Faceted, so a shade under πr²; the point is that it is the circle and not
    // the room, which an order mix-up would reverse.
    expect(area(h.loops[1])).toBeGreaterThan(11);
    expect(area(h.loops[1])).toBeLessThan(12.6);
  });

  it("refuses a point in open space, and says what to try", async () => {
    const { drawing, session, echoes } = harness();
    room(drawing);
    await run(session, hatchCommand, ["50,50"]);
    expect([...drawing.all()].some((e) => e.type === "hatch")).toBe(false);
    expect(echoes.join(" ")).toMatch(/not inside a closed area/);
  });
});

/**
 * ⛔⛔ D3 of the 0.6.4 drive test — **an island INSIDE an island was not found
 * from a pick point**, so `Normal` left it blank.
 *
 * A 100 × 100 square, a circle r25 at its centre, and a 16 × 16 square inside
 * the circle. Picked at 10,10 the hatch said "1 island" and held two loops —
 * the search returned the room and the MAXIMAL faces inside it, which is the
 * region clicked in but not every boundary the island style reads. SELECTING
 * the same three filled correctly, so the style rule was right and the loops
 * were short.
 *
 * Asserted as REGIONS, through `islandLoops` — the one definition the fill,
 * the pattern, the wash and the plot all read — at one probe point in each of
 * the three areas, for each style and each place a drafter can click.
 */
describe("⛔⛔ an island inside an island, found from a PICK POINT (D3)", () => {
  const ROOM = pt(10, 10); // between the square and the circle
  const RING = pt(50, 30); // inside the circle, outside the inner square
  const CORE = pt(50, 50); // inside the inner square

  const square = (drawing: Drawing, x: number, y: number, s: number) =>
    drawing.add(
      makePolyline(
        drawing.nextId(),
        [pt(x, y), pt(x + s, y), pt(x + s, y + s), pt(x, y + s)].map((p) => ({ ...p, bulge: 0 })),
        true,
        drawing.activeLayer,
      ),
    );

  function nest(drawing: Drawing) {
    square(drawing, 0, 0, 100);
    drawing.add(makeCircle(drawing.nextId(), pt(50, 50), 25, drawing.activeLayer));
    square(drawing, 42, 42, 16);
  }

  /** Which of the three probes the hatch covers — even-odd over its style's loops. */
  const covered = (h: HatchEntity) => {
    const region = islandLoops(h.loops, h.islandMode);
    const hit = (p: { x: number; y: number }) => region.filter((l) => pointInLoop(p, l)).length % 2 === 1;
    return { room: hit(ROOM), ring: hit(RING), core: hit(CORE) };
  };

  // [where, pick, style, room, ring, core]
  const TABLE: [string, { x: number; y: number }, string, boolean, boolean, boolean][] = [
    ["between the square and the circle", ROOM, "Normal", true, false, true],
    ["between the square and the circle", ROOM, "Outer", true, false, false],
    ["between the square and the circle", ROOM, "Ignore", true, true, true],
    // The boundary is the CIRCLE now, and the inner square its first island.
    ["inside the circle, outside the inner square", RING, "Normal", false, true, false],
    ["inside the circle, outside the inner square", RING, "Outer", false, true, false],
    ["inside the circle, outside the inner square", RING, "Ignore", false, true, true],
    // The inner square has nothing inside it: every style fills it alone.
    ["inside the inner square", CORE, "Normal", false, false, true],
    ["inside the inner square", CORE, "Outer", false, false, true],
    ["inside the inner square", CORE, "Ignore", false, false, true],
  ];

  for (const [where, pick, style, room, ring, core] of TABLE) {
    const says = (b: boolean) => (b ? "filled" : "empty");
    it(`picked ${where}, ${style}: room ${says(room)}, ring ${says(ring)}, core ${says(core)}`, async () => {
      const { drawing, session } = harness();
      nest(drawing);
      await run(session, hatchCommand, [`${pick.x},${pick.y}`, "SOLID", style]);
      expect(covered(hatchOf(drawing))).toEqual({ room, ring, core });
    });
  }

  it("holds all THREE loops from 10,10, and says two islands rather than one", async () => {
    const { drawing, session, echoes } = harness();
    nest(drawing);
    await run(session, hatchCommand, ["10,10", "SOLID", "Normal"]);
    const h = hatchOf(drawing);
    expect(h.loops).toHaveLength(3);
    expect(area(h.loops[0])).toBeCloseTo(10000, 6);
    // The circle, faceted a shade under πr² = 1963.5.
    expect(area(h.loops[1])).toBeGreaterThan(1950);
    expect(area(h.loops[1])).toBeLessThan(1964);
    expect(area(h.loops[2])).toBeCloseTo(256, 6);
    expect(echoes.join(" ")).toMatch(/2 islands/);
  });

  it("KEEPS the inner square when the search is re-run — the room grows and the core stays filled", async () => {
    // Associativity re-finds a pick-point hatch from its stored click
    // (`Drawing.rederivePickHatch`); a re-run that went back to the region's
    // maximal islands would lose the core the moment a wall moved.
    const { drawing, session } = harness();
    nest(drawing);
    await run(session, hatchCommand, ["10,10", "SOLID", "Normal"]);
    const outer = [...drawing.all()].find((e) => e.type === "polyline")!;
    drawing.replace({
      ...outer,
      vertices: [pt(0, 0), pt(120, 0), pt(120, 100), pt(0, 100)].map((p) => ({ ...p, bulge: 0 })),
    } as Entity);
    const h = hatchOf(drawing);
    expect(area(h.loops[0])).toBeCloseTo(12000, 6);
    expect(h.loops).toHaveLength(3);
    expect(covered(h)).toEqual({ room: true, ring: false, core: true });
  });
});

describe("the gap tolerance (HPGAPTOL)", () => {
  /** The same room with its last wall a unit short of the corner. */
  function gappedRoom(drawing: Drawing) {
    const c = [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)];
    for (let i = 0; i < 3; i++) {
      drawing.add(makeLine(drawing.nextId(), c[i], c[i + 1], drawing.activeLayer));
    }
    drawing.add(makeLine(drawing.nextId(), pt(0, 10), pt(0, 1), drawing.activeLayer));
  }

  it("refuses a nearly-closed room at the default of zero", async () => {
    // Zero is the default because it is the only value that cannot silently
    // hatch a region nobody drew.
    const { drawing, session, echoes } = harness();
    gappedRoom(drawing);
    expect(drawing.gapTolerance).toBe(0);
    await run(session, hatchCommand, ["5,5"]);
    expect([...drawing.all()].some((e) => e.type === "hatch")).toBe(false);
    expect(echoes.join(" ")).toMatch(/HPGAPTOL/);
  });

  it("closes it once HPGAPTOL spans the gap", async () => {
    const { drawing, session } = harness();
    gappedRoom(drawing);
    await run(session, gapToleranceCommand, ["1.5"]);
    expect(drawing.gapTolerance).toBe(1.5);
    await run(session, hatchCommand, ["5,5", ...REST]);
    expect(pointInLoop(pt(5, 5), hatchOf(drawing).loops[0])).toBe(true);
  });
});

describe("associativity — the boundary is FOUND again, not looked up", () => {
  it("follows a wall that moves, growing the fill with the room", async () => {
    // §7.6: "moving or stretching a boundary entity recalculates the hatch". For
    // a pick-point hatch that cannot be a lookup — its boundary belongs to no
    // single entity — so the stored CLICK is re-searched from whatever encloses
    // it now. This is the test that says the click was worth storing.
    const { drawing, session } = harness();
    const walls = room(drawing);
    await run(session, hatchCommand, ["5,5", ...REST]);
    expect(area(hatchOf(drawing).loops[0])).toBeCloseTo(100, 6);

    // Push the right-hand wall out to x = 20, and the two walls that meet it.
    const right = drawing.get(walls[1])!;
    drawing.replace({ ...right, a: pt(20, 0), b: pt(20, 10) } as Entity);
    const bottom = drawing.get(walls[0])!;
    drawing.replace({ ...bottom, a: pt(0, 0), b: pt(20, 0) } as Entity);
    const top = drawing.get(walls[2])!;
    drawing.replace({ ...top, a: pt(20, 10), b: pt(0, 10) } as Entity);

    expect(area(hatchOf(drawing).loops[0])).toBeCloseTo(200, 6);
  });

  it("KEEPS its last loops when the boundary is broken, rather than vanishing", async () => {
    // The rule `resolveLoops` already follows for a deleted boundary, and for
    // the same reason: a hatch that silently disappears destroys work, and the
    // drafter can still see it and erase it.
    const { drawing, session } = harness();
    const walls = room(drawing);
    await run(session, hatchCommand, ["5,5", ...REST]);
    drawing.remove([walls[0]]);
    expect(area(hatchOf(drawing).loops[0])).toBeCloseTo(100, 6);
  });
});
