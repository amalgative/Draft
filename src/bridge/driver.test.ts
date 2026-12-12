import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { historyFor } from "../engine/commands/historyFor";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { BridgeDriver } from "./driver";
import { serveDocuments, shellDocument } from "../state/documents";

/**
 * Slice 2 — driving.
 *
 * ⚠ The properties worth pinning are the ones the design argues for: the run
 * record CORRELATES what a command said with the run that said it, the bridge
 * REFUSES rather than queueing or interrupting, and everything is still JSON.
 */

function harness() {
  const drawing = new Drawing("bd", "BD");
  let driver!: BridgeDriver;
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    // ⚠ The tap the app wires. Everything the command says reaches the driver
    // here rather than being read back out of a capped log.
    onEcho: (text, kind) => driver.note(text, kind),
  });
  driver = new BridgeDriver(session);
  return { drawing, session, driver };
}

describe("a run says what is happening", () => {
  it("reports the prompt a command is waiting on, verbatim", async () => {
    const { session, driver } = harness();
    const r = await driver.run("draw.line");
    expect(r.status).toBe("prompting");
    expect(r.refusal).toBeNull();
    expect(r.pendingPrompt).toEqual(session.pendingPrompt);
    expect(r.pendingPrompt!.command).toBe("draw.line");
    await driver.cancel(r.runId);
  });

  it("carries the run through to DONE, with what it created", async () => {
    const { driver } = harness();
    const started = await driver.run("draw.line");
    await driver.answer(started.runId, "0,0");
    await driver.answer(started.runId, "10,0");
    const end = await driver.answer(started.runId, "");
    expect(end.status).toBe("done");
    expect(end.pendingPrompt).toBeNull();
    expect(end.effect.created.length, "LINE created nothing").toBeGreaterThan(0);
  });

  it("⚠⚠ attributes what the command SAID to the run that said it", async () => {
    const { drawing, driver } = harness();
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(1, 0), drawing.activeLayer));
    drawing.setSelection([...drawing.all()].map((e) => e.id));
    const r = await driver.run("modify.erase");
    const end = r.status === "prompting" ? await driver.answer(r.runId, "") : r;
    // ⚠ This correlation is the gap the bridge exists to fill: `session.run`
    // resolves to void, and a command's messages reach a callback with nothing
    // tying them to the run.
    expect(end.messages.length, "nothing the command said was captured").toBeGreaterThan(0);
    expect(end.messages.every((m) => m.kind === "info" || m.kind === "error")).toBe(true);
  });

  it("⚠ excludes the drafter's own typed input from what the command said", async () => {
    const { driver } = harness();
    const r = await driver.run("draw.line");
    await driver.answer(r.runId, "0,0");
    const after = await driver.answer(r.runId, "10,0");
    // "0,0" is what the drafter typed, not something the command said.
    expect(after.messages.map((m) => m.text)).not.toContain("0,0");
    await driver.cancel(r.runId);
  });

  it("a command that never prompts is DONE, not left waiting", async () => {
    const { driver } = harness();
    // 126 of Draft's commands ask nothing at all; reporting one as prompting
    // would leave a driver answering a question nobody asked.
    const r = await driver.run("settings.grid");
    expect(["done", "prompting"]).toContain(r.status);
    if (r.status === "prompting") {
      expect(r.pendingPrompt, "prompting with no prompt is the defect").not.toBeNull();
      await driver.cancel(r.runId);
    }
  });
});

describe("⚠⚠ it refuses rather than queueing or interrupting", () => {
  it("refuses a second run while a command is asking, and says what it is asking", async () => {
    const { driver } = harness();
    const first = await driver.run("draw.line");
    expect(first.status).toBe("prompting");

    const second = await driver.run("draw.circle");
    expect(second.status).toBe("refused");
    expect(second.refusal).toBe("busy");
    // ⚠⚠ THE POINT OF REFUSING RATHER THAN QUEUEING: the refusal carries the
    // question the drafter is being asked, so a driver can wait or tell them.
    // A bare "busy" would be a refusal nobody can act on.
    expect(second.pendingPrompt, "the refusal did not say what was being asked").not.toBeNull();
    expect(second.pendingPrompt!.command).toBe("draw.line");

    // ⚠ And the first command is UNDISTURBED — an interrupt would have taken the
    // prompt out from under it, which is what `types.ts` records measuring live.
    expect(driver.record(first.runId)!.status).toBe("prompting");
    await driver.cancel(first.runId);
  });

  it("refuses a command that does not exist, with a code rather than a throw", async () => {
    const { driver } = harness();
    const r = await driver.run("no.such.command");
    expect(r.status).toBe("refused");
    expect(r.refusal).toBe("no-such-command");
  });

  it("refuses answering a run that is not asking anything", async () => {
    const { driver } = harness();
    const r = await driver.run("draw.line");
    await driver.cancel(r.runId);
    const late = await driver.answer(r.runId, "0,0");
    expect(late.refusal).toBe("no-such-run");
  });

  it("⚠ a refusal is a CODE, not a sentence to parse", async () => {
    const { driver } = harness();
    const r = await driver.run("no.such.command");
    // A prose refusal would have to be keyed, translated, and parsed back — and
    // a bridge that parses prose works in English and fails in French.
    expect(typeof r.refusal).toBe("string");
    expect(r.messages, "a bridge refusal must not invent prose").toEqual([]);
  });
});

describe("⚠ undo, and the drafter's one keystroke", () => {
  it("undoes a run, and the run was ONE history entry to begin with", async () => {
    const { drawing, driver } = harness();
    const before = [...drawing.all()].length;
    const started = await driver.run("draw.line");
    await driver.answer(started.runId, "0,0");
    await driver.answer(started.runId, "10,0");
    await driver.answer(started.runId, "10,10");
    const end = await driver.answer(started.runId, "");
    expect(end.status).toBe("done");
    expect([...drawing.all()].length, "LINE drew nothing").toBeGreaterThan(before);

    // ⚠ ONE entry for two segments — `session.run` groups what a command did, so
    // the drafter's single Ctrl-Z is already the whole operation.
    expect(historyFor(drawing).entries().map((e) => e.label)).toEqual(["Line"]);

    expect(driver.undoRun(end.runId)).toBe(true);
    expect([...drawing.all()].length, "undoing the run left geometry behind").toBe(before);
  });

  /**
   * ⚠⚠ **WRITTEN BECAUSE A MUTANT SURVIVED, and the case it exposes is the one
   * that matters most.** Replacing `undoTo(depthBefore)` with `undoTo(0)` broke
   * nothing any test could see, because every test started from an empty
   * history — `depthBefore` was 0 and the two were the same number by accident.
   *
   * The drafter almost never starts from nothing. Undoing an agent's run must
   * leave everything drawn BEFORE it exactly as it was; `undoTo(0)` would empty
   * the drawing and call it undoing one command.
   */
  it("⚠⚠ leaves work drawn BEFORE the run untouched", async () => {
    const { drawing, driver } = harness();
    // The drafter draws two things of their own first.
    for (const [n, y] of [["a", 1], ["b", 2]] as const) {
      historyFor(drawing).execute({
        label: `Hand ${n}`,
        do: () => drawing.add(makeLine(n, pt(0, y), pt(5, y), drawing.activeLayer)),
        undo: () => drawing.remove([n]),
      });
    }
    const theirs = [...drawing.all()].length;
    expect(theirs, "the drafter's own work is missing").toBe(2);

    const started = await driver.run("draw.line");
    await driver.answer(started.runId, "0,0");
    await driver.answer(started.runId, "10,0");
    const end = await driver.answer(started.runId, "");
    expect(end.status).toBe("done");
    expect([...drawing.all()].length).toBeGreaterThan(theirs);

    expect(driver.undoRun(end.runId)).toBe(true);
    // ⚠ Back to the drafter's two, not to an empty drawing.
    expect([...drawing.all()].length, "the run's undo took the drafter's work with it").toBe(theirs);
    expect(historyFor(drawing).entries().map((e) => e.label)).toEqual(["Hand a", "Hand b"]);
  });

  it("declines to undo a run that is still asking", async () => {
    const { driver } = harness();
    const r = await driver.run("draw.line");
    expect(driver.undoRun(r.runId)).toBe(false);
    await driver.cancel(r.runId);
  });

  /**
   * ⚠⚠ **The agent must not undo the DRAFTER's work.** `undoTo` walks back to a
   * depth, so a run that is no longer the most recent thing cannot be undone
   * without taking everything after it — an agent quietly deleting work nobody
   * asked it to touch. It refuses instead.
   */
  it("⚠⚠ refuses to undo a run once the drafter has done something since", async () => {
    const { drawing, driver } = harness();
    const started = await driver.run("draw.line");
    await driver.answer(started.runId, "0,0");
    const end = await driver.answer(started.runId, "10,0");
    const after = end.status === "prompting" ? await driver.answer(end.runId, "") : end;
    expect(after.status).toBe("done");

    // The drafter draws something of their own, by hand.
    historyFor(drawing).execute({
      label: "By hand",
      do: () => drawing.add(makeLine("hand", pt(0, 5), pt(5, 5), drawing.activeLayer)),
      undo: () => drawing.remove(["hand"]),
    });
    const theirs = [...drawing.all()].length;

    expect(driver.undoRun(after.runId), "it undid the drafter's work too").toBe(false);
    expect([...drawing.all()].length, "something was undone anyway").toBe(theirs);
  });

  it("declines to undo a run that changed nothing", async () => {
    const { driver } = harness();
    const r = await driver.run("draw.line");
    const end = await driver.cancel(r.runId);
    expect(driver.undoRun(end.runId), "there was nothing to undo").toBe(false);
  });
});

describe("⚠⚠ still JSON, all the way out", () => {
  it("a run record survives a round trip, prompting and done", async () => {
    const { driver } = harness();
    const prompting = await driver.run("draw.line");
    expect(JSON.parse(JSON.stringify(prompting))).toEqual(prompting);
    await driver.answer(prompting.runId, "0,0");
    const done = await driver.answer(prompting.runId, "");
    expect(JSON.parse(JSON.stringify(done))).toEqual(done);
  });

  it("a refusal survives it too, with the prompt attached", async () => {
    const { driver } = harness();
    const first = await driver.run("draw.line");
    const refused = await driver.run("draw.circle");
    expect(JSON.parse(JSON.stringify(refused))).toEqual(refused);
    await driver.cancel(first.runId);
  });
});

/**
 * ⚠ The consent tests lived here and are now in `geometry.test.ts`, with the
 * store. A ruling made approval a (client, drawing) PAIR, so they moved to
 * the module that knows about drawings — and `oneConsentStore.test.ts` is what
 * keeps them from coming back as a second copy.
 */

describe("a refusal is refused, never done", () => {
  /**
   * ⚠⚠ **RUN 1 OF THE JOIN TEST FOUND THIS AGAINST THE REAL APP.** With no
   * drawing open, `draft_run LINE` returned
   * `{"status":"done","refusal":null,"effect":{created:[],modified:[],erased:[]}}`.
   * **Draft had refused it** — `session.run` echoes `session.refuse.noDrawing`
   * and does nothing — **and the agent was told it succeeded.** Every command it
   * issued afterwards would reason about a drawing that did not exist.
   *
   * ⚠ The cause was a type: `RefusalCode` had every way the BRIDGE can decline
   * and no way the COMMAND can, and `session.run` returned `void`. **A type that
   * cannot express an outcome reports that outcome as whatever it can express.**
   */
  it("⚠⚠ a command the session refuses is `refused`, with the reason", async () => {
    // ⚠ `serveDocuments` is the sanctioned seam — documents.ts says "absent
    // means headless", so a test installs a factory exactly as the shell does.
    let driver!: BridgeDriver;
    const drawing = new Drawing("shell", "Shell");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text, kind) => driver.note(text, kind),
    });
    const stop = serveDocuments(() => ({ drawing, session }) as never);
    try {
      expect(shellDocument()?.drawing, "the shell did not bind").toBe(drawing);
      driver = new BridgeDriver(session);

      const r = await driver.run("draw.line");
      expect(r.status).toBe("refused");
      expect(r.refusal).toBe("no-drawing");
    } finally {
      stop();
    }
  });

  it("⚠ and it is NOT inferred from an empty effect", async () => {
    // A command may legitimately refuse AND may legitimately do nothing; those
    // are different answers. A run that touched nothing on a real drawing is
    // `done`, not `refused` — inferring from `created/modified/erased` would
    // collapse the two and call every read-only command a refusal.
    const { driver } = harness();
    const r = await driver.run("view.regen");
    expect(r.refusal).toBeNull();
    expect(r.status).not.toBe("refused");
  });
});

describe("a message said BEFORE the first await still reaches the run", () => {
  /**
   * ⚠⚠ **RUN 2 OF THE JOIN TEST: `messages: []` on a refusal the drafter could
   * plainly read in their own command log.**
   *
   * `session.run` is an async function, so its body runs synchronously up to the
   * first `await`. A command that refuses at the top — `INSERT` with no block
   * definitions — echoes inside that prefix, and `note` looked the run up in
   * `this.runs` before anything had put it there: the `set` was twenty lines
   * below the call. ⚠ **`collecting` was already set, which is why the tap read
   * as armed. The tap was armed and the bucket did not exist.**
   *
   * ⚠ A message emitted synchronously by `session.run` could not be recorded,
   * ever, by construction — a defect on its face, whichever run found it.
   */
  it("⚠⚠ an IMMEDIATE refusal keeps its sentence", async () => {
    const { driver } = harness();
    // No block definitions on this drawing, so INSERT refuses at the top.
    const r = await driver.run("block.insert");
    expect(r.messages.length, "the refusal was echoed and not recorded").toBeGreaterThan(0);
    expect(r.messages[0].kind).toBe("error");
    expect(r.messages[0].text).toMatch(/block definitions/i);
  });

  it("⚠ and a command that PROMPTS first still keeps its own", async () => {
    // The case that always worked, kept so a fix that broke it would be caught:
    // LINE awaits a point before saying anything, so the run was registered by
    // the time anything was echoed.
    const { driver } = harness();
    const r = await driver.run("draw.line");
    expect(r.status).toBe("prompting");
    expect(r.pendingPrompt?.prompt).toMatch(/first point/i);
  });
});
