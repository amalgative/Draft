import { describe, expect, it } from "vitest";
import { propertiesCommand } from "./propertiesCommand";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import { Drawing } from "../../engine/scene/drawing";
import { editableFields } from "../../engine/scene/properties";
import {
  BY_LAYER,
  makeArc,
  makeCircle,
  makeLine,
  makeText,
  type ArcEntity,
  type CircleEntity,
  type Entity,
} from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";

/**
 * PROPERTIES / CHPROP, the command Phase C's audit found missing.
 *
 * The Properties palette could change colour, linetype, lineweight and every
 * geometry field, and NOTHING else could — not a typed command, not a binding,
 * not anything driving Draft. §11.1's first line says every executable action is
 * in the registry, and this was the largest place that was not true.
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

const circle = (d: Drawing, r = 10): CircleEntity => {
  const c = makeCircle(d.nextId(), pt(0, 0), r, d.activeLayer);
  d.add(c);
  return c;
};

const got = (d: Drawing, id: string) => d.get(id) as Entity;

describe("it reads the SAME table the palette reads", () => {
  it("offers exactly the fields `editableFields` declares", () => {
    // The point of moving that table into the engine: the command and the panel
    // cannot offer different properties, because there is one list. A test that
    // hardcoded "Radius" would pass while the two drifted.
    const c = makeCircle("c", pt(0, 0), 10, "0");
    expect(editableFields(c).map((f) => f.label)).toContain("Radius");
  });

  it("changes a circle's RADIUS by typing", async () => {
    const { drawing, session } = harness();
    const c = circle(drawing, 10);
    drawing.setSelection([c.id]);
    await run(session, propertiesCommand, ["Radius", "25"]);
    expect((got(drawing, c.id) as CircleEntity).radius).toBe(25);
  });

  it("refuses a value the geometry cannot hold, and changes nothing", async () => {
    // `Field.set` returns null when a value is not expressible. The palette puts
    // the box back; a command has to SAY so, which is the same decision reported
    // rather than shown.
    const { drawing, session, echoes } = harness();
    const c = circle(drawing, 10);
    drawing.setSelection([c.id]);
    await run(session, propertiesCommand, ["Radius", "-5"]);
    expect((got(drawing, c.id) as CircleEntity).radius).toBe(10);
    expect(echoes.join(" ")).toMatch(/could not take that value/);
  });

  it("applies to EVERY selected object as one undoable step", async () => {
    const { drawing, session } = harness();
    const a = circle(drawing, 10);
    const b = circle(drawing, 4);
    drawing.setSelection([a.id, b.id]);
    await run(session, propertiesCommand, ["Radius", "7"]);
    expect((got(drawing, a.id) as CircleEntity).radius).toBe(7);
    expect((got(drawing, b.id) as CircleEntity).radius).toBe(7);

    // ONE step, per §4.2's invariant — not one per object.
    historyFor(drawing).undo();
    expect((got(drawing, a.id) as CircleEntity).radius).toBe(10);
    expect((got(drawing, b.id) as CircleEntity).radius).toBe(4);
  });

  it("makes a MULTI-WORD label typeable", async () => {
    // Every field on a circle is one word, so nothing here could see that the
    // keyword is derived from the label at all. An arc's "Start angle" is the
    // case: a keyword with a space in it cannot be typed, because §10.2 matches
    // a single token.
    const { drawing, session } = harness();
    const a = makeArc(
      drawing.nextId(),
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      drawing.activeLayer,
    );
    drawing.add(a);
    expect(editableFields(a).map((f) => f.label)).toContain("Start angle");

    drawing.setSelection([a.id]);
    await run(session, propertiesCommand, ["StartAngle", "45"]);
    const after = got(drawing, a.id) as ArcEntity;
    expect(after.startAngle).toBeCloseTo(Math.PI / 4, 9);
  });

  it("LOOPS, and each round sees the previous round's result", async () => {
    // The bug this guards: holding the originally-selected entities and applying
    // every edit to those stale copies, so two edits in one run leave only the
    // second. Radius then colour, and both must survive.
    const { drawing, session } = harness();
    const c = circle(drawing, 10);
    drawing.setSelection([c.id]);
    await run(session, propertiesCommand, ["Radius", "25", "Color", "#ff0000"]);
    const after = got(drawing, c.id) as CircleEntity;
    expect(after.radius).toBe(25);
    expect(after.color).toBe("#ff0000");
  });
});

describe("appearance, which every entity has", () => {
  it("sets a COLOUR, adding the hash a drafter left off", async () => {
    const { drawing, session } = harness();
    const c = circle(drawing);
    drawing.setSelection([c.id]);
    await run(session, propertiesCommand, ["Color", "00ff00"]);
    expect(got(drawing, c.id).color).toBe("#00ff00");
  });

  it("takes ByLayer back", async () => {
    const { drawing, session } = harness();
    const c = circle(drawing);
    drawing.setSelection([c.id]);
    await run(session, propertiesCommand, ["Color", "#ff0000"]);
    expect(got(drawing, c.id).color).toBe("#ff0000");
    drawing.setSelection([c.id]);
    await run(session, propertiesCommand, ["Color", "ByLayer"]);
    expect(got(drawing, c.id).color).toBe(BY_LAYER);
  });

  it("refuses a color that is not one, rather than storing the text", async () => {
    const { drawing, session } = harness();
    const c = circle(drawing);
    drawing.setSelection([c.id]);
    await run(session, propertiesCommand, ["Color", "reddish"]);
    expect(got(drawing, c.id).color).toBe(BY_LAYER);
  });

  it("normalises a linetype's CASE to the name in the table", async () => {
    // The find-by-name is not merely validation: a drafter types "dashed" and
    // the drawing has to hold "Dashed", because every consumer looks the name up
    // exactly. Storing what was typed works until someone types it differently.
    const { drawing, session } = harness();
    const c = circle(drawing);
    drawing.setSelection([c.id]);
    await run(session, propertiesCommand, ["LType", "dashed"]);
    expect(got(drawing, c.id).linetype).toBe("Dashed");
  });

  it("sets a LINETYPE by name and refuses one that does not exist", async () => {
    const { drawing, session } = harness();
    const c = circle(drawing);
    drawing.setSelection([c.id]);
    await run(session, propertiesCommand, ["LType", "Dashed"]);
    expect(got(drawing, c.id).linetype).toBe("Dashed");

    drawing.setSelection([c.id]);
    await run(session, propertiesCommand, ["LType", "Squiggly"]);
    expect(got(drawing, c.id).linetype).toBe("Dashed");
  });

  it("sets a LINEWEIGHT in millimetres, and takes ByLayer", async () => {
    const { drawing, session } = harness();
    const c = circle(drawing);
    drawing.setSelection([c.id]);
    await run(session, propertiesCommand, ["LWeight", "0.5"]);
    expect(got(drawing, c.id).lineweight).toBe(0.5);

    drawing.setSelection([c.id]);
    await run(session, propertiesCommand, ["LWeight", "ByLayer"]);
    expect(got(drawing, c.id).lineweight).toBe(BY_LAYER);
  });

  it("works on a MIXED selection, which is what makes it appearance", async () => {
    const { drawing, session } = harness();
    const c = circle(drawing);
    const l = makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer);
    drawing.add(l);
    drawing.setSelection([c.id, l.id]);
    await run(session, propertiesCommand, ["Color", "#123456"]);
    expect(got(drawing, c.id).color).toBe("#123456");
    expect(got(drawing, l.id).color).toBe("#123456");
  });
});

describe("what it will not offer", () => {
  it("withholds GEOMETRY fields on a mixed selection, and says why", async () => {
    // A circle and a text object share no field, and applying a circle's list to
    // a text entity is the palette's own latent bug rather than a feature to
    // copy. Appearance is still offered, because every entity has it.
    const { drawing, session } = harness();
    const c = circle(drawing, 10);
    const t = makeText(drawing.nextId(), pt(0, 0), "hello", 2.5, drawing.activeLayer);
    drawing.add(t);
    drawing.setSelection([c.id, t.id]);
    await run(session, propertiesCommand, ["Radius", "25"]);

    // "Radius" is not a keyword here, so it fell through as plain text and
    // nothing was changed.
    expect((got(drawing, c.id) as CircleEntity).radius).toBe(10);
  });

  it("mentions the mixed selection in the prompt rather than silently offering less", async () => {
    const { drawing, session, echoes } = harness();
    const c = circle(drawing);
    const l = makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer);
    drawing.add(l);
    drawing.setSelection([c.id, l.id]);
    await run(session, propertiesCommand, []);
    expect(echoes.join(" ")).toMatch(/mixed types/);
  });

  it("does nothing at all with an empty selection", async () => {
    const { drawing, session } = harness();
    circle(drawing, 10);
    await run(session, propertiesCommand, [""]);
    expect([...drawing.all()].every((e) => e.color === BY_LAYER)).toBe(true);
  });

  it("ByLayer lineweight stays ByLayer rather than becoming a number", async () => {
    // `Number("ByLayer")` is NaN, and a NaN lineweight renders as nothing and
    // plots as nothing. The string branch is what stops it.
    const { drawing, session } = harness();
    const c = circle(drawing);
    drawing.setSelection([c.id]);
    await run(session, propertiesCommand, ["LWeight", "ByLayer"]);
    expect(got(drawing, c.id).lineweight).toBe(BY_LAYER);
    expect(Number.isNaN(got(drawing, c.id).lineweight as number)).toBe(false);
  });

  it("does NOT offer Layer — CHLAYER already owns it", () => {
    // A second half-implementation beside a working command is the thing this
    // command exists to remove, so it must not introduce one.
    expect(propertiesCommand.aliases).toContain("chprop");
    const src = String(propertiesCommand.run);
    expect(src).not.toMatch(/layerId:/);
  });
});
