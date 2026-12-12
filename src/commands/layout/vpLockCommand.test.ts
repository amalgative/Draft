import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeViewportFields, PAPER_SIZES } from "../../engine/scene/layout";
import { DEFAULT_APPEARANCE, type ViewportEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { vpLockCommand } from "./layoutCommands";

/**
 * VPLOCK (spec.md §9) — and the mixed-selection weakness it had.
 *
 * ⚠ **A TOGGLE IS ONLY WELL DEFINED WHEN THE SELECTION AGREES.** This read
 * `!viewports[0].locked` whatever the selection held, so four windows of which
 * two were locked got an answer that depended on which was picked first, and were
 * still mixed afterwards. It was noticed while building `MVIEW On/Off` next door
 * and deliberately NOT fixed in passing — a defect found while doing something
 * else deserves its own decision.
 *
 * ⚠ **The resolution differs from MVIEW's on purpose.** MVIEW's On/Off name a
 * STATE a drafter wants; VPLOCK names an ACTION — "protect this scale" — and for
 * a selection that agrees, the action is not in doubt. So it asks ONLY when it
 * genuinely cannot tell, and the common single-viewport case keeps its one
 * keystroke. The command had no test of its own before this file.
 */

function harness() {
  const drawing = new Drawing("d1", "D");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  const layout = drawing.addLayout("S", PAPER_SIZES["ARCH-D"].size);
  drawing.setActiveSpace(layout.id);
  return { drawing, session, log };
}

function addVp(drawing: Drawing, id: string, x: number, locked = false) {
  const vp: ViewportEntity = {
    id,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(x, 8), 6, 4, { target: pt(0, 0), scale: 1 }),
    locked,
  };
  drawing.add(vp);
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(session: CommandSession, script: string[] = []) {
  const running = session.run(vpLockCommand);
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
  session.cancel();
  await running;
}

const isLocked = (d: Drawing, id: string) =>
  (d.get(id) as ViewportEntity | undefined)?.locked;

describe("VPLOCK toggles a selection that AGREES, without asking", () => {
  it("locks one unlocked viewport", async () => {
    const { drawing, session } = harness();
    addVp(drawing, "a", 10);
    drawing.setSelection(["a"]);
    await run(session);
    expect(isLocked(drawing, "a")).toBe(true);
  });

  it("unlocks one locked viewport", async () => {
    const { drawing, session } = harness();
    addVp(drawing, "a", 10, true);
    drawing.setSelection(["a"]);
    await run(session);
    expect(isLocked(drawing, "a")).toBe(false);
  });

  it("toggles TWO that agree, still without asking", async () => {
    // ⚠ The case that says the prompt is conditional rather than always there:
    // no keyword is typed and both still flip.
    const { drawing, session } = harness();
    addVp(drawing, "a", 10);
    addVp(drawing, "b", 20);
    drawing.setSelection(["a", "b"]);
    await run(session);
    expect([isLocked(drawing, "a"), isLocked(drawing, "b")]).toEqual([true, true]);
  });
});

describe("VPLOCK ASKS when the selection disagrees", () => {
  it("locks them all when told Lock", async () => {
    const { drawing, session } = harness();
    addVp(drawing, "a", 10, true);
    addVp(drawing, "b", 20, false);
    drawing.setSelection(["a", "b"]);
    await run(session, ["Lock"]);
    expect([isLocked(drawing, "a"), isLocked(drawing, "b")]).toEqual([true, true]);
  });

  it("unlocks them all when told Unlock", async () => {
    const { drawing, session } = harness();
    addVp(drawing, "a", 10, true);
    addVp(drawing, "b", 20, false);
    drawing.setSelection(["a", "b"]);
    await run(session, ["Unlock"]);
    expect([isLocked(drawing, "a"), isLocked(drawing, "b")]).toEqual([false, false]);
  });

  it("⚠ gives the SAME answer whichever was picked first", async () => {
    // The defect itself. Before this, the result was `!viewports[0].locked`, so
    // reversing the selection order reversed the outcome — and a fixture whose
    // viewports AGREED could not have caught it.
    const first = harness();
    addVp(first.drawing, "a", 10, true);
    addVp(first.drawing, "b", 20, false);
    first.drawing.setSelection(["a", "b"]);
    await run(first.session, ["Lock"]);

    const second = harness();
    addVp(second.drawing, "a", 10, true);
    addVp(second.drawing, "b", 20, false);
    second.drawing.setSelection(["b", "a"]);
    await run(second.session, ["Lock"]);

    expect([isLocked(first.drawing, "a"), isLocked(first.drawing, "b")]).toEqual(
      [isLocked(second.drawing, "a"), isLocked(second.drawing, "b")],
    );
  });

  it("leaves them ALL THE SAME afterwards, which a toggle did not", async () => {
    const { drawing, session } = harness();
    addVp(drawing, "a", 10, true);
    addVp(drawing, "b", 20, false);
    addVp(drawing, "c", 30, false);
    drawing.setSelection(["a", "b", "c"]);
    await run(session, ["Lock"]);
    expect(new Set([isLocked(drawing, "a"), isLocked(drawing, "b"), isLocked(drawing, "c")]).size)
      .toBe(1);
  });
});

describe("VPLOCK reports what changed", () => {
  it("counts the ones already in that state apart", async () => {
    const { drawing, session, log } = harness();
    addVp(drawing, "a", 10, true);
    addVp(drawing, "b", 20, false);
    drawing.setSelection(["a", "b"]);
    await run(session, ["Lock"]);
    // ⚠ Reworded 2026-08-26: `viewport(s)` was the parenthesised-`s` dodge,
    // which does not survive translation, and the count and the tail were
    // one sentence a plural rule cannot reach. Two sentences now, each
    // through `tPlural`. **The CLAIM is unchanged** — that is the point of
    // the case: the ones that changed are reported apart from the ones
    // already in that state.
    expect(log.join("\n")).toMatch(/1 viewport locked\. 1 was already locked\./);
  });

  it("⚠ can never report 'nothing changed', and that is why there is no such branch", () => {
    // I wrote one, by symmetry with `MVIEW On/Off`. **My own test could not reach
    // it**: a selection that AGREES derives `locked` as the inverse of what they
    // all are, so every one changes; a selection that DISAGREES has at least one
    // in the other state. `changing` is never empty, so the branch was dead the
    // moment it was written and is deleted.
    //
    // Asserted as a property of the two inputs rather than by driving, because
    // there is no input that reaches it — which is exactly the claim.
    const derive = (states: boolean[], chosen?: boolean) => {
      const uniform = new Set(states).size === 1;
      const target = uniform ? !states[0] : chosen!;
      return states.filter((s) => s !== target).length;
    };
    expect(derive([false, false])).toBe(2);
    expect(derive([true, true])).toBe(2);
    expect(derive([true, false], true)).toBe(1);
    expect(derive([true, false], false)).toBe(1);
  });
});
