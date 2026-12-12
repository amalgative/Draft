import { beforeEach, describe, expect, it } from "vitest";
import { dimOverrideCommand } from "./dimOverrideCommand";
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

/**
 * §8.3's ENTITY OVERRIDES — "a single dimension may detach one property while
 * remaining a member of its style".
 *
 * ⚠ **THE FIELD HAD THREE READERS AND NO WRITER.** `overrides` was declared on
 * the entity and resolved by `resolveDimStyle` for the screen (`dimStyleFor`),
 * the DXF writer and the plotter — and no command, no palette and not even
 * `makeDimensionFields` could put a value in it. It is not dead code that nothing
 * reaches; it is live code that nothing could reach INTO.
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

/** A linear dimension in the drawing, returned by id. */
function addDim(h: ReturnType<typeof harness>, id: string): string {
  const fields = makeDimensionFields("linear", { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 5 }, {
    axis: "horizontal",
  });
  const e: DimensionEntity = {
    id,
    layerId: h.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...fields,
    measurement: 10,
  };
  h.drawing.add(e);
  // Selected on creation, because `useExisting: true` resolves the selection
  // prompt IMMEDIATELY from a live selection — so these drives answer the
  // command's FIRST real question rather than a selection prompt that never
  // appears. Every one of the 22 failed on that before it was fixed.
  h.drawing.setSelection([...h.drawing.selected, id]);
  return id;
}

const dimOf = (h: ReturnType<typeof harness>, id: string) =>
  h.drawing.get(id) as DimensionEntity;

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

describe("writing an override at all", () => {
  it("detaches ONE property and leaves the rest following the style", () => {
    // The whole sentence §8.3 asks for, asserted as two claims rather than one:
    // the named property changed, and a property in the SAME group did not.
    const h = harness();
    const id = addDim(h, "d1");
    return (async () => {
      await run(h.session, dimOverrideCommand, ["Symbols", "Size", "4.5"]);
      const e = dimOf(h, id);
      expect(e.overrides?.arrowSize).toBe(4.5);
      // ⚠ Its NEIGHBOUR in the same group is untouched — a command that wrote the
      // whole group would pass an "arrowSize is 4.5" test and fail this one.
      expect(e.overrides?.centerMarkSize).toBeUndefined();
      expect(e.overrides?.arrow).toBeUndefined();
      // And the RESOLVED style still takes everything else from Standard.
      const resolved = h.drawing.dimStyleFor(e);
      expect(resolved.arrowSize).toBe(4.5);
      expect(resolved.centerMarkSize).toBe(SHIPPED.centerMarkSize);
      expect(resolved.textHeight).toBe(SHIPPED.textHeight);
    })();
  });

  it("⚠ still FOLLOWS the style for what it did not override", async () => {
    // This is what "remaining a member of its style" has to mean, and it is the
    // claim a sparse patch exists to make. Editing the style afterwards must
    // reach every property the dimension did NOT detach.
    const h = harness();
    const id = addDim(h, "d1");
    await run(h.session, dimOverrideCommand, ["Symbols", "Size", "4.5"]);

    // Change the STYLE's text height through DIMSTYLE's Text group.
    await run(h.session, dimStyleCommand, [
      "Edit", "Standard", "Text", "Standard", "9", "ByLayer", "Above", "Centered", "0.6",
      "Aligned", "",
    ]);

    const resolved = h.drawing.dimStyleFor(dimOf(h, id));
    // The style edit reached it...
    expect(resolved.textHeight).toBe(9);
    // ...and the override survived it.
    expect(resolved.arrowSize).toBe(4.5);
  });

  it("applies to EVERY selected dimension, not just the first", async () => {
    const h = harness();
    addDim(h, "d1");
    addDim(h, "d2");
    await run(h.session, dimOverrideCommand, ["Symbols", "Size", "4.5"]);
    expect(dimOf(h, "d1").overrides?.arrowSize).toBe(4.5);
    expect(dimOf(h, "d2").overrides?.arrowSize).toBe(4.5);
  });

  it("is UNDOABLE, because it changes the drawing", async () => {
    const h = harness();
    const id = addDim(h, "d1");
    await run(h.session, dimOverrideCommand, ["Symbols", "Size", "4.5"]);
    expect(dimOf(h, id).overrides?.arrowSize).toBe(4.5);
    historyFor(h.drawing).undo();
    expect(dimOf(h, id).overrides?.arrowSize).toBeUndefined();
  });
});

describe("reaching every group", () => {
  const cases: [string, string[], (e: DimensionEntity) => unknown, unknown][] = [
    ["Lines/Overshoot", ["Lines", "Overshoot", "3"], (e) => e.overrides?.extensionOvershoot, 3],
    ["Lines/Offset", ["Lines", "Offset", "2"], (e) => e.overrides?.extensionOffset, 2],
    ["Lines/Color", ["Lines", "Color", "#ff0000"], (e) => e.overrides?.lineColor, "#ff0000"],
    ["Symbols/Arrowhead", ["Symbols", "Arrowhead", "Tick"], (e) => e.overrides?.arrow, "tick"],
    ["Text/Height", ["Text", "Height", "7"], (e) => e.overrides?.textHeight, 7],
    ["Text/Placement", ["Text", "Placement", "Centered"], (e) => e.overrides?.textPlacement, "centered"],
    ["Fit/Fit", ["Fit", "Fit", "Text"], (e) => e.overrides?.fit, "text-outside"],
    ["Units/Places", ["Units", "Places", "3"], (e) => e.overrides?.decimalPlaces, 3],
    ["Units/Suffix", ["Units", "Suffix", "mm"], (e) => e.overrides?.suffix, "mm"],
    ["leaDer/Landing", ["leader", "Landing", "6"], (e) => e.overrides?.leaderLanding, 6],
  ];

  for (const [name, answers, read, expected] of cases) {
    it(`reaches ${name}`, async () => {
      const h = harness();
      const id = addDim(h, "d1");
      await run(h.session, dimOverrideCommand, answers);
      expect(read(dimOf(h, id))).toEqual(expected);
    });
  }

  it("accepts a bare hex and adds the hash, as every other color prompt does", async () => {
    // A missing CASE rather than a weak assertion: nothing here had ever fed the
    // colour prompt a hex without its `#`, so the correction could be deleted
    // whole. Every other colour prompt in the app accepts both.
    const h = harness();
    const id = addDim(h, "d1");
    await run(h.session, dimOverrideCommand, ["Lines", "Color", "00ff00"]);
    expect(dimOf(h, id).overrides?.lineColor).toBe("#00ff00");
  });

  it("⚠ gives `leader` its OWN group rather than routing it into `Lines`", async () => {
    // The one real ambiguity: both begin with L. Asserted by its EFFECT — the
    // landing changed and Lines' first property did not, so a first-letter
    // dispatch (which would read "6" as an extension overshoot) fails both ways.
    const h = harness();
    const id = addDim(h, "d1");
    await run(h.session, dimOverrideCommand, ["leader", "Landing", "6"]);
    const e = dimOf(h, id);
    expect(e.overrides?.leaderLanding).toBe(6);
    expect(e.overrides?.extensionOvershoot).toBeUndefined();
  });

  it("still gives L to Lines", async () => {
    const h = harness();
    const id = addDim(h, "d1");
    await run(h.session, dimOverrideCommand, ["L", "Overshoot", "3"]);
    expect(dimOf(h, "d1").overrides?.extensionOvershoot).toBe(3);
    expect(dimOf(h, id).overrides?.leaderLanding).toBeUndefined();
  });
});

describe("Clear — rejoining the style", () => {
  it("removes EVERY override, so the dimension follows its style again", async () => {
    const h = harness();
    const id = addDim(h, "d1");
    await run(h.session, dimOverrideCommand, ["Symbols", "Size", "4.5", "Text", "Height", "7"]);
    expect(dimOf(h, id).overrides?.arrowSize).toBe(4.5);
    expect(dimOf(h, id).overrides?.textHeight).toBe(7);

    await run(h.session, dimOverrideCommand, ["Clear"]);
    const e = dimOf(h, id);
    // ⚠ The FIELD is gone, not merely emptied — an entity that never overrode
    // anything and one that has been cleared must be the same object, or the
    // file grows a `{}` that means nothing and `toEqual` stops agreeing with it.
    expect(Object.keys(e)).not.toContain("overrides");
    expect(h.drawing.dimStyleFor(e).arrowSize).toBe(SHIPPED.arrowSize);
  });

  it("SAYS SO when there is nothing to clear, rather than silently doing nothing", async () => {
    const h = harness();
    addDim(h, "d1");
    await run(h.session, dimOverrideCommand, ["Clear"]);
    expect(h.echoes.join(" ")).toMatch(/Nothing to clear/);
  });
});

describe("what it refuses, and what it says", () => {
  it("refuses a selection with no dimensions in it, and names why", async () => {
    const h = harness();
    h.drawing.add({
      id: "l1",
      layerId: h.drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      type: "line",
      a: { x: 0, y: 0 },
      b: { x: 1, y: 1 },
    });
    h.drawing.setSelection(["l1"]);
    await run(h.session, dimOverrideCommand, []);
    expect(h.echoes.join(" ")).toMatch(/No dimensions in the selection/);
  });

  it("⚠ opens each prompt at the RESOLVED value, not at the raw style's", async () => {
    // The default has to be what the dimension DRAWS with today — style plus any
    // override already on it. Offering the raw style's value would advertise a
    // number the drafter can see is not what is on screen, which is the
    // `<ByLayer>` defect in a third set of clothes.
    const h = harness();
    addDim(h, "d1");
    await run(h.session, dimOverrideCommand, ["Symbols", "Size", "4.5"]);

    const running = h.session.run(dimOverrideCommand);
    for (const l of ["Symbols", "Size"]) {
      await settle();
      h.session.submitText(l);
    }
    await settle();
    expect(h.session.pendingPrompt?.prompt).toBe("Arrow size <4.5000>");
    h.session.cancel();
    await settle();
    h.session.submitText("");
    await settle();
    await running;
  });

  it("refuses a text height of zero, which would draw no text at all", async () => {
    const h = harness();
    const id = addDim(h, "d1");
    await run(h.session, dimOverrideCommand, ["Text", "Height", "0", "7"]);
    expect(dimOf(h, id).overrides?.textHeight).toBe(7);
    expect(h.echoes.join(" ")).toMatch(/greater than/);
  });

  it("⚠ DISTINGUISHES 'follow the drawing' from ZERO decimal places", async () => {
    // §8.3's field comment: null is not 0. Both are reachable and they differ.
    const h = harness();
    const id = addDim(h, "d1");
    await run(h.session, dimOverrideCommand, ["Units", "Places", "0"]);
    expect(dimOf(h, id).overrides?.decimalPlaces).toBe(0);
    expect(h.drawing.dimStyleFor(dimOf(h, id)).decimalPlaces).toBe(0);

    await run(h.session, dimOverrideCommand, ["Units", "Places", "Drawing"]);
    // ⚠ **Asserted on the RESOLVED value, and the stored one is now ABSENT.**
    // The shipped style already says null, so `withOverride` REMOVES the key
    // rather than freezing the field at a value that merely matches today —
    // which is the whole of §8.3's "remaining a member of its style". The two
    // claims are different and this test used to make only the storage one.
    expect(h.drawing.dimStyleFor(dimOf(h, id)).decimalPlaces).toBeNull();
    expect(dimOf(h, id).overrides?.decimalPlaces).toBeUndefined();
  });
});
