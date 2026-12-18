import { describe, expect, it } from "vitest";
import {
  CONTEXT_GROUPS,
  DIM_COMMANDS,
  GROUP_FIELDS,
  GROUP_LEAD,
  HATCH_COMMANDS,
  LEAD_FIELDS,
  TEXT_COMMANDS,
  commandGroups,
  contextFields,
  contextGroups,
  allShown,
  groupShown,
  pressGroup,
  pressShowAll,
  shownGroups,
  type GroupState,
  selectionGroups,
  toggleGroup,
} from "./propBarContext";
import { COMMAND_GROUPS } from "../commands/groups";
import { categoryOf, COMMAND_CATEGORIES, type CommandCategory } from "../commands/categories";
import { registry } from "../commands/registry";

/**
 * §11.6c's QUICK BAR model — which controls are on screen (decided 2026-10-07).
 *
 * ⚠ The model, not the component: `quickBar.test.tsx` mounts the real bar and
 * checks it renders what this says. Here every rule is asserted in BOTH
 * directions — a group that is always present and one that is never present
 * each pass a one-sided "shows X" check.
 */
const ctx = (over: Partial<Parameters<typeof contextGroups>[0]> = {}) =>
  contextGroups({ command: null, category: null, selectionTypes: [], showAll: false, ...over });

/** The command's REAL category, as the bar reads it. */
const running = (id: string) => {
  const def = registry.get(id);
  expect(def, `${id} is not registered`).toBeDefined();
  return { command: id, category: categoryOf(def!) };
};

describe("⛔ idle — the bar defaults to COLLAPSED", () => {
  /**
   * ⛔⛔ fix/109 (2026-10-31): ONE row, each group led by its toggle and a
   * lead control that is always on the bar. The DIMENSION STYLE became a lead —
   * in the dimension group it was on screen only once a dimension was selected
   * or a dimension command ran, so the owner could not set the current one with
   * nothing selected. Plot style joined the Layer group.
   */
  it("⛔⛔ the leads are layer, text style, dimension style and hatch pattern, in that order", () => {
    expect([...LEAD_FIELDS]).toEqual(["layer", "textStyle", "dimStyle", "hatchPattern"]);
    expect(GROUP_FIELDS.object).toContain("plotStyle");
  });

  it("⛔ every group's toggle sits beside a lead, and no two share one", () => {
    const at = CONTEXT_GROUPS.map((g) => GROUP_LEAD[g]);
    for (const f of at) expect(LEAD_FIELDS as readonly string[]).toContain(f);
    expect(new Set(at).size).toBe(CONTEXT_GROUPS.length);
  });

  it("⛔ nothing running and nothing selected puts NOTHING on row 2", () => {
    expect(ctx()).toEqual([]);
    expect(contextFields(ctx())).toEqual([]);
  });

  it("⚠ no idle field is also a row-2 field — one control, one place", () => {
    const row2 = new Set<string>(contextFields([...CONTEXT_GROUPS]));
    for (const f of LEAD_FIELDS) expect(row2.has(f), `${f} is a lead AND a group field`).toBe(false);
  });

  it("⚠ no row-2 field is in two groups", () => {
    const all = contextFields([...CONTEXT_GROUPS]);
    expect(new Set(all).size, "a field listed twice would render twice").toBe(all.length);
  });
});

describe("⛔ the RUNNING command expands row 2", () => {
  it("⛔ TEXT shows the text controls, and only those", () => {
    expect(ctx(running("draw.text"))).toEqual(["text"]);
  });

  it("⛔ a dimension command shows the dimension controls, and only those", () => {
    expect(ctx(running("annotate.dimlinear"))).toEqual(["dim"]);
    expect(ctx(running("annotate.leader"))).toEqual(["dim"]);
  });

  /**
   * ⛔⛔ **HATCH is a DRAW command** (`groups.ts`, Q15), so a category-only rule
   * would show it colour and linetype — the wrong row. The id wins.
   */
  it("⛔⛔ HATCH shows the hatch controls, though its category is Draw", () => {
    expect(categoryOf(registry.get("annotate.hatch")!)).toBe("Draw");
    expect(ctx(running("annotate.hatch"))).toEqual(["hatch"]);
  });

  it("⛔ a drawing command shows colour, linetype, lineweight and plot style", () => {
    for (const id of ["draw.line", "draw.circle", "draw.polyline", "draw3d.box"]) {
      expect(ctx(running(id)), id).toEqual(["object"]);
    }
    expect(contextFields(ctx(running("draw.line")))).toEqual(["color", "linetype", "lineweight", "plotStyle"]);
  });

  it("⚠ a MODIFY command adds nothing of its own — its selection speaks for it", () => {
    expect(ctx(running("modify.move"))).toEqual([]);
    expect(ctx({ ...running("modify.move"), selectionTypes: ["line"] })).toEqual(["object"]);
  });

  it("⚠ an application command adds nothing", () => {
    expect(ctx(running("file.save"))).toEqual([]);
  });

  /** Category by category, so a new category is a decision rather than a default. */
  it("⚠ the category fallback, one category at a time", () => {
    const want: Record<CommandCategory, readonly string[]> = {
      Draw: ["object"],
      Model: ["object"],
      Surfaces: ["object"],
      Modify: [],
      Annotate: [],
      Structure: [],
      Parametric: [],
      Output: [],
      Visualize: [],
      CAM: [],
      BIM: [],
    };
    for (const c of COMMAND_CATEGORIES) {
      expect(commandGroups("some.unlisted", c), c).toEqual(want[c]);
    }
    expect(commandGroups("some.unlisted", null)).toEqual([]);
    expect(commandGroups(null, "Draw"), "nothing running adds nothing").toEqual([]);
  });

  /**
   * ⛔⛔ **A new dimension command added to `groups.ts` and forgotten here fails
   * BY NAME** — the Dimensions group is the list a drafter sees, and the bar
   * must agree with it.
   */
  it("⛔ every command in Annotate › Dimensions raises the dimension controls", () => {
    const dims = COMMAND_GROUPS.Annotate.find((g) => g.title === "Dimensions");
    expect(dims, "the Dimensions group moved").toBeDefined();
    for (const id of dims!.commands) expect(DIM_COMMANDS.has(id), `${id} is not in DIM_COMMANDS`).toBe(true);
  });

  it("⚠ every id the three tables name is a REAL command", () => {
    for (const id of [...TEXT_COMMANDS, ...DIM_COMMANDS, ...HATCH_COMMANDS])
      expect(registry.get(id), `${id} is in a table and not registered`).toBeDefined();
  });
});

describe("⛔ the SELECTION expands row 2", () => {
  it("⛔ anything selected brings colour, linetype and lineweight", () => {
    expect(selectionGroups(["line"])).toEqual(["object"]);
    expect(selectionGroups(["circle", "arc"])).toEqual(["object"]);
  });

  it("⛔ a text brings the text block, a dimension the dimension block", () => {
    expect(selectionGroups(["text"])).toEqual(["object", "text"]);
    expect(selectionGroups(["dimension"])).toEqual(["object", "dim"]);
  });

  it("⛔ a MIXED selection brings each block its types ask for, in bar order", () => {
    expect(ctx({ selectionTypes: ["dimension", "line", "text"] })).toEqual(["object", "text", "dim"]);
  });

  /**
   * ⛔ Decided 2026-10-07: selecting hatches brings the hatch group, whose
   * controls now EDIT them. ⚠ This asserted the opposite in the first quick
   * bar, when the controls could only set the next hatch.
   */
  it("⛔ a selected HATCH raises the hatch controls", () => {
    expect(selectionGroups(["hatch"])).toEqual(["object", "hatch"]);
    expect(ctx({ selectionTypes: ["line", "hatch", "text"] })).toEqual(["object", "text", "hatch"]);
  });

  /** ⚠ The bar passes a wipeout as "mask": it never draws a pattern. */
  it("⚠ a MASK raises nothing beyond the object group", () => {
    expect(selectionGroups(["mask"])).toEqual(["object"]);
  });

  it("⚠ an empty selection brings nothing", () => {
    expect(selectionGroups([])).toEqual([]);
  });

  it("⚠ command and selection UNION, deduplicated", () => {
    expect(ctx({ ...running("draw.text"), selectionTypes: ["text"] })).toEqual(["object", "text"]);
    expect(ctx({ ...running("annotate.hatch"), selectionTypes: ["dimension"] })).toEqual([
      "object",
      "dim",
      "hatch",
    ]);
  });
});

describe("⛔ Show all — the drafter's pin", () => {
  it("⛔ pinned, every group shows whatever is running", () => {
    expect(ctx({ showAll: true })).toEqual(["object", "text", "dim", "hatch"]);
    expect(ctx({ ...running("draw.line"), showAll: true })).toEqual(["object", "text", "dim", "hatch"]);
  });

  it("⚠ pinned is every field of every group", () => {
    expect(contextFields(ctx({ showAll: true }))).toEqual(
      CONTEXT_GROUPS.flatMap((g) => [...GROUP_FIELDS[g]]),
    );
  });
});

/**
 * ⛔⛔ fix/109 (2026-10-31) — ROW 1's GROUP TOGGLES. A toggle is ON exactly when
 * its group is on row 2, and a press flips exactly that, whatever put the group
 * in its state: the context (a command, the selection, Show all), the drafter
 * turning it ON with nothing raising it (`pinned`), or OFF while something does
 * (`collapsed`).
 */
describe("⛔⛔ the group toggles — on is shown, a press flips it", () => {
  type G = "object" | "text" | "dim" | "hatch";
  const press = (g: G, raised: G[], pinned: string[], collapsed: string[]) => {
    const next = toggleGroup(g, raised, pinned, collapsed);
    return { ...next, shown: groupShown(g, raised, next.pinned, next.collapsed) };
  };

  it("⛔ nothing raises it: off, and a press turns it ON and keeps it on (pinned)", () => {
    expect(groupShown("dim", [], [], [])).toBe(false);
    expect(press("dim", [], [], [])).toEqual({ pinned: ["dim"], collapsed: [], shown: true });
  });

  it("⛔ and a second press turns it off again", () => {
    expect(press("dim", [], ["dim"], [])).toEqual({ pinned: [], collapsed: [], shown: false });
  });

  it("⛔ the context raises it: on, and a press turns it OFF and keeps it off (collapsed)", () => {
    expect(groupShown("text", ["text"], [], [])).toBe(true);
    expect(press("text", ["text"], [], [])).toEqual({ pinned: [], collapsed: ["text"], shown: false });
    expect(press("text", ["text"], [], ["text"])).toEqual({ pinned: [], collapsed: [], shown: true });
  });

  it("⚠ a press flips exactly that group, and never leaves it in both lists", () => {
    expect(press("hatch", ["hatch"], ["hatch", "object"], ["text"])).toEqual({
      pinned: ["object"],
      collapsed: ["text", "hatch"],
      shown: false,
    });
    for (const g of CONTEXT_GROUPS) {
      for (const raised of [[], [g]])
        for (const pinned of [[], [g]])
          for (const collapsed of [[], [g]]) {
            const before = groupShown(g, raised, pinned, collapsed);
            const after = toggleGroup(g, raised, pinned, collapsed);
            expect(groupShown(g, raised, after.pinned, after.collapsed), `${g} ${raised} ${pinned} ${collapsed}`).toBe(
              !before,
            );
            expect(after.pinned.includes(g) && after.collapsed.includes(g)).toBe(false);
          }
    }
  });

  it("⚠ Show all raises every group, so every toggle is on and a press turns that one off", () => {
    const raised = ctx({ showAll: true });
    for (const g of CONTEXT_GROUPS) expect(groupShown(g, raised, [], [])).toBe(true);
    expect(press("object", raised, [], [])).toEqual({ pinned: [], collapsed: ["object"], shown: false });
  });
});

/**
 * ⛔⛔ fix/110 (2026-10-31) — the owner: Show all *"doesnt flip off when you
 * minimize one of the buttons"* and *"seams to stop working after the first
 * use"*. The rule: **Show all is ON exactly when every group is showing**, and
 * every press keeps the stored state consistent with that. Walked here over
 * every reachable state from every context, rather than one sequence.
 */
describe("⛔⛔ fix/110 — Show all is ON exactly when every group shows", () => {
  type G = "object" | "text" | "dim" | "hatch";
  const contexts: G[][] = [[], ["text"], ["object", "dim"], ["object", "text", "dim", "hatch"]];
  const start: GroupState = { showAll: false, pinned: [], collapsed: [] };
  const key = (s: GroupState) => JSON.stringify([s.showAll, [...s.pinned].sort(), [...s.collapsed].sort()]);

  /** Every state reachable from the start by presses, for one context. */
  const reachable = (ctx: G[]): GroupState[] => {
    const seen = new Map<string, GroupState>([[key(start), start]]);
    const todo = [start];
    while (todo.length) {
      const s = todo.pop()!;
      const nexts = [
        pressShowAll(true, ctx, s),
        pressShowAll(false, ctx, s),
        ...CONTEXT_GROUPS.map((g) => pressGroup(g, ctx, s)),
      ];
      for (const n of nexts)
        if (!seen.has(key(n))) {
          seen.set(key(n), n);
          todo.push(n);
        }
    }
    return [...seen.values()];
  };

  it("⛔ from ANY reachable state, Show all ON opens all four — every time, not only the first", () => {
    for (const ctx of contexts)
      for (const s of reachable(ctx)) expect(shownGroups(ctx, pressShowAll(true, ctx, s)), key(s)).toEqual([...CONTEXT_GROUPS]);
  });

  it("⛔ from all-showing, collapsing ANY group turns Show all OFF and closes only that group", () => {
    for (const ctx of contexts)
      for (const s of reachable(ctx).filter((x) => allShown(ctx, x)))
        for (const g of CONTEXT_GROUPS) {
          const n = pressGroup(g, ctx, s);
          expect(allShown(ctx, n), `${key(s)} collapse ${g}`).toBe(false);
          expect(shownGroups(ctx, n), `${key(s)} collapse ${g}`).toEqual(CONTEXT_GROUPS.filter((x) => x !== g));
        }
  });

  it("⛔ Show all OFF flips it off, unless the context itself raises every group", () => {
    for (const ctx of contexts)
      for (const s of reachable(ctx).filter((x) => allShown(ctx, x)))
        expect(allShown(ctx, pressShowAll(false, ctx, s)), key(s)).toBe(ctx.length === CONTEXT_GROUPS.length);
  });

  it("⚠ Show all OFF returns the groups to the context and the drafter's pins", () => {
    const pinned: GroupState = { showAll: false, pinned: ["dim"], collapsed: [] };
    const on = pressShowAll(true, ["text"], pinned);
    expect(shownGroups(["text"], pressShowAll(false, ["text"], on))).toEqual(["text", "dim"]);
  });

  it("⚠ opening the last closed group by hand is Show all — stored as such, so OFF still turns it off", () => {
    let s = start;
    for (const g of CONTEXT_GROUPS) s = pressGroup(g, [], s);
    expect(s.showAll).toBe(true);
    expect(allShown([], s)).toBe(true);
    expect(allShown([], pressShowAll(false, [], s))).toBe(false);
  });

  it("⚠ the stuck state fix/109 could save — Show all on with a collapse — reads OFF, and ON opens it", () => {
    const stuck: GroupState = { showAll: true, pinned: [], collapsed: ["text"] };
    expect(allShown([], stuck)).toBe(false);
    expect(allShown([], pressShowAll(true, [], stuck))).toBe(true);
  });
});
