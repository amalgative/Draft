import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, makeText, type Entity } from "../../engine/scene/entity";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { effectivePlotStyle, applyPlotStyle } from "../../engine/scene/plotStyle";
import { defaultLayers } from "../../engine/scene/layer";

/**
 * §13.1b's PER-ENTITY plot style — "the override that severs a single object
 * from its layer's plot style, exactly as §7.1 does for colour".
 *
 * ⚠ **The resolution for this was built AND TESTED before the field existed.**
 * `effectivePlotStyle(table, layerStyleName, entityStyleName)` has taken three
 * arguments since plot styles landed and `plotStyle.test.ts` already asserted
 * that the entity's wins — while the only caller passed two, because no entity
 * could carry a name. The eighth mechanism found built and unreachable, and the
 * first where a passing test described behaviour no drafter could reach.
 *
 * §13.1b recorded the feature as blocked on the Properties palette. It was not:
 * what it needed was a field on `EntityBase`, one argument at one call site, and
 * a surface to type into.
 */
const TABLE = {
  name: "Issue",
  default: { name: "Default", color: "#000000" },
  styles: [
    { name: "Heavy", lineweight: 0.7 },
    { name: "Faint", screening: 40 },
  ],
};

function furnished(): Drawing {
  const d = new Drawing("d", "D");
  d.setLayers([
    ...defaultLayers(),
    { ...defaultLayers()[0], id: "A-WALL", name: "A-WALL", plotStyle: "Heavy" },
  ]);
  d.setPlotStyleTables([TABLE]);
  return d;
}

/** Drive PROPERTIES over a selection and hand back the drawing and the log. */
async function run(entities: Entity[], answers: string[]): Promise<{ d: Drawing; log: string[] }> {
  const d = furnished();
  for (const e of entities) d.add(e);
  d.setSelection(entities.map((e) => e.id));
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  void session.run(registry.get("modify.properties")!);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  for (const a of answers) {
    session.submitText(a);
    for (let i = 0; i < 6; i++) await Promise.resolve();
  }
  session.cancel();
  return { d, log };
}

const line = (id = "l1", layerId = "A-WALL") =>
  makeLine(id, { x: 0, y: 0 }, { x: 10, y: 0 }, layerId);

const styleOf = (e: Entity) => (e as { plotStyle?: string }).plotStyle;

describe("the resolution order §13.1b specifies", () => {
  it("prefers the ENTITY's style over its layer's", () => {
    // Already true of the function, already asserted — and unreachable, because
    // nothing could produce the third argument. This asserts it again from the
    // shape the drawing now actually has.
    expect(effectivePlotStyle(TABLE, "Heavy", "Faint")?.name).toBe("Faint");
  });

  it("falls back to the LAYER's when the entity has none", () => {
    expect(effectivePlotStyle(TABLE, "Heavy", undefined)?.name).toBe("Heavy");
  });

  it("falls back to the layer's when the entity names a style the TABLE lacks", () => {
    // A sheet whose table has no "Faint" is a legitimate arrangement — the same
    // drawing issues through more than one table — so an unresolvable name has
    // to defer rather than plot as nothing. `findPlotStyle` already treated a
    // LAYER's unknown name this way; the entity's follows it.
    expect(effectivePlotStyle(TABLE, "Heavy", "NoSuchStyle")?.name).toBe("Heavy");
  });

  it("changes what is PLOTTED, which is the whole point", () => {
    const look = { color: "#ff0000", lineweight: 0.25, linetype: undefined as never, transparency: 0 };
    const asLayer = applyPlotStyle(look, effectivePlotStyle(TABLE, "Heavy"));
    const asEntity = applyPlotStyle(look, effectivePlotStyle(TABLE, "Heavy", "Faint"));
    // Heavy sets a lineweight; Faint screens the colour and leaves weight alone.
    expect(asLayer?.lineweight).toBe(0.7);
    expect(asEntity?.lineweight).toBe(0.25);
    expect(asEntity?.color).not.toBe("#ff0000");
  });
});

describe("assigning one through PROPERTIES", () => {
  it("sets a style on the selected object", async () => {
    const { d } = await run([line()], ["PStyle", "Faint"]);
    expect(styleOf([...d.all()][0])).toBe("Faint");
  });

  it("applies to a MIXED selection, because a plot style is APPEARANCE", async () => {
    // Geometry is offered only for a homogeneous selection; appearance always
    // is. §13.1b says this works "exactly as §7.1 does for colour", and colour
    // does not care what the objects are.
    const { d } = await run(
      [line("l1"), makeText("t1", { x: 0, y: 0 }, "A", 2.5, "0")],
      ["PStyle", "Heavy"],
    );
    expect([...d.all()].map(styleOf)).toEqual(["Heavy", "Heavy"]);
  });

  it("REMOVES the field for ByLayer rather than storing the word", async () => {
    // Absence is what `EntityBase.plotStyle` says means ByLayer, so a drawing
    // that has overridden and un-overridden reads identically to one that never
    // did. `toEqual` cannot see this — it treats a key set to undefined as
    // absent — so the assertion is on the KEYS.
    const { d } = await run([line()], ["PStyle", "Faint", "PStyle", "ByLayer"]);
    const e = [...d.all()][0] as unknown as Record<string, unknown>;
    expect("plotStyle" in e && e.plotStyle !== undefined).toBe(false);
  });

  it("refuses a name no table defines, rather than storing a dead reference", async () => {
    const { d, log } = await run([line()], ["PStyle", "Bogus", "Faint"]);
    expect(log.join(" ")).toMatch(/No plot style named "Bogus"/);
    expect(styleOf([...d.all()][0])).toBe("Faint");
  });

  it("OPENS WITH THE CURRENT VALUE, so Enter does not silently reset it", async () => {
    // ⚠ Found by driving. Every appearance prompt in this command opened
    // `<ByLayer>` whatever the objects were, so pressing Enter on an object
    // already set to a style cleared it — the same shape as a prompt promising
    // "Enter to close" when Enter cancels.
    const d = furnished();
    const e = { ...line(), plotStyle: "Faint" } as Entity;
    d.add(e);
    d.setSelection([e.id]);
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    void session.run(registry.get("modify.properties")!);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    session.submitText("PStyle");
    for (let i = 0; i < 6; i++) await Promise.resolve();
    const prompt = session.prompt;
    session.cancel();
    expect(prompt).toContain("<Faint>");
  });

  it("opens with ByLayer when the selection DISAGREES, having no shared value", async () => {
    const d = furnished();
    const a = { ...line("l1"), plotStyle: "Faint" } as Entity;
    const b = { ...line("l2"), plotStyle: "Heavy" } as Entity;
    d.add(a);
    d.add(b);
    d.setSelection([a.id, b.id]);
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    void session.run(registry.get("modify.properties")!);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    session.submitText("PStyle");
    for (let i = 0; i < 6; i++) await Promise.resolve();
    const prompt = session.prompt;
    session.cancel();
    // At least it is the value that means "stop overriding" rather than one of
    // the two the drafter can see.
    expect(prompt).toContain("<ByLayer>");
  });

  it("says so when the drawing has NO tables, rather than offering nothing", async () => {
    const d = new Drawing("d", "D");
    const e = line("l1", "0");
    d.add(e);
    d.setSelection([e.id]);
    const log: string[] = [];
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (t) => log.push(t),
    });
    void session.run(registry.get("modify.properties")!);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    session.submitText("PStyle");
    for (let i = 0; i < 6; i++) await Promise.resolve();
    session.cancel();
    expect(log.join(" ")).toMatch(/no plot style tables/i);
  });
});

describe("what a drawing that never overrides one carries", () => {
  it("is NO field, on an entity made any way", () => {
    const plain = line() as unknown as Record<string, unknown>;
    expect("plotStyle" in plain).toBe(false);
    const t = makeText("t", { x: 0, y: 0 }, "A", 2.5, "0") as unknown as Record<string, unknown>;
    expect("plotStyle" in t).toBe(false);
  });
});
