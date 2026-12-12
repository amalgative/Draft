import { describe, expect, it } from "vitest";
import { maskCommand } from "./maskCommand";
import { hatchCommand } from "./hatchCommand";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import {
  makeCircle,
  makeLine,
  makePolyline,
  type HatchEntity,
} from "../../engine/scene/entity";
import { signedArea } from "../../engine/hatch/arrangement";
import { pt } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";
import { editableFields, fieldNamed } from "../../engine/scene/properties";

/**
 * §7.6a's MASK, driven end to end.
 *
 * ⚠⚠ **The field these assert on shipped six days before the command did.**
 * `mask?: true` was read by the renderer, the plot and the monochrome exemption
 * and written only by DXF import, so everything below could have been true of a
 * mask Draft was incapable of making. What is new here is that a DRAFTER can
 * produce one.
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

/** Four unrelated lines enclosing a square — a region no entity describes. */
function room(drawing: Drawing, x = 0, y = 0, s = 40): string[] {
  const c = [pt(x, y), pt(x + s, y), pt(x + s, y + s), pt(x, y + s)];
  return c.map((p, i) => {
    const e = makeLine(drawing.nextId(), p, c[(i + 1) % 4], drawing.activeLayer);
    drawing.add(e);
    return e.id;
  });
}

const hatches = (d: Drawing): HatchEntity[] =>
  [...d.all()].filter((e): e is HatchEntity => e.type === "hatch");

const area = (l: { x: number; y: number }[]) => Math.abs(signedArea(l));

describe("§7.6a MASK makes a masking hatch", () => {
  it("marks it as a mask, which is the one bit that is new", async () => {
    const { drawing, session } = harness();
    room(drawing);
    await run(session, maskCommand, ["20,20"]);

    const [m] = hatches(drawing);
    expect(m).toBeDefined();
    expect(m.mask).toBe(true);
    expect(area(m.loops[0])).toBeCloseTo(1600, 6);
  });

  it("⚠ HATCH over the same region does NOT set it", async () => {
    // The control. Without this the assertion above passes on a field that is
    // simply always true, and the test would be watching nothing.
    const { drawing, session } = harness();
    room(drawing);
    await run(session, hatchCommand, ["20,20", "ANSI31", "1", "Normal"]);

    const [h] = hatches(drawing);
    expect(h).toBeDefined();
    expect(h.mask).toBeUndefined();
  });

  it("stores the CLICK, so the mask follows a wall that moves", async () => {
    const { drawing, session } = harness();
    room(drawing);
    await run(session, maskCommand, ["20,20"]);
    expect(hatches(drawing)[0].pickPoint).toEqual({ x: 20, y: 20 });
  });

  it("says how to put it on top, because a mask is defined by being there", async () => {
    const { drawing, session, echoes } = harness();
    room(drawing);
    await run(session, maskCommand, ["20,20"]);
    expect(echoes.join(" ")).toContain("BRINGTOFRONT");
  });
});

describe("§7.6a a mask has NO ISLANDS", () => {
  it("⚠⚠ covers a column inside the room rather than leaving a hole", async () => {
    // The renderer fills every loop even-odd, so an island carried through here
    // would punch a hole in the mask silently — nothing would refuse.
    const { drawing, session } = harness();
    room(drawing);
    drawing.add(makeCircle(drawing.nextId(), pt(20, 20), 5, drawing.activeLayer));
    // Pick between the circle and the wall, so the region search has an island
    // to find at all.
    await run(session, maskCommand, ["6,6"]);

    const [m] = hatches(drawing);
    expect(m.mask).toBe(true);
    expect(m.loops).toHaveLength(1);
    // The OUTER loop: the room's full area, not the room minus the column.
    expect(area(m.loops[0])).toBeCloseTo(1600, 6);
  });

  it("⚠ HATCH over that same region DOES keep the island", async () => {
    // The other half of the control. If the region search stopped producing
    // islands, the assertion above would pass for the wrong reason.
    const { drawing, session } = harness();
    room(drawing);
    drawing.add(makeCircle(drawing.nextId(), pt(20, 20), 5, drawing.activeLayer));
    await run(session, hatchCommand, ["6,6", "ANSI31", "1", "Normal"]);

    expect(hatches(drawing)[0].loops.length).toBeGreaterThan(1);
  });
});

describe("§7.6a the ruling survives the ASSOCIATIVITY pass", () => {
  it("⚠⚠ still has no islands after a wall moves", async () => {
    /**
     * The defect this file found. A pick-point mask stores its CLICK, and
     * `Drawing.rederivePickHatch` re-runs §7.6's search on every pass — which
     * handed the islands straight back. The mask was correct when the drafter
     * looked at it and grew holes the moment anything near it moved, which is
     * strictly worse than never applying the rule at all.
     */
    const { drawing, session } = harness();
    const walls = room(drawing);
    drawing.add(makeCircle(drawing.nextId(), pt(20, 20), 5, drawing.activeLayer));
    await run(session, maskCommand, ["6,6"]);
    expect(hatches(drawing)[0].loops).toHaveLength(1);

    // Push the right-hand wall out, so the search runs again over a bigger room
    // that still contains the column.
    const right = drawing.get(walls[1])!;
    drawing.replace({ ...right, a: pt(60, 0), b: pt(60, 40) } as never);
    const bottom = drawing.get(walls[0])!;
    drawing.replace({ ...bottom, a: pt(0, 0), b: pt(60, 0) } as never);
    const top = drawing.get(walls[2])!;
    drawing.replace({ ...top, a: pt(60, 40), b: pt(0, 40) } as never);

    const m = hatches(drawing)[0];
    // It FOLLOWED the wall...
    expect(area(m.loops[0])).toBeCloseTo(2400, 6);
    // ...and still has no hole where the column is.
    expect(m.loops).toHaveLength(1);
  });

  it("⚠ the control: a HATCH over the same move keeps its island", async () => {
    const { drawing, session } = harness();
    const walls = room(drawing);
    drawing.add(makeCircle(drawing.nextId(), pt(20, 20), 5, drawing.activeLayer));
    await run(session, hatchCommand, ["6,6", "ANSI31", "1", "Normal"]);

    const right = drawing.get(walls[1])!;
    drawing.replace({ ...right, a: pt(60, 0), b: pt(60, 40) } as never);
    const bottom = drawing.get(walls[0])!;
    drawing.replace({ ...bottom, a: pt(0, 0), b: pt(60, 0) } as never);
    const top = drawing.get(walls[2])!;
    drawing.replace({ ...top, a: pt(60, 40), b: pt(0, 40) } as never);

    const h = hatches(drawing)[0];
    expect(area(h.loops[0])).toBeCloseTo(2400, 6);
    expect(h.loops.length).toBeGreaterThan(1);
  });
});

describe("§7.6a what the PALETTE and LIST say about a mask", () => {
  it("⚠⚠ offers no pattern rows — LIST reported a mask as ANSI31", async () => {
    /**
     * Found by DRIVING the app, not by any test here. `LIST` printed
     * "Pattern ANSI31, Islands normal, Pattern scale 1, Pattern angle 0,
     * Origin X 0, Origin Y 0" for a mask — every one meaningless and the first
     * actively false, because a masking hatch never draws a pattern whatever
     * `patternName` says. The app was stating something untrue about the
     * drawing, and 6845 tests were happy.
     */
    const { drawing, session } = harness();
    room(drawing);
    await run(session, maskCommand, ["20,20"]);

    const labels = editableFields(hatches(drawing)[0]).map((f) => f.label);
    for (const gone of ["Pattern", "Islands", "Pattern scale", "Pattern angle", "Origin X", "Origin Y"]) {
      expect(labels, `a mask still offers ${gone}`).not.toContain(gone);
    }
  });

  it("⚠ says that it IS a mask, so it can be told from a hatch", async () => {
    // And it is not NO rows: an entity a drafter can select and see nothing for
    // is one they can reach and cannot leave.
    const { drawing, session } = harness();
    room(drawing);
    await run(session, maskCommand, ["20,20"]);
    expect(editableFields(hatches(drawing)[0]).map((f) => f.label)).toEqual(["Mask"]);
  });

  it("⚠⚠ the toggle applies the island rule on the way IN", async () => {
    /**
     * A surviving mutant found this gap: the palette can make a mask out of an
     * ordinary hatch, and that path is a THIRD caller of the §7.6a rule. One
     * that skipped it would produce a mask with holes by a route the command
     * cannot reach, and every other test here would stay green.
     */
    const { drawing, session } = harness();
    room(drawing);
    drawing.add(makeCircle(drawing.nextId(), pt(20, 20), 5, drawing.activeLayer));
    await run(session, hatchCommand, ["6,6", "ANSI31", "1", "Normal"]);

    const before = hatches(drawing)[0];
    expect(before.loops.length).toBeGreaterThan(1); // it really has an island

    const toggle = editableFields(before).find((f) => f.label === "Islands");
    expect(toggle).toBeDefined(); // a hatch, not a mask, to begin with

    // Flip it to a mask the way the palette does.
    const maskField = fieldNamed({ ...before, mask: true }, "Mask", "toggle");
    const asMask = maskField.set({ ...before, mask: undefined }, true) as typeof before;
    expect(asMask.mask).toBe(true);
    expect(asMask.loops).toHaveLength(1);
    expect(area(asMask.loops[0])).toBeCloseTo(1600, 6);
  });

  it("⚠ the control: an ordinary HATCH still offers all of them", async () => {
    const { drawing, session } = harness();
    room(drawing);
    await run(session, hatchCommand, ["20,20", "ANSI31", "1", "Normal"]);

    const labels = editableFields(hatches(drawing)[0]).map((f) => f.label);
    expect(labels).toContain("Pattern");
    expect(labels).toContain("Pattern scale");
    expect(labels).not.toContain("Mask");
  });
});

describe("§7.6a the Select half, and what it refuses", () => {
  it("masks a closed polyline picked directly", async () => {
    const { drawing, session } = harness();
    const box = makePolyline(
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
    drawing.add(box);
    await run(session, maskCommand, ["Select", "all", ""]);

    const [m] = hatches(drawing);
    expect(m).toBeDefined();
    expect(m.mask).toBe(true);
    expect(area(m.loops[0])).toBeCloseTo(100, 6);
    // ⚠ The boundary SURVIVES — it is the mask's frame, and a real entity the
    // drafter can restyle, move to a non-plotting layer, or erase (§7.6a).
    expect(drawing.get(box.id)).toBeDefined();
  });

  it("refuses an open boundary and names the requirement", async () => {
    const { drawing, session, echoes } = harness();
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer));
    await run(session, maskCommand, ["Select", "all", ""]);

    expect(hatches(drawing)).toHaveLength(0);
    expect(echoes.join(" ")).toContain("closed");
  });

  it("commits nothing when the pick finds no enclosed area", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer));
    await run(session, maskCommand, ["5,5"]);
    expect(hatches(drawing)).toHaveLength(0);
  });
});
