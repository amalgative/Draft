import { describe, expect, it } from "vitest";
import { lineCommand } from "./draw/line";
import { copyCommand } from "./modify/transformCommands";
import { CommandSession } from "./session";
import { stampForCommit } from "./stamp";
import { Drawing } from "../engine/scene/drawing";
import { BY_LAYER, makeLine, type Entity } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import type { CommandDef } from "./types";
import { currentPlotStyleCommand } from "./layer/currentStyleCommands";
import { registry } from "./registry";

/**
 * §11.6c's CURRENT PLOT STYLE — the conventional CPLOTSTYLE, added 2026-10-07 so the
 * quick bar's plot-style control has something to set with nothing selected.
 *
 * ⚠ Stamped in `stamp.ts` beside CECOLOR / CELTYPE / CELWEIGHT and on their
 * rules: ByLayer stamps NOTHING (absence is what means ByLayer on an entity),
 * an object with its own style keeps it, and a COPY takes nothing.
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

const lines = (d: Drawing): Entity[] => [...d.all()].filter((e) => e.type === "line");

describe("⛔ the current plot style reaches new geometry", () => {
  it("⛔ defaults to ByLayer, and a line drawn then carries NO field", async () => {
    const { drawing, session } = harness();
    expect(drawing.currentPlotStyle).toBe(BY_LAYER);
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    expect("plotStyle" in lines(drawing)[0], "ByLayer must be absence, not the word").toBe(false);
  });

  it("⛔ a current plot style is stamped onto the next thing drawn", async () => {
    const { drawing, session } = harness();
    drawing.currentPlotStyle = "Faint";
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    expect(lines(drawing)[0].plotStyle).toBe("Faint");
  });

  it("⚠ an object that already names its own style keeps it", () => {
    const d = new Drawing("d", "D");
    d.currentPlotStyle = "Faint";
    const own = { ...makeLine("x", pt(0, 0), pt(1, 0), d.activeLayer), plotStyle: "Heavy" };
    expect(stampForCommit(d, [own])[0].plotStyle).toBe("Heavy");
  });

  it("⚠ a PLACED object is new too, and takes it", () => {
    const d = new Drawing("d", "D");
    d.currentPlotStyle = "Faint";
    expect(stampForCommit(d, [makeLine("x", pt(0, 0), pt(1, 0), d.activeLayer)], "placed")[0].plotStyle).toBe("Faint");
  });

  /** ⛔ The 2026-10-06 ruling for colour, applied to the fourth property. */
  it("⛔ a COPY keeps its source's ByLayer — it takes nothing of the current state", async () => {
    const { drawing, session } = harness();
    const plain = makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer);
    drawing.add(plain);
    drawing.currentPlotStyle = "Faint";
    drawing.setSelection([plain.id]);
    await run(session, copyCommand, ["0,0", "0,20"]);
    const copies = lines(drawing).filter((e) => e.id !== plain.id);
    expect(copies).toHaveLength(1);
    expect(copies[0].plotStyle).toBeUndefined();
  });

  it("⚠ setting it to what it already is does not notify", () => {
    const d = new Drawing("d", "D");
    let n = 0;
    d.subscribe(() => n++);
    d.currentPlotStyle = BY_LAYER;
    expect(n).toBe(0);
    d.currentPlotStyle = "Faint";
    expect(n).toBe(1);
  });
});

/**
 * ⛔ CPLOTSTYLE — the typed door to the same state (requested 2026-10-07: add a
 * typed CPLOTSTYLE, as other CAD programs have).
 */
describe("⛔ CPLOTSTYLE sets the current plot style", () => {
  const withStyles = (d: Drawing) =>
    d.setPlotStyleTables([{ name: "Office", styles: [{ name: "Faint", screening: 30 }, { name: "Heavy" }] }]);

  it("⚠ is registered under the conventional name", () => {
    expect(registry.resolve("cplotstyle")?.id).toBe("style.cplotstyle");
    expect(currentPlotStyleCommand.aliases).toContain("cplotstyle");
  });

  it("⛔ takes a style a table holds — without case — in the TABLE's spelling, and the next line takes it", async () => {
    const { drawing, session, echoes } = harness();
    withStyles(drawing);
    await run(session, currentPlotStyleCommand, ["faint"]);
    expect(drawing.currentPlotStyle).toBe("Faint");
    expect(echoes.join("\n")).toMatch(/Faint, Heavy/);
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    expect(lines(drawing)[0].plotStyle).toBe("Faint");
  });

  it("⛔ ByLayer goes back to ByLayer", async () => {
    const { drawing, session } = harness();
    withStyles(drawing);
    drawing.currentPlotStyle = "Heavy";
    await run(session, currentPlotStyleCommand, ["bylayer"]);
    expect(drawing.currentPlotStyle).toBe(BY_LAYER);
  });

  it("⛔ REFUSES a name no table holds — a typo would fall through to the layer's silently", async () => {
    const { drawing, session, echoes } = harness();
    withStyles(drawing);
    await run(session, currentPlotStyleCommand, ["Fiant"]);
    expect(drawing.currentPlotStyle).toBe(BY_LAYER);
    expect(echoes.join("\n")).toMatch(/No plot style named "Fiant"/);
  });

  it("⚠ the CURRENT name is retypeable even when no table holds it", async () => {
    const { drawing, session, echoes } = harness();
    withStyles(drawing);
    drawing.currentPlotStyle = "Imported";
    await run(session, currentPlotStyleCommand, ["imported"]);
    expect(drawing.currentPlotStyle).toBe("Imported");
    // ⚠ The value alone cannot tell: a REFUSED answer leaves "Imported" in place
    //   too. Found by mutation — the refusal is what says it was not accepted.
    expect(echoes.join("\n")).not.toMatch(/No plot style named/);
  });

  it("⚠ with no named style it says how to get one, and still takes ByLayer", async () => {
    const { drawing, session, echoes } = harness();
    drawing.currentPlotStyle = "Gone";
    await run(session, currentPlotStyleCommand, ["ByLayer"]);
    expect(echoes.join("\n")).toMatch(/PLOTSTYLE New/);
    expect(drawing.currentPlotStyle).toBe(BY_LAYER);
  });
});
