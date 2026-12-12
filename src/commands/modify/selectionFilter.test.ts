import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeCircle, makeLine, type Entity } from "../../engine/scene/entity";
import { defaultLayers } from "../../engine/scene/layer";
import {
  EMPTY_FILTER,
  describeFilter,
  filterIsEmpty,
  passesFilter,
  presentValues,
  pruneFilter,
} from "../../engine/scene/selectionFilter";
import { CommandSession } from "../session";
import { registry } from "../registry";

/**
 * §3.3's adjustable selection criteria — the Selection filter.
 *
 * ⚠ **This section was SPECIFIED before it was built**, because §11.4's panel
 * inventory had promised "§3.3's exclusions, made visible and adjustable" and
 * §3.3's exclusions are RULES with nothing adjustable in them. A panel that
 * invented its own criteria is exactly how the two would have disagreed.
 *
 * The tests worth having are the ones about what a filter is NOT: not a change
 * to the drawing, not a change to the selection already made, and not a fourth
 * clause inside `selectable` — a filter excluding circles must not stop TRIM
 * cutting against one.
 */
function furnished(): Drawing {
  const d = new Drawing("d", "D");
  d.setLayers([
    ...defaultLayers(),
    { ...defaultLayers()[0], id: "A-WALL", name: "A-WALL" },
  ]);
  d.add(makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0 }, "0"));
  d.add({ ...makeLine("l2", { x: 0, y: 5 }, { x: 10, y: 5 }, "A-WALL"), color: "#ff0000" });
  d.add(makeCircle("c1", { x: 5, y: 5 }, 2, "A-WALL"));
  return d;
}

const ids = (d: Drawing) => [...d.selected].sort();

async function run(d: Drawing, answers: string[]): Promise<string[]> {
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  void session.run(registry.get("modify.filter")!);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  for (const a of answers) {
    session.submitText(a);
    for (let i = 0; i < 6; i++) await Promise.resolve();
  }
  session.cancel();
  return log;
}

describe("what a filter admits", () => {
  const line = makeLine("x", { x: 0, y: 0 }, { x: 1, y: 0 }, "A-WALL");

  it("admits everything when it is empty", () => {
    // ⚠ The OPPOSITE of §3.4's QSELECT, where naming nothing selects nothing.
    // An empty filter that excluded everything would make the feature's OFF
    // state indistinguishable from a drawing that had vanished.
    expect(filterIsEmpty(EMPTY_FILTER)).toBe(true);
    expect(passesFilter(line, EMPTY_FILTER)).toBe(true);
  });

  it("ORs within a criterion", () => {
    expect(passesFilter(line, { ...EMPTY_FILTER, types: ["line", "circle"] })).toBe(true);
    expect(passesFilter(line, { ...EMPTY_FILTER, types: ["circle"] })).toBe(false);
  });

  it("ANDs across criteria", () => {
    // §3.4's rule for QSELECT, and the same rule here for the same reason.
    const both = { types: ["line"], layers: ["0"], colors: [] };
    expect(passesFilter(line, { ...both, layers: ["A-WALL"] })).toBe(true);
    expect(passesFilter(line, both)).toBe(false);
  });

  it("matches colour AS STORED, so ByLayer is its own value", () => {
    // §7.1 makes "ByLayer" and the layer's actual colour two different things. A
    // filter that resolved one to the other could not express "everything that
    // overrides its layer", which is the question this criterion is for.
    const red = { ...line, color: "#ff0000" } as Entity;
    expect(passesFilter(line, { ...EMPTY_FILTER, colors: ["ByLayer"] })).toBe(true);
    expect(passesFilter(red, { ...EMPTY_FILTER, colors: ["ByLayer"] })).toBe(false);
    expect(passesFilter(red, { ...EMPTY_FILTER, colors: ["#ff0000"] })).toBe(true);
  });
});

describe("what the drawing offers", () => {
  it("lists only values actually PRESENT", () => {
    // §3.3: a type list containing "viewport" in a drawing with none is a list
    // of guesses to scroll past.
    const p = presentValues(furnished().all());
    expect(p.types).toEqual(["circle", "line"]);
    expect(p.layers).toEqual(["0", "A-WALL"]);
    expect(p.colors).toEqual(["#ff0000", "ByLayer"]);
  });

  it("PRUNES values the drawing no longer has, and says which", () => {
    // "My picks stopped working" is the least diagnosable bug this feature could
    // produce, and a filter naming a purged layer admits nothing.
    const { filter, dropped } = pruneFilter(
      { types: ["line"], layers: ["A-WALL", "GONE"], colors: [] },
      presentValues(furnished().all()),
    );
    expect(filter.layers).toEqual(["A-WALL"]);
    expect(dropped).toEqual(["layer GONE"]);
  });
});

describe("what a filter does NOT do", () => {
  let d: Drawing;
  beforeEach(() => {
    d = furnished();
  });

  it("leaves the CURRENT selection alone when it is turned on", () => {
    // §3.3: a selection is a noun the drafter already made. Re-filtering it
    // retroactively would delete work in response to a setting.
    d.setSelection(["l1", "c1"]);
    d.setSelectionFilter({ ...EMPTY_FILTER, types: ["circle"] });
    expect(ids(d)).toEqual(["c1", "l1"]);
  });

  it("does NOT make a filtered-out object unselectable to commands", () => {
    // The distinction the whole design rests on. `selectable` answers "is this
    // part of the drawing a click can reach at all" — TRIM, FILLET and the snap
    // engine all ask it — and a filter must not change that answer.
    d.setSelectionFilter({ ...EMPTY_FILTER, types: ["circle"] });
    expect(d.selectable(d.get("l1")!)).toBe(true);
    expect(d.admits(d.get("l1")!)).toBe(false);
  });

  it("does not hide it, either", () => {
    d.setSelectionFilter({ ...EMPTY_FILTER, types: ["circle"] });
    expect(d.visible(d.get("l1")!)).toBe(true);
  });
});

describe("the selection paths all obey it", () => {
  it("filters ALL, so it is not a side door around the filter", async () => {
    const d = furnished();
    d.setSelectionFilter({ ...EMPTY_FILTER, types: ["circle"] });
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    void session.run(registry.get("modify.erase")!);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    session.submitText("ALL");
    for (let i = 0; i < 6; i++) await Promise.resolve();
    expect(ids(d)).toEqual(["c1"]);
    session.cancel();
  });

  it("SAYS SO when a click lands on something excluded", async () => {
    // §3.3: it is the same object it was a moment ago, in the same place, and
    // silence reads as a broken pick — the drafter caused this refusal and may
    // have forgotten they did.
    const d = furnished();
    d.setSelectionFilter({ ...EMPTY_FILTER, types: ["circle"] });
    const log: string[] = [];
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (t) => log.push(t),
    });
    void session.run(registry.get("modify.erase")!);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    session.pointerPick({ x: 5, y: 0 }, "l1");
    expect(log.join(" ")).toMatch(/selection filter excludes that line/i);
    expect(ids(d)).toEqual([]);
    session.cancel();
  });

  it("skips excluded objects in a MARQUEE, silently", async () => {
    // A sweep over an area rather than a statement about one object: reporting
    // every exclusion would be a paragraph for one drag.
    const d = furnished();
    d.setSelectionFilter({ ...EMPTY_FILTER, types: ["circle"] });
    const log: string[] = [];
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (t) => log.push(t),
    });
    void session.run(registry.get("modify.erase")!);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    session.pointerPickMany(["l1", "l2", "c1"]);
    expect(ids(d)).toEqual(["c1"]);
    expect(log.join(" ")).not.toMatch(/excludes/i);
    session.cancel();
  });
});

describe("the FILTER command", () => {
  it("reports what it admits, as a COUNT of what it could", async () => {
    // §3.3 asks for the filter to be visible. A restriction a drafter cannot see
    // is a bug report waiting to be filed.
    const d = furnished();
    const log = await run(d, ["Type", "circle", ""]);
    expect(log.join(" ")).toMatch(/Selection filter: circle — 1 of 3 objects/);
  });

  it("sets a layer criterion, matched case-insensitively", async () => {
    const d = furnished();
    await run(d, ["Layer", "a-wall", ""]);
    expect(d.selectionFilter.layers).toEqual(["A-WALL"]);
  });

  it("takes several values, separated by commas", async () => {
    const d = furnished();
    await run(d, ["Type", "line, circle", ""]);
    expect(d.selectionFilter.types).toEqual(["line", "circle"]);
  });

  it("CLEARS one criterion when Enter is pressed alone", async () => {
    // The only way back to "any" for a single criterion — the same shape as `.`
    // in the plot style editor. A criterion that could be set and never unset
    // would strand a drafter behind their own filter.
    const d = furnished();
    d.setSelectionFilter({ types: ["circle"], layers: ["A-WALL"], colors: [] });
    await run(d, ["Type", "", ""]);
    expect(d.selectionFilter.types).toEqual([]);
    expect(d.selectionFilter.layers).toEqual(["A-WALL"]);
  });

  it("Off clears every criterion at once", async () => {
    const d = furnished();
    d.setSelectionFilter({ types: ["circle"], layers: ["A-WALL"], colors: ["ByLayer"] });
    const log = await run(d, ["Off", ""]);
    expect(filterIsEmpty(d.selectionFilter)).toBe(true);
    expect(log.join(" ")).toMatch(/Selection filter off — all 3 objects/);
  });

  it("refuses a value the drawing does not have, rather than admitting nothing", async () => {
    const d = furnished();
    const log = await run(d, ["Type", "viewport", "circle", ""]);
    expect(log.join(" ")).toMatch(/Not present in this drawing: viewport/);
    expect(d.selectionFilter.types).toEqual(["circle"]);
  });

  it("prunes a stale value ON ENTRY and reports it", async () => {
    const d = furnished();
    d.setSelectionFilter({ types: [], layers: ["A-WALL", "GONE"], colors: [] });
    const log = await run(d, [""]);
    expect(log.join(" ")).toMatch(/no longer in this drawing: layer GONE/);
    expect(d.selectionFilter.layers).toEqual(["A-WALL"]);
  });
});

describe("describeFilter", () => {
  it("says what it admits, in the drafter's order", () => {
    expect(describeFilter(EMPTY_FILTER)).toBe("no restrictions");
    expect(
      describeFilter({ types: ["line", "circle"], layers: ["A-WALL"], colors: ["ByLayer"] }),
    ).toBe("line or circle, on A-WALL, in ByLayer");
  });
});
