import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeViewportFields, PAPER_SIZES } from "../../engine/scene/layout";
import { DEFAULT_APPEARANCE, makeLine, type ViewportEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { mviewCommand } from "./layoutCommands";
import { historyFor } from "../../engine/commands/historyFor";

/**
 * §9's MVIEW On/Off — a viewport that is off draws its border and no model.
 *
 * ⚠ **`on` WAS A ONE-WAY DOOR**: written once by `makeViewportFields` and mutated
 * by nothing, so the state §9 specifies was reachable only through a hand-edited
 * or imported file. The twelfth such field found in this project, and found by
 * DRIVING §13.1a's plot report — whose warning named `MVIEW On` as the way back
 * before there was one.
 */

function harness() {
  const drawing = new Drawing("d1", "D");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  const layout = drawing.addLayout("Sheet1", PAPER_SIZES["ARCH-D"].size);
  drawing.setActiveSpace(layout.id);
  return { drawing, session, log, layout };
}

function addVp(drawing: Drawing, id: string, at: { x: number; y: number }, on = true) {
  const vp: ViewportEntity = {
    id,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(at, 8, 6, { target: pt(0, 0), scale: 1 }),
    on,
  };
  drawing.add(vp);
  return vp;
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(session: CommandSession, script: string[]) {
  const running = session.run(mviewCommand);
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
  session.cancel();
  await running;
}

const isOn = (d: Drawing, id: string) => (d.get(id) as ViewportEntity | undefined)?.on;

describe("MVIEW Off / On", () => {
  it("turns a viewport OFF — a field nothing could change before", async () => {
    const { drawing, session } = harness();
    addVp(drawing, "v", pt(10, 8));
    drawing.setSelection(["v"]);
    await run(session, ["OFF"]);
    expect(isOn(drawing, "v")).toBe(false);
  });

  it("turns it back ON", async () => {
    const { drawing, session } = harness();
    addVp(drawing, "v", pt(10, 8), false);
    drawing.setSelection(["v"]);
    await run(session, ["ON"]);
    expect(isOn(drawing, "v")).toBe(true);
  });

  it("⚠ is EXPLICIT, not a toggle: a MIXED selection all ends up the same", async () => {
    // The reason this differs from `VPLOCK`, which reads the FIRST viewport and
    // applies its inverse to every one — so a mixed selection gets an answer that
    // depends on pick order and stays mixed. "Off" means off however many were
    // already off. A fixture with two viewports in the SAME state could not tell
    // the two designs apart.
    const { drawing, session } = harness();
    addVp(drawing, "a", pt(10, 8), true);
    addVp(drawing, "b", pt(20, 8), false);
    drawing.setSelection(["a", "b"]);
    await run(session, ["OFF"]);
    expect([isOn(drawing, "a"), isOn(drawing, "b")]).toEqual([false, false]);
  });

  it("reports the ones that CHANGED apart from the ones already there", async () => {
    // ⚠ "2 viewports turned off" when one was already off is a false statement
    // about the drafter's own drawing — the recurring lesson of this project.
    const { drawing, session, log } = harness();
    addVp(drawing, "a", pt(10, 8), true);
    addVp(drawing, "b", pt(20, 8), false);
    drawing.setSelection(["a", "b"]);
    await run(session, ["OFF"]);
    // ⚠ Reworded 2026-08-26: `viewport(s)` was the parenthesised-`s` dodge,
    // which does not survive translation, and the count and the tail were
    // one sentence a plural rule cannot reach. Two sentences now, each
    // through `tPlural`. **The CLAIM is unchanged** — that is the point of
    // the case: the ones that changed are reported apart from the ones
    // already in that state.
    expect(log.join("\n")).toMatch(/1 viewport turned off\. 1 was already off\./);
  });

  it("says nothing changed when nothing would, and reports NO count", async () => {
    // ⚠ The first version asserted only /Already on/i — which the FALLTHROUGH
    // also satisfies, because that path ends "0 viewport(s) turned on, 1 already
    // on." A mutation deleting the early return survived on it. **When a test
    // asserts a phrase, ask what else contains that phrase**; the claim here is
    // that no count of changed viewports is reported at all.
    const { drawing, session, log } = harness();
    addVp(drawing, "v", pt(10, 8), true);
    drawing.setSelection(["v"]);
    await run(session, ["ON"]);
    const said = log.join("\n");
    expect(said).toMatch(/Already on — 1 viewport unchanged\./);
    expect(said).not.toMatch(/turned on/);
  });

  it("is ONE undoable step for the whole selection", async () => {
    const { drawing, session } = harness();
    addVp(drawing, "a", pt(10, 8));
    addVp(drawing, "b", pt(20, 8));
    drawing.setSelection(["a", "b"]);
    await run(session, ["OFF"]);
    expect([isOn(drawing, "a"), isOn(drawing, "b")]).toEqual([false, false]);
    historyFor(drawing).undo();
    expect([isOn(drawing, "a"), isOn(drawing, "b")]).toEqual([true, true]);
  });

  it("refuses a selection that holds no viewport, and says so", async () => {
    // ⚠ A LINE on the sheet, not an empty selection: an empty one returns
    // silently (nothing was asked for), and only a selection with something
    // wrong in it reaches the refusal. The first version of this test selected
    // nothing and passed against a command that said nothing.
    const { drawing, session, log, layout } = harness();
    layout.space.put(makeLine("l", pt(1, 1), pt(5, 5), "0"));
    drawing.setSelection(["l"]);
    await run(session, ["OFF"]);
    expect(log.join("\n")).toMatch(/Nothing in that selection is a viewport/i);
  });

  it("still DRAWS a viewport when given two corners — the keywords did not eat it", async () => {
    // ⚠ The vacuity guard for the whole feature: MVIEW's first prompt grew two
    // keywords, and a command whose ordinary path stopped working would be a
    // far worse defect than the one this closes.
    const { layout, session } = harness();
    await run(session, ["2,2", "20,14"]);
    const made = [...layout.space.all()].filter((e) => e.type === "viewport");
    expect(made).toHaveLength(1);
    expect(made[0].type === "viewport" && made[0].on).toBe(true);
  });
});
