import { describe, expect, it } from "vitest";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { rotatedAboutX, WORLD_UCS, type Ucs } from "../engine/scene/ucs";
import { trimCommand } from "./modify/trimCommands";
import { pressPullCommand } from "./draw3d/pressPullCommand";
import { pt } from "../engine/geometry/vec";
import type { CommandDef } from "./types";

/**
 * Picking on a TILTED construction plane (`plan.md` 4.10(b)).
 *
 * ⚠⚠ **The defect these remove was a REFUSAL that cost more than the bug.**
 * `getPoint` returns construction-plane coordinates and `Drawing.pick` queries
 * the plan; on the world plane those are the same numbers, so every pick-based
 * command was written as though they always are. The old answer was to refuse
 * the whole command while the plane was tilted — which made TRIM, FILLET and
 * DIVIDE unusable on a tilted plane **even when every operand was on that very
 * plane**, which is the ordinary case.
 *
 * ⚠ **A 60° roof, not a wall.** A wall is edge-on to the plan, so §16.3 refuses
 * every point pick in it and no test of picking can run on one at all.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));
const roof = (): Ucs => rotatedAboutX(WORLD_UCS, Math.PI / 3);

function harness(ucs: Ucs) {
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

describe("§16.1 picking while the plane is tilted", () => {
  /**
   * ⚠⚠ **This asserted the ABSENCE of a refusal message and two mutants walked
   * straight through it.** Restoring the blanket refusal did not fail it, and
   * neither did deleting the coordinate conversion the whole fix consists of —
   * because "no error was echoed" is true of a command that did nothing at all.
   *
   * An assertion about a string not appearing is the weakest kind there is. The
   * question is whether TRIM CUT something, so that is what is asked.
   */
  it("⚠⚠ TRIM actually cuts on a tilted plane, where it used to refuse", async () => {
    const { drawing, session } = harness(roof());
    // Two crossing lines drawn ON the roof, so everything is coplanar with the
    // UCS — the case the blanket refusal was costing.
    const normal = { x: 0, y: -Math.sin(Math.PI / 3), z: Math.cos(Math.PI / 3) };
    drawing.add({ ...makeLine("A", pt(0, 5), pt(20, 5), drawing.activeLayer), normal });
    drawing.add({ ...makeLine("B", pt(10, 0), pt(10, 20), drawing.activeLayer), normal });
    const before = [...drawing.all()].find((e) => e.id === "A");
    expect(before!.type === "line" && before!.b.x).toBe(20);

    // ⚠ Quick mode (§6.8): every visible entity is an implicit cutting edge, so
    // the FIRST prompt is already "select object to trim" and the click says
    // which part goes. A leading Enter ends the loop instead — which made an
    // earlier draft of this test pass while trimming nothing, in the plan case
    // too. 12,5 is the stub beyond the crossing.
    await run(session, trimCommand, ["12,5"]);

    const after = [...drawing.all()].find((e) => e.id === "A");
    expect(after, "A was erased rather than trimmed").toBeDefined();
    expect(
      after!.type === "line" && after!.b.x,
      "TRIM did not cut — the pick found nothing where the click was",
    ).toBeCloseTo(10, 6);
  });

  it("⚠⚠ PRESSPULL DOES still refuse — the difference is the SEARCH", async () => {
    // The control, and it is the finding rather than an omission. TRIM picks an
    // ENTITY, so converting the click to plan coordinates is enough. PRESSPULL
    // asks §7.6's arrangement for the bounded AREA a point falls inside, and
    // that arrangement is built from entity coordinates — so correcting the pick
    // alone would turn a refusal into a WRONG ANSWER.
    const { session, echoes } = harness(roof());
    await run(session, pressPullCommand, ["5,5", "3"]);
    expect(echoes.join(" ")).toMatch(/tilted/);
  });

  it("⚠ the untilted case is untouched", async () => {
    const { drawing, session, echoes } = harness(WORLD_UCS);
    drawing.add(makeLine("A", pt(0, 5), pt(20, 5), drawing.activeLayer));
    drawing.add(makeLine("B", pt(10, 0), pt(10, 20), drawing.activeLayer));
    await run(session, trimCommand, ["12,5"]);
    expect(echoes.join(" ")).not.toMatch(/tilted/i);
    // The same positive assertion as the tilted case, so "it cut" is proved on
    // the path that always worked as well as on the one that did not.
    const after = [...drawing.all()].find((e) => e.id === "A");
    expect(after!.type === "line" && after!.b.x).toBeCloseTo(10, 6);
  });
});
