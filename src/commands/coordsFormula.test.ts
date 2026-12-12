import { beforeEach, describe, expect, it } from "vitest";
import { parseInput } from "./coords";
import { parseLength } from "../engine/units/units";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { lineCommand } from "./draw/line";
import { textCommand } from "./draw/textCommands";
import { useSettingsStore } from "../state/settingsStore";

/**
 * ⚠ TEXT asks for a BOX by default since 2026-09-29 (spec.md §8.2's ruling) —
 * a first corner, then the opposite one. This file drives the SINGLE-LINE path
 * (point, height, rotation), so it says so rather than relying on a default
 * that is no longer that path. `textBoxCommand.test.ts` drives the box.
 */
beforeEach(() => useSettingsStore.getState().setDrafting({ textSingleLine: true }));

/**
 * The calculator AT A PROMPT (`MESSAGE_TO_BUILD.md` (removed 2026-10-27; in git history) §11.1).
 *
 * `formula.test.ts` owns the evaluator. This file owns the SEAM: that `=`
 * reaches every numeric component `parseInput` reads, that the two parsing
 * languages stay separate at the branch, and that the places it deliberately
 * does NOT reach are refusals rather than accidents.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("⚠ a formula is accepted wherever a number is", () => {
  it("as a direct distance", () => {
    expect(parseInput("=1200/3")).toEqual({ kind: "distance", value: 400 });
  });

  it("per COMPONENT of an absolute coordinate, mixed with plain numbers", () => {
    expect(parseInput("=1200/3,=50*2")).toEqual({
      kind: "absolute",
      point: { x: 400, y: 100 },
    });
    expect(parseInput("=1200/3,20")).toEqual({
      kind: "absolute",
      point: { x: 400, y: 20 },
    });
  });

  it("in the relative form, and in Z", () => {
    expect(parseInput("@=5*2,=5*3")).toEqual({ kind: "relative", dx: 10, dy: 15 });
    expect(parseInput("@1,2,=6/2")).toEqual({ kind: "relative", dx: 1, dy: 2, dz: 3 });
  });

  it("on the DISTANCE side of the polar form", () => {
    const p = parseInput("@=10*2<45");
    expect(p.kind).toBe("polar");
    if (p.kind !== "polar") return;
    expect(p.distance).toBe(20);
    expect(p.angleRad).toBeCloseTo(Math.PI / 4, 12);
  });

  it("and on the rise of the cylindrical form", () => {
    const p = parseInput("@=10*2<45,=9/3");
    expect(p.kind).toBe("polar");
    if (p.kind !== "polar") return;
    expect(p.distance).toBe(20);
    expect(p.dz).toBe(3);
  });
});

describe("⚠⚠ the two languages are chosen by the `=`, never by falling back", () => {
  /**
   * ⚠⚠⚠ The pair the whole design is arranged around, asserted HERE as well as
   * in `formula.test.ts` — because a drafter meets it at a prompt, not at a
   * parser, and this is the layer where a fallback would have been written.
   */
  it("⛔ `14-1/2` is 14.5 at a prompt and `=14-1/2` is 13.5 at the same prompt", () => {
    expect(parseInput("14-1/2")).toEqual({ kind: "distance", value: 14.5 });
    expect(parseInput("=14-1/2")).toEqual({ kind: "distance", value: 13.5 });
  });

  it("⛔ a malformed formula is `none` — it is not resolved to something else", () => {
    for (const s of ["=1/0", "=2+", "=", "=abc", "=(1+2"]) {
      expect(parseInput(s), `${s} was resolved`).toEqual({ kind: "none" });
    }
    expect(parseInput("=1/0,5")).toEqual({ kind: "none" });
  });

  /**
   * ⚠⚠⚠ **THIS TEST REPLACED ONE THAT CLAIMED SOMETHING IT COULD NOT SEE.**
   *
   * `coords.ts` writes the seam as a BRANCH — `isFormula(s) ? evaluate : parse`
   * — and the first version of the test above claimed to pin that choice
   * against the FALLBACK form, `evaluateFormula(s) ?? parseLength(s)`. Rewriting
   * the seam as the fallback left all eleven tests green. The claim was false.
   *
   * It is false because the two forms cannot differ while `parseLength` refuses
   * a leading `=`: the fallback's second arm is only ever reached with a string
   * the first arm already declined, and `parseLength` declines it too. **No
   * behavioural test can tell them apart, and one that says it does is worse
   * than none.** The branch is kept for what it says to a reader at the seam,
   * which is a real reason and not a testable one.
   *
   * What IS testable is the invariant both forms rest on, so that is what this
   * guards. If someone makes `parseLength` tolerant of `=` — the actual risk the
   * old test was gesturing at — it fails HERE, at the source, rather than being
   * missed at the seam.
   */
  it("⛔ `parseLength` refuses a leading `=` — the fact the whole seam rests on", () => {
    for (const s of ["=1200/3", "=1", "=14-1/2", "=", "= 5"]) {
      expect(parseLength(s), `parseLength accepted ${s}`).toBeNull();
    }
    // The control: it is not refusing everything.
    expect(parseLength("1200")).toBe(1200);
    expect(parseLength("14-1/2")).toBe(14.5);
  });
});

describe("⛔ where it deliberately does NOT reach", () => {
  /**
   * ⚠⚠ **ANGLES ARE NOT WIRED TO THE CALCULATOR, and that is a decision.**
   *
   * `parseAngle` reads `45d30'15"` where `'` is MINUTES and `"` is SECONDS; the
   * formula grammar reads the same two marks as FEET and INCHES. One evaluator
   * cannot serve both without being told which dialect it is in, and no call
   * site knows. So the angle side refuses rather than guessing.
   *
   * ⚠ Recorded as a test rather than only as a comment so that closing the gap
   * is a visible change to a stated expectation, not a silent widening.
   */
  it("the angle side of a polar input refuses a formula", () => {
    expect(parseInput("@10<=45*2")).toEqual({ kind: "none" });
    expect(parseInput("@10<45<=30*1")).toEqual({ kind: "none" });
  });

  it("the bare angle lock refuses one too", () => {
    expect(parseInput("<=45*2")).toEqual({ kind: "none" });
    // The control: the lock itself works, so the refusal above is about the
    // formula and not about the form being broken.
    const p = parseInput("<45");
    expect(p.kind).toBe("anglelock");
  });
});

describe("⚠ and it arrives at a real prompt, not just at the parser", () => {
  /**
   * The seam is one alias in `coords.ts`, so a unit test of `parseInput` is
   * most of the proof. This is the rest of it: a running command, a prompt
   * waiting for a point, and a formula typed at it — which is how the feature
   * is actually met.
   */
  it("⛔ LINE takes `=1200/3,=50*2` as its start point", async () => {
    const drawing = new Drawing("d", "D");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });

    const running = session.run(lineCommand);
    await settle();
    session.submitText("=1200/3,=50*2");
    await settle();
    session.submitText("=1200/3+100,=50*2");
    await settle();
    session.submitText("");
    await running;

    // ⚠ `type`, not `kind` — the first version of this filtered on `kind`,
    // matched nothing, and reported "no line was drawn". An A/B control typing
    // plain `400,100` at the same prompt drew a line too, which is what showed
    // the failure was the reader and not the feature.
    const lines = [...drawing.all()].filter((e) => e.type === "line");
    expect(lines.length, "no line was drawn — the formula never reached geometry").toBe(1);
    const line = lines[0];
    if (line.type !== "line") throw new Error("unreachable");
    // ⚠ The ANSWERS, not the expressions: `=1200/3` and `=1200/3+100` are only
    // a feature if a coordinate 400 and 500 units out is what ends up stored.
    expect(line.a).toMatchObject({ x: 400, y: 100 });
    expect(line.b).toMatchObject({ x: 500, y: 100 });
  });

  /**
   * ⚠⚠⚠ **THE BOUNDARY THAT KEEPS spec.md §17.1 TRUE, asserted rather than
   * asserted-in-a-comment.**
   *
   * §17.1 refuses formulas in table cells, because *"arithmetic in a cell is a
   * second way for geometry to depend on a number"* and Draft has exactly one
   * dependency graph. `formula.ts` argues it does not contradict that rule: a
   * calculator evaluates at INPUT and stores a number, while a cell formula
   * would have to keep living.
   *
   * Half that argument is about intent and cannot be tested. **The half that
   * can is this: text entry does not go through `parseInput` at all**, so a
   * TEXT entity reading `=1+1` stays the four characters a drafter typed. It
   * resolves through `submitTextEdit`, a different door.
   *
   * ⚠ If someone later routes text through the coordinate parser "for
   * consistency", this fails — which is the whole point of writing it down as a
   * test instead of as a paragraph.
   */
  it("⛔ TEXT does not evaluate — `=1+1` is stored as the string a drafter typed", async () => {
    const drawing = new Drawing("d", "D");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });

    const running = session.run(textCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("");
    await settle();
    session.submitText("");
    await settle();
    // The editor door, not the command line one.
    session.submitTextEdit("=1+1");
    await running;

    const texts = [...drawing.all()].filter((e) => e.type === "text");
    expect(texts.length, "TEXT drew nothing — the harness, not the claim").toBe(1);
    const text = texts[0];
    if (text.type !== "text") throw new Error("unreachable");
    expect(text.content).toBe("=1+1");
  });
});
