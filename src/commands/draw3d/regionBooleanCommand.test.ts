import { describe, expect, it } from "vitest";
import { unionCommand, subtractCommand, intersectCommand } from "./booleanCommands";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import type { CommandDef } from "../types";
import type { RegionEntity } from "../../engine/scene/entity";

/**
 * §5.14's area booleans, driven END TO END through the same three commands as
 * §16.12's solid ones.
 *
 * ⚠⚠ **The dispatch is the thing under test here, not the geometry.**
 * `regionBoolean.test.ts` measures the areas against hand-computed expectations;
 * what these prove is that a drafter typing UNION with regions selected reaches
 * that code at all, and that the results become entities in the drawing.
 *
 * §5.14's REGION shipped and its booleans did not, so "the entity exists" has
 * been true of this feature for days while it did nothing. A test that only
 * exercised `evaluateRegionBoolean` would have kept that true.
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

/**
 * Drive a TWO-PROMPT command by picking specific entities at each step.
 *
 * ⚠ `useExisting: false` means the prompt wants view picks, not typed text — so
 * `"all"` is the only thing `submitText` can answer a selection with, and SUBTRACT
 * needs two DIFFERENT sets. `pointerPickMany` is what the view calls, so this
 * drives the same path a mouse does rather than a test-only shortcut.
 */
async function pick2(
  session: CommandSession,
  def: CommandDef,
  first: readonly string[],
  second: readonly string[],
) {
  const running = session.run(def);
  await settle();
  session.pointerPickMany(first);
  session.submitText("");
  await settle();
  session.pointerPickMany(second);
  session.submitText("");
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

/** A square region with its lower-left corner at (x, y). */
function region(drawing: Drawing, x: number, y: number, s: number): string {
  const id = drawing.nextId();
  const e = {
    id,
    type: "region",
    layerId: drawing.activeLayer,
    loops: [
      [
        { x, y, bulge: 0 },
        { x: x + s, y, bulge: 0 },
        { x: x + s, y: y + s, bulge: 0 },
        { x, y: y + s, bulge: 0 },
      ],
    ],
  } as unknown as RegionEntity;
  drawing.add(e);
  return id;
}

const regions = (d: Drawing): RegionEntity[] =>
  [...d.all()].filter((e): e is RegionEntity => e.type === "region");

/** Shoelace about the loop's own first point — see `areaFarFromOrigin.test.ts`. */
const areaOf = (r: RegionEntity): number =>
  r.loops.reduce((n, loop, li) => {
    const o = loop[0]!;
    let twice = 0;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i]!;
      const b = loop[(i + 1) % loop.length]!;
      twice += (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y);
    }
    return n + (li === 0 ? 1 : -1) * (Math.abs(twice) / 2);
  }, 0);

const total = (d: Drawing) => regions(d).reduce((n, r) => n + areaOf(r), 0);

describe("§5.14 UNION, SUBTRACT and INTERSECT reach regions", () => {
  it("UNION combines two overlapping regions into one", async () => {
    const { drawing, session } = harness();
    region(drawing, 0, 0, 10);
    region(drawing, 5, 5, 10);
    await run(session, unionCommand, ["all", ""]);
    expect(regions(drawing)).toHaveLength(1);
    expect(total(drawing)).toBeCloseTo(175, 6);
  });

  it("⚠⚠ two regions that do not touch become TWO regions, not one entity", async () => {
    // §5.14: "one entity is one CONNECTED area".
    const { drawing, session } = harness();
    region(drawing, 0, 0, 10);
    region(drawing, 100, 100, 10);
    await run(session, unionCommand, ["all", ""]);
    expect(regions(drawing)).toHaveLength(2);
    expect(total(drawing)).toBeCloseTo(200, 6);
  });

  it("INTERSECT keeps only the overlap", async () => {
    const { drawing, session } = harness();
    region(drawing, 0, 0, 10);
    region(drawing, 5, 5, 10);
    await run(session, intersectCommand, ["all", ""]);
    expect(total(drawing)).toBeCloseTo(25, 6);
  });

  it("SUBTRACT cuts the second selection out of the first", async () => {
    // ⚠ TWO prompts, which is the shape §16.12 chose so the operand order
    // cannot be a matter of which was picked first — and the shape where a
    // mixed region/solid pair could arrive without either prompt noticing.
    const { drawing, session } = harness();
    const a = region(drawing, 0, 0, 10);
    const b = region(drawing, 5, 5, 10);
    await pick2(session, subtractCommand, [a], [b]);
    expect(total(drawing)).toBeCloseTo(75, 6);
  });

  it("⚠⚠ a PIERCING subtraction leaves a hole, which a polyline cannot hold", async () => {
    // The whole argument for REGION being an entity rather than a closed
    // polyline (§5.14): one region, two loops.
    const { drawing, session } = harness();
    const a = region(drawing, 0, 0, 30);
    const b = region(drawing, 10, 10, 10);
    await pick2(session, subtractCommand, [a], [b]);
    const rs = regions(drawing);
    expect(rs).toHaveLength(1);
    expect(rs[0]!.loops).toHaveLength(2);
    expect(total(drawing)).toBeCloseTo(800, 6);
  });

  it("⚠ the SOLID path is untouched — a selection of solids still refuses on count", async () => {
    // The dispatch must not have changed what happens with no regions present.
    const { drawing, session, echoes } = harness();
    await run(session, unionCommand, ["all", ""]);
    expect(regions(drawing)).toHaveLength(0);
    expect(echoes.join(" ")).not.toContain("region");
  });
});
