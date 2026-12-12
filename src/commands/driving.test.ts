import { describe, expect, it } from "vitest";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { registry } from "./registry";
import { lineCommand } from "./draw/line";
import { moveCommand } from "./modify/transformCommands";
import { eraseCommand } from "./modify/erase";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";

/**
 * What a DRIVER can learn about a running command (spec.md §11.1, `plan.md`
 * Phase 6 and 7.3).
 *
 * A person reads the command line. Everything else — a keybinding resolver, a
 * bridge, the in-app assistant — has to ask, and before this the only two
 * questions it could ask were "is something pending" and "of what kind". That is
 * enough to REPLAY a script known in advance and not enough to drive.
 *
 * These tests are written the way such a driver would work: ask what is wanted,
 * answer it, ask again. Nothing here knows the sequence beforehand, which is the
 * whole point — every other test file in this project does.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

describe("asking what is wanted", () => {
  it("describes the prompt, its keywords and what Enter does", async () => {
    const { session } = harness();
    const running = session.run(lineCommand);
    await settle();

    const p = session.pendingPrompt!;
    expect(p).not.toBeNull();
    expect(p.kind).toBe("point");
    expect(p.command).toBe("draw.line");
    expect(p.prompt).toMatch(/first point/i);
    // Nothing is offered here and Enter cancels, which is the answer a driver
    // needs in order NOT to send a blank line hoping for the best.
    expect(p.onEnter).toBe("cancel");

    session.submitText("0,0");
    await settle();
    // The SECOND prompt offers keywords, and a driver can now see them rather
    // than being told them.
    expect(session.pendingPrompt!.keywords).toContain("Close");
    session.submitText("");
    await running;
  });

  it("reports the DEFAULT an empty Enter would take", async () => {
    const { session } = harness();
    const running = session.run(registry.get("settings.grid")!);
    await settle();
    const p = session.pendingPrompt!;
    expect(p.kind).toBe("value");
    expect(p.onEnter).toBe("default");
    expect(p.defaultValue).toBe(0);
    session.submitText("");
    await running;
  });

  it("says a SELECTION step finishes on Enter rather than cancelling", async () => {
    // The distinction that matters most, because it is the one place an empty
    // line is an ANSWER rather than an abort.
    const { drawing, session } = harness();
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(1, 0), drawing.activeLayer));
    const running = session.run(eraseCommand);
    await settle();
    expect(session.pendingPrompt!.kind).toBe("selection");
    expect(session.pendingPrompt!.onEnter).toBe("finish");
    session.submitText("ALL");
    await settle();
    session.submitText("");
    await running;
  });

  it("is NULL once the command has finished, which is how a driver knows", async () => {
    const { session } = harness();
    const running = session.run(lineCommand);
    await settle();
    expect(session.pendingPrompt).not.toBeNull();
    session.cancel();
    await running;
    expect(session.pendingPrompt).toBeNull();
  });

  it("shows the SELECTION prompt being skipped, which caught this project out twice", async () => {
    // `getSelection` with `useExisting` and a live selection resolves WITHOUT
    // prompting. A driver that assumed a selection prompt sends its answer to
    // the next question instead — which is exactly what happened twice while
    // this session's own tests were being written. Asking beats guessing, and
    // this is the test that says asking works.
    const { drawing, session } = harness();
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer));
    drawing.setSelection([...drawing.all()].map((e) => e.id));

    const running = session.run(moveCommand);
    await settle();
    // Straight to the base point — no selection step at all.
    const p = session.pendingPrompt!;
    expect(p.kind).toBe("point");
    expect(p.prompt).toMatch(/base point/i);
    session.submitText("0,0");
    await settle();
    session.submitText("5,0");
    await running;
  });
});

describe("asking what happened", () => {
  it("reports what a draw command CREATED", async () => {
    const { drawing, session } = harness();
    const running = session.run(lineCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("10,0");
    await settle();
    session.submitText("");
    await running;

    const effect = session.lastCommandEffect;
    expect(effect.created).toHaveLength(1);
    expect(effect.modified).toHaveLength(0);
    expect(effect.erased).toHaveLength(0);
    // ...and the id is one the drawing actually has, which is what makes it
    // usable rather than merely a count.
    expect(drawing.get(effect.created[0])).toBeDefined();
  });

  it("reports what a modify command CHANGED, not what it created", async () => {
    const { drawing, session } = harness();
    const line = makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer);
    drawing.add(line);
    drawing.setSelection([line.id]);

    const running = session.run(moveCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("5,0");
    await running;

    const effect = session.lastCommandEffect;
    expect(effect.modified).toEqual([line.id]);
    expect(effect.created).toHaveLength(0);
  });

  it("reports what was ERASED", async () => {
    const { drawing, session } = harness();
    const line = makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer);
    drawing.add(line);

    const running = session.run(eraseCommand);
    await settle();
    session.submitText("ALL");
    await settle();
    session.submitText("");
    await running;

    expect(session.lastCommandEffect.erased).toEqual([line.id]);
  });

  it("is EMPTY for a command that changed nothing", async () => {
    // "Nothing happened" and "something happened" have to be distinguishable, or
    // a driver cannot tell a refusal from a success — which is the whole reason
    // this exists.
    const { session } = harness();
    const running = session.run(lineCommand);
    await settle();
    session.cancel();
    await running;

    const effect = session.lastCommandEffect;
    expect(effect.created).toHaveLength(0);
    expect(effect.modified).toHaveLength(0);
    expect(effect.erased).toHaveLength(0);
  });

  it("is replaced by the NEXT command, not accumulated", async () => {
    const { drawing, session } = harness();
    let running = session.run(lineCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("10,0");
    await settle();
    session.submitText("");
    await running;
    expect(session.lastCommandEffect.created).toHaveLength(1);

    drawing.clearSelection();
    running = session.run(eraseCommand);
    await settle();
    session.submitText("ALL");
    await settle();
    session.submitText("");
    await running;

    const effect = session.lastCommandEffect;
    expect(effect.erased).toHaveLength(1);
    expect(effect.created).toHaveLength(0);
  });

  it("hands back a COPY, so a caller cannot corrupt the record", async () => {
    const { session } = harness();
    const running = session.run(lineCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("10,0");
    await settle();
    session.submitText("");
    await running;

    session.lastCommandEffect.created.push("nonsense");
    expect(session.lastCommandEffect.created).toHaveLength(1);
  });
});

/**
 * ⚠⚠ **A REQUEST FROM OUTSIDE A COMMAND MUST NOT ORPHAN THE ONE IT DISPLACES.**
 *
 * Almost everything here takes turns: `run` cancels the running command before it
 * starts another, which is this session's stated rule. §18.5's `resolveIncoming` is
 * the exception — it holds the context `SHARE` captured and prompts from a socket
 * handler, whenever a peer's conflicted work happens to arrive.
 *
 * Found by driving §18.4's conflict surface against a second live drawing: `SHARE`
 * returns while the socket is still opening, so the drafter carries on drawing, and
 * the catch-up conflict took the prompt out from under a half-drawn `LINE`. Its
 * `getPoint` never resolved — `activeCommand` still read `draw.line` for the rest of
 * the session, the drafter's next input answered the conflict, and the line was gone
 * with no message.
 *
 * ⚠ Whether a conflict SHOULD interrupt a command at all is a separate, open
 * question. A promise that never settles is wrong under every answer to it.
 */
describe("a prompt that displaces another", () => {
  it("⚠⚠ settles the request it takes over, so no command is left hanging", async () => {
    const { session } = harness();
    // ⚠ Captured FIRST. `session.run` cancels whatever is running, so capturing after
    // the line had started would have ended the line itself — which is the same
    // false fingerprint the live run hit, in miniature.
    const captured = await capturedContext(session);

    // A command is mid-flight, waiting on its second point.
    let lineDone = false;
    const line = session.run(lineCommand);
    void line.then(() => (lineDone = true));
    await settle();
    session.submitText("0,0");
    await settle();
    expect(session.prompt, "the line is not actually waiting").toContain("Specify next point");

    // Something outside the command asks a question of its own — what
    // `resolveIncoming` does when a peer's conflict lands.
    let interloper: unknown = null;
    void captured.getPoint({ prompt: "Pick the version to keep" }).then((r) => (interloper = r));
    await settle();
    expect(session.prompt, "the interloper never got the prompt").toContain("Pick the version");

    await line;
    expect(lineDone, "the displaced command never unwound").toBe(true);
    // ⚠ And the interloper is still outstanding — displacing settles the OLD one,
    // it does not settle the new one as a side effect.
    expect(interloper, "the new request settled itself").toBeNull();

    session.submitText("1,1");
    await settle();
    expect(interloper, "the new request never resolved").toEqual({
      kind: "point",
      point: { x: 1, y: 1 },
    });
  });


  it("⚠ and a command started OVER another owns the session, which `activeCommand` said it did not", async () => {
    /**
     * The same ownership bug through the ordinary door, and it was there before any
     * of the above. `run` cancels the running command and starts the new one — but
     * the cancelled one unwinds a microtask LATER and its `finish` used to null
     * `running` unconditionally, so the session reported no active command while one
     * was plainly prompting. Its PROMPT survived, purely on the order two microtasks
     * happened to run in, which is why nobody had noticed.
     */
    const { drawing, session } = harness();
    drawing.add(makeLine("a", pt(0, 0), pt(1, 0), drawing.activeLayer));

    const line = session.run(lineCommand);
    await settle();
    session.submitText("0,0");
    await settle();

    drawing.setSelection(["a"]);
    const move = session.run(moveCommand);
    await settle();

    expect(session.prompt).toContain("Specify base point");
    expect(session.activeCommand?.id, "the session forgot which command is running").toBe(
      "modify.move",
    );
    session.cancel();
    await Promise.all([line, move]);
  });
});

/** The context a command is handed, kept past the command's own lifetime — which is
 *  exactly what `startShare` does with the context `SHARE` was given. */
async function capturedContext(session: CommandSession) {
  let ctx!: Parameters<Parameters<typeof session.run>[0]["run"]>[0];
  await session.run({
    id: "test.capture",
    title: "Capture",
    aliases: ["testcapture"],
    async run(c) {
      ctx = c;
    },
  });
  return ctx;
}
