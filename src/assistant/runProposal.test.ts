import { describe, expect, it } from "vitest";
import "../commands/registry";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { BridgeDriver } from "../bridge/driver";
import { historyFor } from "../engine/commands/historyFor";
import { serialize } from "../io/amdr";
import { runProposal } from "./runProposal";
import type { Proposal } from "./proposal";

/**
 * §7.3's one safety property, now with something that can actually propose.
 *
 * ⚠⚠ **A REJECTED PROPOSAL MUST LEAVE THE DRAWING AS IT WAS, byte for byte** —
 * and `proposalRejectsCleanly.test.ts` established that "byte for byte" has one
 * honest exception: **`handleSeq` does not rewind**, because §3.11's handles
 * must be monotonic and a rewind would let a later entity mint an id a redo
 * could resurrect. **The exception is excluded explicitly here too**, rather
 * than by comparing something weaker.
 */
const parse = (d: Drawing) => JSON.parse(JSON.stringify(serialize(d))) as Record<string, unknown>;
const snap = (d: Drawing): string => {
  const { handleSeq: _h, ...rest } = parse(d);
  return JSON.stringify(rest);
};

function harness() {
  const drawing = new Drawing("d1", "D1");
  let driver!: BridgeDriver;
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => driver.note(text, kind),
  });
  driver = new BridgeDriver(session);
  return { drawing, session, driver };
}

const lines = (n: number): Proposal => ({
  commands: Array.from({ length: n }, (_, i) => ({
    id: "draw.line",
    answers: [`0,${i}`, `10,${i}`, ""],
  })),
  note: null,
});

describe("⚠⚠ a rejected proposal leaves the drawing as it was", () => {
  it("one command: runs, and reject restores", async () => {
    const { drawing, session, driver } = harness();
    const before = snap(drawing);

    const run = await runProposal(session, driver, lines(1));
    expect(run.ok, JSON.stringify(run)).toBe(true);
    if (!run.ok) return;
    expect(snap(drawing)).not.toBe(before);

    expect(run.ran.reject()).toBe(true);
    expect(snap(drawing)).toBe(before);
  });

  /** ⚠⚠ Several commands, ONE undo entry, and the drawing identical after it. */
  it("five commands collapse to one step and reject in one go", async () => {
    const { drawing, session, driver } = harness();
    const before = snap(drawing);
    const entriesBefore = historyFor(drawing).entries().length;

    const run = await runProposal(session, driver, lines(5));
    expect(run.ok).toBe(true);
    if (!run.ok) return;
    expect(run.ran.steps).toBe(5);
    // ⚠ Grouped: five commands, one entry the drafter can undo.
    expect(historyFor(drawing).entries().length).toBe(entriesBefore + 1);

    run.ran.reject();
    expect(snap(drawing)).toBe(before);
    expect(historyFor(drawing).entries().length).toBe(entriesBefore);
  });

  /** ⚠⚠ Accept is a NO-OP, and the drawing keeps the work. */
  it("accept changes nothing, and the work stays", async () => {
    const { drawing, session, driver } = harness();
    const before = snap(drawing);
    const run = await runProposal(session, driver, lines(3));
    expect(run.ok).toBe(true);
    if (!run.ok) return;
    const after = snap(drawing);
    run.ran.accept();
    expect(snap(drawing)).toBe(after);
    expect(snap(drawing)).not.toBe(before);
  });

  /**
   * ⚠ The one exception, pinned here as well as one layer down: the watermark
   * does NOT rewind, so a rejected proposal is not a no-op on the FILE.
   */
  it("the handle watermark does not rewind", async () => {
    const { drawing, session, driver } = harness();
    const markBefore = parse(drawing).handleSeq as number;
    const run = await runProposal(session, driver, lines(2));
    expect(run.ok).toBe(true);
    if (run.ok) run.ran.reject();
    expect(parse(drawing).handleSeq as number).toBeGreaterThan(markBefore);
  });
});

describe("⚠⚠ what it refuses, and what it leaves behind when it does", () => {
  it("a proposal longer than the ceiling is refused BEFORE anything runs", async () => {
    const { drawing, session, driver } = harness();
    const before = snap(drawing);
    const run = await runProposal(session, driver, lines(21));
    expect(run).toMatchObject({ ok: false, refusal: "too-long" });
    // ⚠⚠ Nothing ran, so there is nothing to take back — which is the whole
    // point of checking the length before rather than after.
    expect(snap(drawing)).toBe(before);
  });

  /**
   * ⚠⚠ **A command that runs out of answers is CANCELLED and the proposal rolled
   * back.** Left standing it would hold a prompt the drafter did not open, and
   * the session would refuse the next step as busy — so the proposal would
   * half-apply, which is the state a drafter cannot reason about.
   */
  it("too few answers rolls the whole proposal back", async () => {
    const { drawing, session, driver } = harness();
    const before = snap(drawing);
    const run = await runProposal(session, driver, {
      commands: [
        { id: "draw.line", answers: ["0,0", "10,0", ""] },
        // ⚠ One point, then nothing: LINE is still asking.
        { id: "draw.line", answers: ["0,5"] },
      ],
      note: null,
    });
    expect(run).toMatchObject({ ok: false, refusal: "command-refused" });
    expect(snap(drawing)).toBe(before);
    expect(session.pendingPrompt).toBeNull();
  });

  /**
   * ⚠⚠ **A COMMAND THAT REFUSES TO START, with work already done before it.**
   * `modify.oops` is proposable and refuses on a drawing where nothing has been
   * erased — **so the first line runs and the second is turned away.** Without
   * the rollback the drawing keeps that line: half a proposal, standing, with
   * the caller told it failed.
   *
   * ⚠ This case was ADDED after a mutant survived. Removing `rollBack()` from
   * the refused branch changed nothing, because every existing case reached the
   * *prompting* branch instead — **the refused path had no witness at all.**
   */
  it("a step that REFUSES rolls back what already ran", async () => {
    const { drawing, session, driver } = harness();
    const before = snap(drawing);
    const run = await runProposal(session, driver, {
      commands: [
        { id: "draw.line", answers: ["0,0", "10,0", ""] },
        { id: "modify.oops", answers: [] },
      ],
      note: null,
    });
    expect(run).toMatchObject({ ok: false, refusal: "command-refused", detail: "modify.oops" });
    expect(snap(drawing)).toBe(before);
  });

  it("a proposal whose commands do nothing is refused rather than reported as done", async () => {
    const { session, driver } = harness();
    // ⚠ Cancelled drawing command pushes no history entry.
    const run = await runProposal(session, driver, {
      commands: [{ id: "draw.line", answers: [""] }],
      note: null,
    });
    expect(run.ok).toBe(false);
  });

  it("runs pure read-only commands with mutated:false and captured outputs", async () => {
    const { drawing, session, driver } = harness();
    drawing.setNodeGraph({
      nodes: [{ id: "n1", type: "number", params: { value: 42 } }],
      wires: [],
    });
    const before = snap(drawing);
    const run = await runProposal(session, driver, {
      commands: [{ id: "graph.nodeList", answers: [] }],
      note: null,
    });
    expect(run.ok).toBe(true);
    if (!run.ok) return;
    expect(run.ran.mutated).toBe(false);
    expect(run.ran.steps).toBe(0);
    expect(run.ran.outputs.length).toBeGreaterThan(0);
    expect(snap(drawing)).toBe(before);
  });

  it("refuses proposals touching locked graph nodes before executing anything", async () => {
    const { drawing, session, driver } = harness();
    drawing.setNodeGraph({
      nodes: [{ id: "n1", type: "number", params: { value: 5 }, locked: true }],
      wires: [],
    });
    const before = snap(drawing);
    const run = await runProposal(session, driver, {
      commands: [
        { id: "draw.line", answers: ["0,0", "10,0", ""] },
        { id: "graph.nodeDelete", answers: ["n1"] },
      ],
      note: null,
    });
    expect(run).toMatchObject({ ok: false, refusal: "locked-node", detail: "n1" });
    expect(snap(drawing)).toBe(before);
  });
});
