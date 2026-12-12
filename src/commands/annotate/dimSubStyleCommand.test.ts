import { beforeEach, describe, expect, it } from "vitest";
import { dimStyleCommand } from "./dimCommands";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { useSettingsStore } from "../../state/settingsStore";
import { DEFAULT_SNAPS } from "../../engine/snap/snap";
import { history } from "../../engine/commands/history";
import { historyFor } from "../../engine/commands/historyFor";
import { makeDimensionFields } from "../../engine/scene/dimension";
import { DEFAULT_APPEARANCE, type DimensionEntity } from "../../engine/scene/entity";
import { defaultDimStyles } from "../../engine/scene/dimStyle";
import type { CommandDef } from "../types";
import type { DimType } from "../../engine/scene/dimension";

/**
 * `DIMSTYLE Sub` — §8.3's per-dimension-type variations, and that section's last
 * `[OPEN]`.
 *
 * §8.3's own example is the whole feature: "Standard uses arrowheads generally
 * but dots for angular dimensions".
 */
const settle = () => new Promise((r) => setTimeout(r, 0));
const SHIPPED = defaultDimStyles()[0];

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

/** A dimension of the given type, so the RESOLVED style can be asked for. */
function addDim(h: ReturnType<typeof harness>, id: string, dimType: DimType): string {
  const fields = makeDimensionFields(dimType, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 5 });
  const e: DimensionEntity = {
    id,
    layerId: h.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...fields,
    measurement: 10,
  };
  h.drawing.add(e);
  return id;
}

/** `DIMSTYLE Sub Standard <type>` then the SYMBOLS group, then eXit. */
const subSymbols = (type: string, arrow: string, size = "1.5", mark = "1") => [
  "Sub",
  "Standard",
  type,
  "Symbols",
  arrow,
  size,
  mark,
  "",
];

beforeEach(() => {
  history.clear();
  useSettingsStore.getState().setDrafting({
    snaps: { ...DEFAULT_SNAPS },
    polarIncrement: 15,
    polarThreshold: 5,
    dimStyle: "Standard",
    textStyle: "Standard",
    osnap: true,
  });
});

describe("§8.3's own example, end to end", () => {
  it("gives ANGULAR dimensions dots while everything else keeps arrowheads", async () => {
    const h = harness();
    const ang = addDim(h, "a1", "angular");
    const lin = addDim(h, "l1", "linear");

    await run(h.session, dimStyleCommand, subSymbols("ANgular", "Dot"));

    expect(h.drawing.dimStyleFor(h.drawing.get(ang) as DimensionEntity).arrow).toBe("dot");
    // ⚠ The sibling is the claim. "Angular is dots" is equally true of a command
    // that set the whole style, and this is what tells the two apart.
    expect(h.drawing.dimStyleFor(h.drawing.get(lin) as DimensionEntity).arrow).toBe(SHIPPED.arrow);
  });

  it("stores it on the STYLE, not on any entity", async () => {
    // §8.3 holds a sub-style on the style: it varies a whole TYPE within a
    // family, which is a fact about the family rather than about one dimension.
    const h = harness();
    const ang = addDim(h, "a1", "angular");
    await run(h.session, dimStyleCommand, subSymbols("ANgular", "Dot"));

    expect(h.drawing.dimStyle("Standard").subStyles?.angular?.arrow).toBe("dot");
    expect((h.drawing.get(ang) as DimensionEntity).overrides).toBeUndefined();
  });

  it("leaves the style's OWN value alone", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, subSymbols("ANgular", "Dot"));
    expect(h.drawing.dimStyle("Standard").arrow).toBe(SHIPPED.arrow);
  });
});

describe("the walk", () => {
  it("varies TWO types independently", async () => {
    const h = harness();
    const ang = addDim(h, "a1", "angular");
    const rad = addDim(h, "r1", "radial");

    await run(h.session, dimStyleCommand, subSymbols("ANgular", "Dot"));
    await run(h.session, dimStyleCommand, subSymbols("Radial", "Tick"));

    expect(h.drawing.dimStyleFor(h.drawing.get(ang) as DimensionEntity).arrow).toBe("dot");
    expect(h.drawing.dimStyleFor(h.drawing.get(rad) as DimensionEntity).arrow).toBe("tick");
    // ⚠ And the second did not clobber the first — the patch is merged into
    // `subStyles`, not assigned over it.
    expect(h.drawing.dimStyle("Standard").subStyles?.angular?.arrow).toBe("dot");
  });

  it("MERGES a second group into the same type rather than replacing it", async () => {
    const h = harness();
    const ang = addDim(h, "a1", "angular");
    await run(h.session, dimStyleCommand, subSymbols("ANgular", "Dot"));
    // Now the Text group for the same type.
    await run(h.session, dimStyleCommand, [
      "Sub", "Standard", "ANgular",
      "Text", "Standard", "9", "ByLayer", "Above", "Centered", "0.6", "Aligned", "Aligned",
      "",
    ]);
    const resolved = h.drawing.dimStyleFor(h.drawing.get(ang) as DimensionEntity);
    expect(resolved.textHeight).toBe(9);
    // The earlier group survived the later one.
    expect(resolved.arrow).toBe("dot");
  });

  it("opens its prompts at the SUB-STYLE's values once it has them", async () => {
    // A row must show what a dimension of that type draws with today, or the
    // default advertises a value the drafter can see is not on screen — the
    // `<ByLayer>` defect in its fourth set of clothes.
    const h = harness();
    await run(h.session, dimStyleCommand, subSymbols("ANgular", "Dot", "4"));

    const running = h.session.run(dimStyleCommand);
    for (const l of ["Sub", "Standard", "ANgular", "Symbols"]) {
      await settle();
      h.session.submitText(l);
    }
    await settle();
    expect(h.session.pendingPrompt?.prompt).toBe("Arrowhead <Dot>");
    h.session.cancel();
    await settle();
    h.session.submitText("");
    await settle();
    await running;
  });

  it("SAYS which types are varied, and says so when none are", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, ["Sub", "Standard"]);
    expect(h.echoes.join(" ")).toMatch(/varies no type yet/);

    await run(h.session, dimStyleCommand, subSymbols("ANgular", "Dot"));
    const before = h.echoes.length;
    await run(h.session, dimStyleCommand, ["Sub", "Standard"]);
    expect(h.echoes.slice(before).join(" ")).toMatch(/varies: ANgular/);
  });

  it("refuses a type that is not a dimension type", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, ["Sub", "Standard", "Sideways", "ANgular", "Symbols", "Dot", "1.5", "1", ""]);
    expect(h.echoes.join(" ")).toMatch(/Answer Linear, Aligned/);
    expect(h.drawing.dimStyle("Standard").subStyles?.angular?.arrow).toBe("dot");
  });

  it("is UNDOABLE, and its history step names the type", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, subSymbols("ANgular", "Dot"));
    expect(h.drawing.dimStyle("Standard").subStyles?.angular?.arrow).toBe("dot");
    // ⚠ A step's LABEL has no type and nothing else in this suite would catch
    // it — three defects on this branch have been in a panel rather than on the
    // canvas. Six sub-style edits must not read as six identical rows.
    expect(historyFor(h.drawing).entries().map((e) => e.label)).toContain("Dimension style arrows (angular)");

    historyFor(h.drawing).undo();
    expect(h.drawing.dimStyle("Standard").subStyles?.angular).toBeUndefined();
  });
});

describe("how it composes with the other two layers", () => {
  it("⚠ lets an ENTITY OVERRIDE beat the sub-style", async () => {
    // The resolution order, asserted through the real commands rather than
    // through `resolveDimStyle` alone: style < sub-style < entity override.
    const h = harness();
    const ang = addDim(h, "a1", "angular");
    await run(h.session, dimStyleCommand, subSymbols("ANgular", "Dot"));
    expect(h.drawing.dimStyleFor(h.drawing.get(ang) as DimensionEntity).arrow).toBe("dot");

    h.drawing.setSelection([ang]);
    const { dimOverrideCommand } = await import("./dimOverrideCommand");
    await run(h.session, dimOverrideCommand, ["Symbols", "Arrowhead", "Tick"]);
    expect(h.drawing.dimStyleFor(h.drawing.get(ang) as DimensionEntity).arrow).toBe("tick");
  });
});
