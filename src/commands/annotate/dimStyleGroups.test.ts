import { beforeEach, describe, expect, it } from "vitest";
import { dimStyleCommand } from "./dimCommands";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { useSettingsStore } from "../../state/settingsStore";
import { DEFAULT_SNAPS } from "../../engine/snap/snap";
import { history } from "../../engine/commands/history";
import { historyFor } from "../../engine/commands/historyFor";
import { defaultDimStyles } from "../../engine/scene/dimStyle";
import type { CommandDef } from "../types";

/**
 * §8.3's dimension style, on the surface that edits one (spec.md §8.3, §8.6,
 * §8.7, §8.10, §8.11).
 *
 * ⚠ **§8.3 SPECIFIES NINETEEN PROPERTIES AND DIMSTYLE REACHED FOUR.** The other
 * fifteen were fixed at `defaultDimStyles()` and changeable by nothing, while
 * every one of them was READ on each render — the thirteenth one-way door found
 * in this project and much the widest, since `Layout.paper` and `viewport.on`
 * were each a single field.
 *
 * ⚠ **EVERY VALUE BELOW DIFFERS FROM ITS DEFAULT AND FROM ITS SIBLINGS**, and
 * that is the whole design of the fixture rather than decoration. Two things
 * would otherwise pass while broken: a group that dropped a field entirely
 * (because the default and the "new" value are the same number), and a group that
 * wrote a field's value into its NEIGHBOUR — `extensionOvershoot`/
 * `extensionOffset`, `lineColor`/`textColor` and `prefix`/`suffix` are three
 * pairs of similar axes, which is the trap this project has now hit six times.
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

/** DIMSTYLE Edit on Standard, then whatever group answers follow, then eXit. */
const edit = (...answers: string[]) => ["Edit", "Standard", ...answers, ""];

const styleOf = (h: ReturnType<typeof harness>) => h.drawing.dimStyles()[0];

/** The shipped defaults, so a test can say "this is not what it started as". */
const SHIPPED = defaultDimStyles()[0];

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

describe("§8.3's Lines group", () => {
  it("sets both extension-line distances, and does not confuse them", async () => {
    // ⚠ 1.25 and 0.75 rather than one number twice: the two are asked one after
    // the other and a group writing the first answer into both fields — or
    // swapping them — is exactly the shape that survives a symmetric fixture.
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Lines", "1.25", "0.75", "#ff0000", "0.35", "12"));
    const s = styleOf(h);
    expect(s.extensionOvershoot).toBe(1.25);
    expect(s.extensionOffset).toBe(0.75);
    expect(s.extensionOvershoot).not.toBe(SHIPPED.extensionOvershoot);
    expect(s.extensionOffset).not.toBe(SHIPPED.extensionOffset);
  });

  it("sets the line colour, and ByLayer is the way back to null", async () => {
    const h = harness();
    expect(SHIPPED.lineColor).toBeNull();
    await run(h.session, dimStyleCommand, edit("Lines", "1.25", "0.75", "#ff0000", "0.35", "12"));
    expect(styleOf(h).lineColor).toBe("#ff0000");

    await run(h.session, dimStyleCommand, edit("Lines", "1.25", "0.75", "ByLayer", "0.35", "12"));
    // §8.3: null IS ByLayer. A colour prompt that could not get back to it would
    // be a one-way door of its own, inside the fix for a one-way door.
    expect(styleOf(h).lineColor).toBeNull();
  });

  it("accepts a bare hex and adds the hash, as every other colour prompt does", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Lines", "1.25", "0.75", "00ff00", "0.35", "12"));
    expect(styleOf(h).lineColor).toBe("#00ff00");
  });

  it("sets the lineweight, and ByLayer is the way back to null", async () => {
    const h = harness();
    expect(SHIPPED.lineweight).toBeNull();
    await run(h.session, dimStyleCommand, edit("Lines", "1.25", "0.75", "#ff0000", "0.35", "12"));
    expect(styleOf(h).lineweight).toBe(0.35);

    await run(h.session, dimStyleCommand, edit("Lines", "1.25", "0.75", "#ff0000", "ByLayer", "12"));
    expect(styleOf(h).lineweight).toBeNull();
  });

  it("sets §8.10's baseline spacing, which DIMBASELINE reads on every stack", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Lines", "1.25", "0.75", "#ff0000", "0.35", "12"));
    expect(styleOf(h).baselineSpacing).toBe(12);
    expect(styleOf(h).baselineSpacing).not.toBe(SHIPPED.baselineSpacing);
  });

  it("refuses a baseline spacing of zero, which would stack every line on one", async () => {
    const h = harness();
    await run(
      h.session,
      dimStyleCommand,
      edit("Lines", "1.25", "0.75", "#ff0000", "0.35", "0", "12"),
    );
    expect(styleOf(h).baselineSpacing).toBe(12);
    expect(h.echoes.join(" ")).toMatch(/greater than zero/);
  });

  it("refuses a NEGATIVE overshoot without refusing a zero one", async () => {
    // ⚠ Zero is legitimate — an extension line stopping exactly at the dimension
    // line — so the guard is `>= 0` and a fixture that only tried a negative
    // could not tell that from `> 0`.
    const h = harness();
    await run(
      h.session,
      dimStyleCommand,
      edit("Lines", "-1", "0", "0.75", "#ff0000", "0.35", "12"),
    );
    expect(h.echoes.join(" ")).toMatch(/cannot be negative/);
    expect(styleOf(h).extensionOvershoot).toBe(0);
  });
});

describe("§8.3's Symbols and arrows group", () => {
  it("sets the arrowhead, the size and the centre mark, all three distinct", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Symbols", "Tick", "2.25", "0.4"));
    const s = styleOf(h);
    expect(s.arrow).toBe("tick");
    expect(s.arrowSize).toBe(2.25);
    expect(s.centerMarkSize).toBe(0.4);
    expect(s.centerMarkSize).not.toBe(SHIPPED.centerMarkSize);
  });

  it("takes a centre mark of ZERO, which radialGeometry reads as 'none'", async () => {
    // `radialGeometry.ts` tests `centerMarkSize > 0` before drawing one, so zero
    // is the existing way to say no mark. A validator refusing it would have made
    // that branch unreachable from the surface that sets the field.
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Symbols", "Tick", "2.25", "0"));
    expect(styleOf(h).centerMarkSize).toBe(0);
  });

  it("SHOWS THE CURRENT ARROWHEAD as its default, which it used to get wrong", async () => {
    // ⚠ The prompt read `Arrowhead <Closed>` whatever the style was. Enter did
    // the right thing — it fell through to the current arrow — so the defect was
    // in the SENTENCE: a style drawn with architectural ticks told the drafter
    // that Enter would give a closed filled head. `propertiesCommand.ts`'s
    // `<ByLayer>` defect with its two halves swapped.
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Symbols", "Tick", "2.25", "0.4"));
    expect(styleOf(h).arrow).toBe("tick");

    const running = h.session.run(dimStyleCommand);
    for (const l of ["Edit", "Standard", "Symbols"]) {
      await settle();
      h.session.submitText(l);
    }
    await settle();
    expect(h.session.pendingPrompt?.prompt).toBe("Arrowhead <Tick>");
    // Escape abandons the GROUP and returns to the loop by design, so the
    // command needs an explicit eXit before it finishes.
    h.session.cancel();
    await settle();
    h.session.submitText("");
    await settle();
    await running;
  });

  it("keeps the current arrowhead when Enter takes that default", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Symbols", "Dot", "2.25", "0.4"));
    expect(styleOf(h).arrow).toBe("dot");
    // An empty answer at the arrowhead prompt, then two more values — so the
    // group still reaches its commit and the assertion is about the ARROW rather
    // than about the command having stopped early.
    await run(h.session, dimStyleCommand, edit("Symbols", "", "3.5", "0.4"));
    expect(styleOf(h).arrow).toBe("dot");
    expect(styleOf(h).arrowSize).toBe(3.5);
  });
});

describe("§8.3's Text group", () => {
  it("sets all six, and the colour does not leak from the Lines group", async () => {
    const h = harness();
    await run(
      h.session,
      dimStyleCommand,
      edit("Text", "Standard", "4.5", "#0000ff", "Centered", "Centered", "1.75", "Horizontal"),
    );
    const s = styleOf(h);
    expect(s.textHeight).toBe(4.5);
    expect(s.textColor).toBe("#0000ff");
    expect(s.textPlacement).toBe("centered");
    expect(s.textGap).toBe(1.75);
    expect(s.angularTextHorizontal).toBe(true);
    // ⚠ The Lines group was never run here, so a Text group writing into
    // `lineColor` — the neighbouring field with the identical prompt shape —
    // shows up as this staying null.
    expect(s.lineColor).toBeNull();
  });

  it("sets the text STYLE the dimension draws with", async () => {
    // A second text style, so "assigns the chosen one" and "assigns the only
    // one there is" are different claims.
    const h = harness();
    h.drawing.setTextStyles([
      ...h.drawing.textStyles(),
      { ...h.drawing.textStyles()[0], id: "Notes", name: "Notes" },
    ]);
    await run(
      h.session,
      dimStyleCommand,
      edit("Text", "Notes", "4.5", "#0000ff", "Centered", "Centered", "1.75", "Horizontal"),
    );
    expect(styleOf(h).textStyleId).toBe("Notes");
    expect(styleOf(h).textStyleId).not.toBe(SHIPPED.textStyleId);
  });

  it("refuses a text style the drawing does not have", async () => {
    const h = harness();
    await run(
      h.session,
      dimStyleCommand,
      edit("Text", "Nonesuch", "Standard", "4.5", "#0000ff", "Centered", "Centered", "1.75", "Horizontal"),
    );
    expect(h.echoes.join(" ")).toMatch(/No text style named "Nonesuch"/);
    expect(styleOf(h).textHeight).toBe(4.5);
  });

  it("moves the text placement BOTH ways, so it is a choice and not a switch", async () => {
    const h = harness();
    await run(
      h.session,
      dimStyleCommand,
      edit("Text", "Standard", "4.5", "#0000ff", "Centered", "Centered", "1.75", "Horizontal"),
    );
    expect(styleOf(h).textPlacement).toBe("centered");
    await run(
      h.session,
      dimStyleCommand,
      edit("Text", "Standard", "4.5", "#0000ff", "Above", "Centered", "1.75", "Horizontal"),
    );
    expect(styleOf(h).textPlacement).toBe("above");
  });
});

describe("§8.3's Fit group", () => {
  it("sets each of the three, and none of them is the shipped default twice", async () => {
    const h = harness();
    expect(SHIPPED.fit).toBe("both-outside");

    await run(h.session, dimStyleCommand, edit("Fit", "Text"));
    expect(styleOf(h).fit).toBe("text-outside");

    await run(h.session, dimStyleCommand, edit("Fit", "Arrows"));
    expect(styleOf(h).fit).toBe("arrows-outside");

    await run(h.session, dimStyleCommand, edit("Fit", "Both"));
    expect(styleOf(h).fit).toBe("both-outside");
  });
});

describe("§8.3's Primary units group", () => {
  it("sets the decimal places", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Units", "3", "R", "mm"));
    expect(styleOf(h).decimalPlaces).toBe(3);
  });

  it("⚠ DISTINGUISHES 'follow the drawing' from ZERO PLACES", async () => {
    // §8.3 and the field's own comment both say null is not 0: null means follow
    // the drawing's units, and conflating them makes every dimension in a
    // four-decimal drawing read as a whole number. Both are reachable and they
    // are different values.
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Units", "0", "R", "mm"));
    expect(styleOf(h).decimalPlaces).toBe(0);

    await run(h.session, dimStyleCommand, edit("Units", "Drawing", "R", "mm"));
    expect(styleOf(h).decimalPlaces).toBeNull();
  });

  it("refuses a fractional number of decimal places", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Units", "2.5", "3", "R", "mm"));
    expect(h.echoes.join(" ")).toMatch(/whole number of decimal places/);
    expect(styleOf(h).decimalPlaces).toBe(3);
  });

  it("sets §8.7's prefix and suffix, and does not swap them", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Units", "3", "R", "mm"));
    expect(styleOf(h).prefix).toBe("R");
    expect(styleOf(h).suffix).toBe("mm");
  });

  it("clears an affix with None, which an empty Enter cannot do", async () => {
    // ⚠ An empty string is the ORDINARY value for a prefix, so Enter has to mean
    // "keep what is there" — it takes the default, and a default that was not the
    // current value would be the `<ByLayer>` defect again. `None` is the clear.
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Units", "3", "R", "mm"));
    expect(styleOf(h).prefix).toBe("R");

    // Enter KEEPS it.
    await run(h.session, dimStyleCommand, edit("Units", "3", "", "mm"));
    expect(styleOf(h).prefix).toBe("R");

    // None CLEARS it, and leaves the suffix alone.
    await run(h.session, dimStyleCommand, edit("Units", "3", "None", "mm"));
    expect(styleOf(h).prefix).toBe("");
    expect(styleOf(h).suffix).toBe("mm");
  });
});

describe("§8.11's leader landing", () => {
  it("is reachable, and `leaDer` is not swallowed by `Lines`", async () => {
    // ⚠ THE ONE REAL AMBIGUITY IN THE KEYWORD SET: "leader" and "lines" both
    // begin with L, so a first-letter dispatch routes the typed word "leader"
    // into the Lines group — where the first prompt is a distance and would
    // quietly accept this answer as an extension overshoot.
    const h = harness();
    await run(h.session, dimStyleCommand, edit("leader", "5.5"));
    expect(styleOf(h).leaderLanding).toBe(5.5);
    expect(styleOf(h).leaderLanding).not.toBe(SHIPPED.leaderLanding);
    // The evidence it did NOT go to Lines: that group's first field is untouched.
    expect(styleOf(h).extensionOvershoot).toBe(SHIPPED.extensionOvershoot);
  });

  it("takes the capital-letter shorthand D, which is what the prompt shows", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, edit("D", "5.5"));
    expect(styleOf(h).leaderLanding).toBe(5.5);
  });

  it("still gives L to Lines", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, edit("L", "1.25", "0.75", "#ff0000", "0.35", "12"));
    expect(styleOf(h).extensionOvershoot).toBe(1.25);
    expect(styleOf(h).leaderLanding).toBe(SHIPPED.leaderLanding);
  });
});

describe("the group loop itself", () => {
  it("RE-READS the style between passes, so the second pass shows the first's work", async () => {
    // ⚠ The loop edits the style, so a captured copy is stale from the second
    // pass on and every default would advertise the pre-edit value. SPLINEDIT
    // documents the same trap on the entity it edits.
    const h = harness();
    const running = h.session.run(dimStyleCommand);
    for (const l of ["Edit", "Standard", "Symbols", "Dot", "2.25", "0.4", "Symbols"]) {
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

  it("takes SEVERAL groups in one invocation", async () => {
    const h = harness();
    await run(
      h.session,
      dimStyleCommand,
      edit("Fit", "Text", "leader", "5.5", "Symbols", "Tick", "2.25", "0.4"),
    );
    const s = styleOf(h);
    expect(s.fit).toBe("text-outside");
    expect(s.leaderLanding).toBe(5.5);
    expect(s.arrow).toBe("tick");
  });

  it("makes each group its OWN undo step", async () => {
    // Per group rather than per command, which is SPLINEDIT's shape: a drafter
    // who changes the fit and then regrets the arrowheads should not lose both.
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Fit", "Text", "Symbols", "Tick", "2.25", "0.4"));
    expect(styleOf(h).fit).toBe("text-outside");
    expect(styleOf(h).arrow).toBe("tick");

    historyFor(h.drawing).undo();
    expect(styleOf(h).arrow).toBe(SHIPPED.arrow);
    expect(styleOf(h).fit).toBe("text-outside");

    historyFor(h.drawing).undo();
    expect(styleOf(h).fit).toBe(SHIPPED.fit);
  });

  it("NAMES THE GROUP in the history label, so six edits are not six identical rows", async () => {
    // A step's label has no type and nothing else in this suite would catch it —
    // three defects on this branch have been in a panel rather than on the canvas.
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Fit", "Text", "Symbols", "Tick", "2.25", "0.4"));
    const labels = historyFor(h.drawing).entries().map((e) => e.label);
    expect(labels).toContain("Dimension style fit");
    expect(labels).toContain("Dimension style arrows");
  });

  it("abandons only the group being answered, and stays in the loop", async () => {
    // ⚠ **ONE `cancel()` IS NOT ONE ESCAPE KEYPRESS, and driving the real app is
    // what established the difference.** A keypress with the input empty fires
    // `session.cancel()` TWICE — `CommandLine`'s handler and `App.tsx`'s window
    // handler both call it — so the group is abandoned AND the re-posted prompt
    // is cancelled, and the command exits. With text in the input the first
    // handler clears the text instead, one cancel lands, and the loop survives.
    // This test is about the ONE-cancel behaviour, which is what the loop
    // promises; the double-fire is a pre-existing defect recorded in §10.2.
    const h = harness();
    const running = h.session.run(dimStyleCommand);
    for (const l of ["Edit", "Standard", "Symbols", "Tick", "2.25", "0.4", "Fit"]) {
      await settle();
      h.session.submitText(l);
    }
    await settle();
    // One cancel, at the Fit prompt.
    h.session.cancel();
    await settle();

    // The abandoned group changed nothing...
    expect(styleOf(h).fit).toBe(SHIPPED.fit);
    // ...the group committed before it is untouched...
    expect(styleOf(h).arrow).toBe("tick");
    expect(styleOf(h).arrowSize).toBe(2.25);
    // ...and the command is STILL RUNNING, back at the group prompt.
    expect(h.session.pendingPrompt?.prompt).toMatch(/^Style "Standard" \[/);

    h.session.submitText("");
    await settle();
    await running;
  });

  it("leaves on an empty Enter, which is what the prompt's <eXit> promises", async () => {
    const h = harness();
    const running = h.session.run(dimStyleCommand);
    for (const l of ["Edit", "Standard"]) {
      await settle();
      h.session.submitText(l);
    }
    await settle();
    expect(h.session.pendingPrompt?.prompt).toBe(
      'Style "Standard" [Lines/Symbols/Text/Fit/Units/leaDer/eXit]',
    );
    h.session.submitText("");
    await settle();
    await running;
    // ⚠ The command is FINISHED, not merely idle at another prompt — an `eXit`
    // that fell through to a group would leave a prompt pending here.
    expect(h.session.pendingPrompt ?? null).toBeNull();
  });

  it("refuses a word that is not one of the six", async () => {
    const h = harness();
    await run(h.session, dimStyleCommand, edit("Sideways", "Fit", "Text"));
    expect(h.echoes.join(" ")).toMatch(// ⚠ Reworded 2026-08-26: the option list is TYPED vocabulary and is
      // substituted whole now, so the sentence around it moves and the words
      // a drafter enters do not.
      /Answer one of: Lines, Symbols, Text, Fit, Units, leaDer, eXit/);
    expect(styleOf(h).fit).toBe("text-outside");
  });
});
