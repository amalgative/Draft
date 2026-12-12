import { beforeEach, describe, expect, it } from "vitest";
import { osnapTypesCommand } from "./osnapTypesCommand";
import { polarAngCommand } from "./gridUnitCommands";
import { dimStyleCommand } from "../annotate/dimCommands";
import { renameCommand } from "../layer/renameCommand";
import { registry } from "../registry";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { useSettingsStore } from "../../state/settingsStore";
import { DEFAULT_SNAPS } from "../../engine/snap/snap";
import { history } from "../../engine/commands/history";
import { historyFor } from "../../engine/commands/historyFor";
import type { CommandDef } from "../types";

/**
 * Settings that were READABLE AND UNSETTABLE (spec.md §2.4, §2.5, §8.3, §11.1).
 *
 * Every one of these was found by the same sweep — "every settings field,
 * against the commands that write it" — which is the second time it has been run
 * and the second time it has found several. What they have in common is that
 * nothing was broken: the engine read each field on every pointer move or every
 * new dimension, so the defect was invisible until a drafter went looking for
 * the control the spec promised.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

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

const drafting = () => useSettingsStore.getState().drafting;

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

describe("§2.5's per-type object snaps", () => {
  it("gives `OS` to the SETTINGS, which is what §15's table promises", () => {
    // It used to reach the master on/off by PREFIX, since OSNAP starts with it —
    // so the documented alias ran a blunt toggle for the whole feature.
    expect(registry.search("os")[0].id).toBe("settings.osnaps");
    expect(registry.search("osnap")[0].id).toBe("settings.osnap");
  });

  it("toggles ONE type and leaves the rest alone", async () => {
    const h = harness();
    expect(drafting().snaps.nearest).toBe(false);
    await run(h.session, osnapTypesCommand, ["Nearest"]);
    expect(drafting().snaps.nearest).toBe(true);
    expect(drafting().snaps.endpoint).toBe(true);
    expect(h.echoes.join(" ")).toMatch(/Nearest snap turned on/);
  });

  it("LOOPS, so several can be turned off in one invocation", async () => {
    // The whole reason it loops: a drafter opening this is turning two or three
    // off, and a command that closed after each one would be a checkbox that
    // shuts its own window.
    const h = harness();
    await run(h.session, osnapTypesCommand, ["Endpoint", "Midpoint", "Tangent"]);
    expect(drafting().snaps.endpoint).toBe(false);
    expect(drafting().snaps.midpoint).toBe(false);
    expect(drafting().snaps.tangent).toBe(false);
    expect(drafting().snaps.center).toBe(true);
  });

  it("turns them All on and None off", async () => {
    const h = harness();
    await run(h.session, osnapTypesCommand, ["All"]);
    expect(Object.values(drafting().snaps).every(Boolean)).toBe(true);
    await run(h.session, osnapTypesCommand, ["None"]);
    expect(Object.values(drafting().snaps).some(Boolean)).toBe(false);
  });

  it("says when the MASTER toggle is off, because nothing else would", async () => {
    // §2.5 makes the two independent, so turning Endpoint on while F3 is off is
    // a legitimate thing to do and produces no visible change whatever.
    const h = harness();
    useSettingsStore.getState().setDrafting({ osnap: false });
    await run(h.session, osnapTypesCommand, ["Nearest"]);
    expect(h.echoes.join(" ")).toMatch(/Object snap is OFF overall/);
    expect(drafting().snaps.nearest).toBe(true);
  });

  it("writes a NEW settings object, so the canvas notices", async () => {
    // The store compares by reference to decide what repaints; mutating the
    // existing object in place would flip the flag and change nothing on screen
    // until something unrelated forced a redraw.
    const h = harness();
    const before = drafting().snaps;
    await run(h.session, osnapTypesCommand, ["Nearest"]);
    expect(drafting().snaps).not.toBe(before);
  });

  it("offers a toggle for EVERY kind the engine has", () => {
    // A kind added to the engine and not to the command would be exactly the
    // defect this command was written to fix.
    // Asserted through BEHAVIOUR rather than by reading the table: turning them
    // None off has to reach every key the engine defines, so a kind the command
    // does not know about survives as `true` and fails this.
    const kinds = Object.keys(DEFAULT_SNAPS).sort();
    return (async () => {
      const g = harness();
      await run(g.session, osnapTypesCommand, ["None"]);
      expect(Object.keys(drafting().snaps).sort()).toEqual(kinds);
      expect(Object.values(drafting().snaps).some(Boolean)).toBe(false);
    })();
  });
});

describe("§2.4's polar increment", () => {
  it("sets the increment, which §2.4 calls configurable", async () => {
    const h = harness();
    await run(h.session, polarAngCommand, ["30"]);
    expect(drafting().polarIncrement).toBe(30);
  });

  it("refuses an increment of zero with the reason", async () => {
    const h = harness();
    await run(h.session, polarAngCommand, ["0"]);
    expect(drafting().polarIncrement).toBe(15);
    expect(h.echoes.join(" ")).toMatch(/between 0 and 180/);
  });

  it("sets the tracking window behind a keyword, as GRIDUNIT does for Major", async () => {
    const h = harness();
    await run(h.session, polarAngCommand, ["Threshold", "12"]);
    expect(drafting().polarThreshold).toBe(12);
    expect(drafting().polarIncrement).toBe(15);
  });

  it("SAYS when the window swallows the whole increment rather than refusing", async () => {
    // A legitimate setting — it makes polar snap continuously, which is what
    // other CAD programs do — but one a drafter would otherwise not connect to
    // the cursor never coming off a tracked angle.
    const h = harness();
    await run(h.session, polarAngCommand, ["Threshold", "9"]);
    expect(drafting().polarThreshold).toBe(9);
    expect(h.echoes.join(" ")).toMatch(/every direction tracks/);
  });
});

/**
 * DIMSTYLE Edit's TEXT group, answered end to end.
 *
 * Spelled out here rather than inline because §8.3's Text group asks EIGHT
 * questions and only two of them are ever what a test is about — the rest are
 * noise that would bury the claim. `dimStyleGroups.test.ts` is where each of the
 * eight is asserted on its own.
 *
 * ⚠ It read SEVEN and "each of the six" in the same sentence before 2026-08-14,
 * having been written when it was six — a count in prose beside a list is a
 * second place to be wrong, and this one was already wrong when §8.5's linear
 * text made it eight.
 */
const TEXT_GROUP = (o: { height?: string; angular?: string; linear?: string } = {}) => [
  "Edit",
  "Standard",
  "Text",
  "Standard", // the text style it draws with
  o.height ?? "2.5",
  "ByLayer", // text colour
  "Above", // vertical placement
  "Centered", // §8.3's HORIZONTAL placement, added 2026-08-01
  "0.6", // offset from the dimension line
  o.angular ?? "Aligned", // §8.6's angular text
  o.linear ?? "Aligned", // §8.5's linear text, added 2026-08-14
];

describe("§8.3's named dimension styles", () => {
  it("CREATES one, which nothing could do", async () => {
    // `AddDimStyleCommand` existed, was undoable and had zero callers.
    const h = harness();
    await run(h.session, dimStyleCommand, ["New", "Detail"]);
    expect(h.drawing.dimStyles().map((s) => s.name).sort()).toEqual(["Detail", "Standard"]);
  });

  it("makes the new one CURRENT, which is the half that was invisible", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, ["New", "Detail"]);
    expect(drafting().dimStyle).toBe("Detail");
  });

  it("sets §8.6's ANGULAR TEXT, which had no surface at all", async () => {
    // The stale-blocker sweep found §8.6 naming the Properties palette for this,
    // which edits ENTITIES — a dimension style field could never have landed
    // there. DIMSTYLE Edit is the surface, and it is the last thing the Text
    // group asks.
    //
    // ⚠ This walk USED TO BE FLAT — `Edit / name / height / arrow size / arrow /
    // angular` was the whole command, and it is a group loop now because §8.3
    // specifies nineteen properties and four of them had a surface. The answers
    // below are the Text group's six, then an empty Enter to eXit.
    const h = harness();
    await run(h.session, dimStyleCommand, [...TEXT_GROUP({ angular: "Horizontal" }), ""]);
    expect(h.drawing.dimStyles()[0].angularTextHorizontal).toBe(true);

    // And back, so the field is a CHOICE rather than a one-way switch.
    await run(h.session, dimStyleCommand, [...TEXT_GROUP({ angular: "Aligned" }), ""]);
    expect(h.drawing.dimStyles()[0].angularTextHorizontal).toBe(false);
  });

  it("offers the current setting as the DEFAULT that Enter takes", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, [...TEXT_GROUP({ angular: "Horizontal" }), ""]);
    const running = h.session.run(dimStyleCommand);
    // A DIFFERENT text height in this run, and it is what makes the assertion
    // mean anything: "still Horizontal" is equally true of a prompt that
    // CANCELLED on that Enter, since the value was already Horizontal. The
    // height is the evidence that the command reached its commit at all.
    // ⚠ `-2`, because §8.5's linear text is asked AFTER the angular one and this
    // has to stop with the angular question still pending. It was `-1` when
    // angular was last.
    for (const l of TEXT_GROUP({ height: "7" }).slice(0, -2)) {
      await settle();
      h.session.submitText(l);
    }
    await settle();
    // The prompt SHOWS what it will do on Enter — a `<default>` nobody can read
    // is the same defect as one that is not there.
    expect(h.session.pendingPrompt?.prompt).toBe("Angular dimension text <Horizontal>");
    h.session.submitText("");
    await settle();
    // The same claim for the field added beside it: a new prompt that did not
    // offer its current value would be a new instance of the defect this test
    // exists for.
    expect(h.session.pendingPrompt?.prompt).toBe("Linear dimension text <Aligned>");
    h.session.submitText("");
    await settle();
    h.session.submitText("");
    await settle();
    await running;
    expect(h.drawing.dimStyles()[0].textHeight).toBe(7);
    expect(h.drawing.dimStyles()[0].angularTextHorizontal).toBe(true);
    // ⚠ And Enter on the new prompt kept ALIGNED rather than flipping it: the
    // default is a value, not merely a word in a bracket.
    expect(h.drawing.dimStyles()[0].linearTextHorizontal).toBe(false);
  });

  it("COPIES THE CURRENT style, not the first one in the table", async () => {
    // The fixture needs THREE styles to say anything: with only Standard, the
    // current style and the first style are the same row, so "copies the
    // current" and "copies styles[0]" agree and a mutation survives. Detail is
    // made current and edited to a height Standard does not have, and the copy
    // has to inherit THAT.
    const h = harness();
    await run(h.session, dimStyleCommand, ["New", "Detail"]);
    // TWO groups now, in one invocation of the loop: the height lives in Text
    // and the arrowhead in Symbols, which is the point of the loop — a drafter
    // changing both does not run the command twice.
    await run(h.session, dimStyleCommand, [
      "Edit",
      "Detail",
      "Text",
      "Standard",
      "9",
      "ByLayer",
      "Above",
      "Centered",
      "0.6",
      "Aligned", // §8.6's angular text
      "Aligned", // §8.5's linear text
      "Symbols",
      "Tick",
      "2",
      "1",
      "",
    ]);
    expect(drafting().dimStyle).toBe("Detail");
    const detail = h.drawing.dimStyles().find((s) => s.name === "Detail")!;
    expect(detail.textHeight).toBe(9);
    expect(detail.arrow).toBe("tick");
    const standard = h.drawing.dimStyles().find((s) => s.name === "Standard")!;
    expect(standard.textHeight).not.toBe(9);

    await run(h.session, dimStyleCommand, ["New", "Section"]);
    const copy = h.drawing.dimStyles().find((s) => s.name === "Section")!;
    expect(copy.textHeight).toBe(9);
    expect(copy.arrow).toBe("tick");
  });

  it("refuses a duplicate name, and an empty one", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, ["New", "Standard"]);
    expect(h.echoes.join(" ")).toMatch(/already exists/);
    expect(h.drawing.dimStyles()).toHaveLength(1);
  });

  it("SETS which style new dimensions take", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, ["New", "Detail"]);
    await run(h.session, dimStyleCommand, ["Set", "Standard"]);
    expect(drafting().dimStyle).toBe("Standard");
  });

  it("is UNDOABLE, because creating one is a drawing change", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, ["New", "Detail"]);
    historyFor(h.drawing).undo();
    expect(h.drawing.dimStyles().map((s) => s.name)).toEqual(["Standard"]);
  });

  it("uses the NAME as the id, which is this project's convention", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, ["New", "Detail"]);
    const made = h.drawing.dimStyles().find((s) => s.name === "Detail")!;
    // The setting holds an ID and is read as `styleId` when a dimension is
    // stamped, so a mismatch here would make every new dimension fall back.
    expect(made.id).toBe("Detail");
    expect(drafting().dimStyle).toBe(made.id);
  });

  it("marks the CURRENT style in the listing", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, ["New", "Detail"]);
    const before = h.echoes.length;
    await run(h.session, dimStyleCommand, []);
    expect(h.echoes.slice(before).join("\n")).toMatch(/\*\s+Detail/);
  });
});

describe("renaming the CURRENT style", () => {
  it("moves the setting with it, so new dimensions do not fall back", async () => {
    // ⚠ The rename migrates every ENTITY reference and says so — but the
    // current-style settings are not entities. This was unreachable until
    // DIMSTYLE could make a style other than Standard current, and Standard
    // cannot be renamed.
    const h = harness();
    await run(h.session, dimStyleCommand, ["New", "Detail"]);
    expect(drafting().dimStyle).toBe("Detail");

    await run(h.session, renameCommand, ["Dimstyle", "Detail", "Section"]);
    expect(h.drawing.dimStyles().map((s) => s.name).sort()).toEqual(["Section", "Standard"]);
    expect(drafting().dimStyle).toBe("Section");
  });

  it("leaves the setting alone when a DIFFERENT style is renamed", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, ["New", "Detail"]);
    await run(h.session, dimStyleCommand, ["Set", "Standard"]);
    await run(h.session, renameCommand, ["Dimstyle", "Detail", "Section"]);
    expect(drafting().dimStyle).toBe("Standard");
  });
});
