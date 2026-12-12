import { describe, expect, it } from "vitest";
import { historyFor } from "../../engine/commands/historyFor";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type Entity, type HatchEntity } from "../../engine/scene/entity";
import { makeHatchFields } from "../../engine/scene/hatch";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { describeHatch, hasPattern, optionsFor } from "./hatchEditCommand";
import { editableFields, fieldNamed } from "../../engine/scene/properties";

/**
 * HATCHEDIT — §7.6's "**Origin and scale** are user-editable and trigger
 * recalculation", which had no way to be true.
 *
 * The tests worth having are about REACHABILITY as much as arithmetic:
 * `patternOrigin` and `patternAngle` were written by nothing in the whole app,
 * so "the command can set it at all" is the assertion that would have failed
 * yesterday. The rest is the loop's own contract — one undoable step, options
 * that follow the pattern, and a solid fill not being offered three settings
 * that do nothing to it.
 */
const SQUARE = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

function hatch(opts: Parameters<typeof makeHatchFields>[2] = {}): HatchEntity {
  return {
    id: "h1",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeHatchFields([], [SQUARE], { patternName: "ANSI31", ...opts }),
  };
}

/** Drive the command with typed answers and hand back the drawing and the log. */
async function run(entities: Entity[], answers: string[]): Promise<{ d: Drawing; log: string[] }> {
  const d = new Drawing("d", "D");
  for (const e of entities) d.add(e);
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  void session.run(registry.get("annotate.hatchedit")!);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  for (const a of answers) {
    session.submitText(a);
    for (let i = 0; i < 6; i++) await Promise.resolve();
  }
  session.cancel();
  return { d, log };
}

const only = (d: Drawing) => [...d.all()][0] as HatchEntity;

// ⚠ No shared stack to clear: undo is per drawing and each case builds its own.

describe("what it will edit", () => {
  it("refuses a non-hatch BY NAME, since the boundary sits under the fill", () => {
    // Picking the boundary instead of the fill is the ordinary way to miss —
    // the two overlap exactly where a drafter aims.
    return run([makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0 }, "0")], ["5,0"]).then(({ log }) => {
      expect(log.join(" ")).toMatch(// ⚠ Reworded 2026-08-26: the entity type is a PARENTHETICAL now, because
      // French needs *un solide* but *une polyligne* and no article fits both.
      /That is not a hatch \(line\)/);
    });
  });

  it("says when there is nothing there at all", async () => {
    const { log } = await run([hatch()], ["50,50"]);
    expect(log.join(" ")).toMatch(/Nothing at that point/);
  });
});

describe("the fields that nothing could previously write", () => {
  it("sets the pattern ORIGIN — read everywhere, written by NOTHING until now", async () => {
    // `patternOrigin` was consumed by the renderer, the plot, the DXF writer and
    // every transform, and no command or panel could give it a value. A hatch
    // could acquire an origin by being MOVED and never by being told one.
    const { d } = await run([hatch()], ["5,5", "Origin", "2,3", ""]);
    expect(only(d).patternOrigin).toEqual({ x: 2, y: 3 });
  });

  it("sets the pattern ANGLE, in radians, from a typed number of DEGREES", async () => {
    const { d } = await run([hatch()], ["5,5", "Angle", "45", ""]);
    expect(only(d).patternAngle).toBeCloseTo(Math.PI / 4, 12);
  });

  it("sets the SCALE, which HATCH could ask for once and never again", async () => {
    const { d } = await run([hatch({ patternScale: 1 })], ["5,5", "Scale", "2.5", ""]);
    expect(only(d).patternScale).toBe(2.5);
  });

  it("refuses a scale of zero rather than committing a pattern with no spacing", async () => {
    const { d } = await run([hatch({ patternScale: 1 })], ["5,5", "Scale", "0", "3", ""]);
    expect(only(d).patternScale).toBe(3);
  });

  it("changes the PATTERN, and the island mode", async () => {
    const { d } = await run([hatch()], ["5,5", "Pattern", "ANSI37", "Island", "Outer", ""]);
    expect(only(d).patternName).toBe("ANSI37");
    expect(only(d).islandMode).toBe("outer");
  });
});

describe("the loop's own contract", () => {
  it("is ONE undoable step however many fields changed", async () => {
    // ARRAYEDIT's rule, for ARRAYEDIT's reason: a drafter adjusting a fill
    // usually adjusts more than one thing, and an undo per field makes backing
    // out of the whole edit a fiddle.
    const { d } = await run([hatch()], ["5,5", "Scale", "4", "Angle", "30", ""]);
    expect(historyFor(d).entries().map((e) => e.label)).toEqual(["Edit hatch"]);

    historyFor(d).undo();
    expect(only(d).patternScale).toBe(1);
    expect(only(d).patternAngle).toBe(0);
  });

  it("commits NOTHING when the drafter changes nothing", async () => {
    const { d } = await run([hatch()], ["5,5", ""]);
    expect(historyFor(d).entries()).toHaveLength(0);
    expect(only(d).patternScale).toBe(1);
  });

  it("RETURNS TO THE OPTIONS when one is backed out of, rather than ending", async () => {
    // ⚠ The backed-out option has to come FIRST. A mutation survived the version
    // of this test that escaped the LAST option: with nothing after it, ending
    // the loop and returning to it commit exactly the same drawing, so the
    // fixture could not tell `continue` from `break` — the symmetric-fixture
    // shape again, in the one place the whole loop lives or dies.
    const { d } = await run([hatch()], ["5,5", "Origin", "", "Scale", "4", ""]);
    expect(only(d).patternScale).toBe(4);
    expect(only(d).patternOrigin).toEqual({ x: 0, y: 0 });
  });
});

describe("what a SOLID fill is offered", () => {
  it("has no line families, so scale, angle and origin are not offered", () => {
    // Three prompts that changed nothing on screen would read as broken. HATCH
    // makes the same distinction when it decides whether to ask for a scale.
    expect(hasPattern(hatch({ patternName: "SOLID" }))).toBe(false);
    expect(optionsFor(hatch({ patternName: "SOLID" }))).toEqual(["Pattern", "Island"]);
    expect(optionsFor(hatch())).toEqual(["Pattern", "Scale", "Angle", "Origin", "Island"]);
  });

  it("GROWS the option list the moment its pattern gains lines", async () => {
    // Why the options are recomputed each pass instead of once: changing the
    // pattern changes what there is to change, mid-loop.
    const { d } = await run(
      [hatch({ patternName: "SOLID" })],
      ["5,5", "Pattern", "ANSI31", "Scale", "2", ""],
    );
    expect(only(d).patternName).toBe("ANSI31");
    expect(only(d).patternScale).toBe(2);
  });

  it("describes itself without the three it does not have", () => {
    expect(describeHatch(hatch({ patternName: "SOLID" }))).toBe("SOLID, normal islands");
    expect(describeHatch(hatch())).toBe(
      "ANSI31, scale 1, angle 0°, origin 0,0, normal islands",
    );
  });
});

describe("the Properties palette rows, which the stale note was pointing at", () => {
  it("offers every field HATCHEDIT does, and NOT the boundary", () => {
    // §7.6's note said these would land "until the Properties palette exists".
    // It exists — and once `Field` grew past numbers, the pattern and the island
    // mode could come too, so the two surfaces now offer the same five things.
    expect(editableFields(hatch()).map((f) => f.label)).toEqual([
      "Pattern",
      "Islands",
      "Pattern scale",
      "Pattern angle",
      "Origin X",
      "Origin Y",
    ]);
  });

  it("offers a SOLID fill the two rows that still mean something", () => {
    // Scale, angle and origin position line families and a solid fill has none.
    // The PATTERN row stays, because it is the one that turns a solid fill back
    // into a hatched one — behind the same guard, a drafter could reach a solid
    // fill and never leave it.
    expect(editableFields(hatch({ patternName: "SOLID" })).map((f) => f.label)).toEqual([
      "Pattern",
      "Islands",
    ]);
  });

  it("reads and writes the angle row in DEGREES, as every other angle row does", () => {
    const angle = fieldNamed(hatch(), "Pattern angle", "number");
    expect(angle.get(hatch({ patternAngle: Math.PI / 2 }))).toBeCloseTo(90, 9);
    const next = angle.set(hatch(), 45) as HatchEntity;
    expect(next.patternAngle).toBeCloseTo(Math.PI / 4, 12);
  });

  it("REFUSES a scale that is not expressible rather than committing it", () => {
    const scale = fieldNamed(hatch(), "Pattern scale", "number");
    expect(scale.set(hatch(), 0)).toBeNull();
    expect(scale.set(hatch(), -1)).toBeNull();
    expect((scale.set(hatch(), 2) as HatchEntity).patternScale).toBe(2);
  });

  it("offers the PATTERN as a named set, and refuses one that is not in it", () => {
    const pattern = fieldNamed(hatch(), "Pattern", "choice");
    expect(pattern.options.map((o) => o.value)).toContain("SOLID");
    expect((pattern.set(hatch(), "ANSI37") as HatchEntity).patternName).toBe("ANSI37");
    // The list IS the whole of what the property may be. A name outside it would
    // render as nothing at all, which is worse than a refusal.
    expect(pattern.set(hatch(), "BRICKWORK")).toBeNull();
  });

  it("shows the ISLAND mode in the drafter's word, and stores the key", () => {
    // §7.6 stores `"normal"` and a drafter says `Normal`. A row that showed the
    // stored form would be the file format leaking into the palette.
    const islands = fieldNamed(hatch(), "Islands", "choice");
    expect(islands.get(hatch())).toBe("normal");
    expect(islands.options.find((o) => o.value === "normal")?.label).toBe("Normal");
    expect((islands.set(hatch(), "outer") as HatchEntity).islandMode).toBe("outer");
  });
});
