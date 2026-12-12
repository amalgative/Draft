import { describe, expect, it } from "vitest";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { historyFor } from "../engine/commands/historyFor";
import type { CommandDef } from "./types";

/**
 * ⚠ These resolve to `null`, not `undefined`, since 2026-09-06: `session.run`
 * returns `SessionRefusal | null` so a refused command can be told apart from
 * one that ran and did nothing. **`null` here is the stronger assertion** — a
 * command that THREW is not a session refusal, and this file is where that
 * distinction is pinned. The session let it run; what happened after is the
 * command's failure and reaches a caller through the echo.
 */

/**
 * ⚠⚠ **`session.run` MUST NOT REJECT, AND THIRTEEN CALL SITES DEPEND ON IT.**
 *
 * Every surface reaches a command through `CommandSession.run`, and every one of
 * them writes `void session.run(def)` — the command line, canvas gestures, the
 * activity bar, the panel toolbar, the graph rail, the start screen and six
 * panels. **None is in an async context**, so none can await and none does
 * anything with a rejection. A promise that rejects there is an unhandled
 * rejection thirteen times over, and in a WebView it reaches nobody at all.
 *
 * ## ⚠ Why this file exists rather than thirteen `.catch`es
 *
 * `session.ts` makes the argument itself, twice, about two different defects:
 * *"HERE because this is the one door"*, and *"HERE rather than at those six
 * call sites — a per-command fix would leave the seventh command to rediscover
 * the defect."* Thirteen catches would be that mistake a third time, and would
 * still not cover the fourteenth caller nobody has written yet.
 *
 * ## ⚠⚠ What this file is FOR: gating a claim that others point at
 *
 * The thirteen sites carry `// void-safe: run catches at the door`, and
 * `tools/floatingPromises.test.ts` **counts annotations and cannot read them** —
 * its own header says so. An annotation is a claim, and a claim repeated
 * thirteen times is thirteen things to go stale together.
 *
 * **This is what stops that.** With these tests the annotations point at a fact
 * the suite holds; without them they would point at a sentence someone wrote.
 * ⚠ **If this file is deleted or weakened, those thirteen annotations become
 * unbacked** — that is the re-ask condition, and it is a condition someone
 * editing THIS file meets, rather than one they would have to notice from
 * outside.
 *
 * ## The four throwing places, and why each is separate
 *
 * `runAtTheDoor` already caught a throw from the COMMAND. The other three were
 * outside that `try` — the `finally` runs the history group and `finish`, the
 * `catch` calls `onEcho`, and `groupMark`/`cancel`/`onPromptChange` run before
 * the `try` opens. ⚠ A single test that threw from the command would have passed
 * against the old code and proved nothing.
 */

const noop = () => {};

const defOf = (run: CommandDef["run"]): CommandDef =>
  ({ id: "test.thrower", title: "Thrower", aliases: ["THROW"], category: "Draw", run }) as CommandDef;

function harness(onEcho: (text: string, kind?: string) => void = noop) {
  const drawing = new Drawing("d1", "Drawing1");
  const session = new CommandSession(drawing, {
    onRepaint: noop,
    onPromptChange: noop,
    onEcho,
  });
  return { drawing, session };
}

describe("⚠⚠ session.run resolves however the work inside it fails", () => {
  it("when the COMMAND throws", async () => {
    // The one case the old code already handled — kept so a regression that
    // removed the inner catch is still seen.
    const { session } = harness();
    await expect(
      session.run(
        defOf(() => {
          throw new Error("command exploded");
        }),
      ),
    ).resolves.toBeNull();
  });

  it("when the command REJECTS asynchronously", async () => {
    const { session } = harness();
    await expect(
      session.run(defOf(async () => Promise.reject(new Error("async explosion")))),
    ).resolves.toBeNull();
  });

  it("⚠ when `onEcho` itself throws — the reporting path is not exempt", async () => {
    /**
     * The nastiest of the four. `onEcho` is called before the `try`, inside the
     * `catch`, and by most commands — so a host whose echo throws breaks the
     * error path and the happy path at once, and the last-resort handler cannot
     * use `onEcho` to say so. It swallows there, deliberately and in one place.
     */
    const { session } = harness(() => {
      throw new Error("echo exploded");
    });
    await expect(session.run(defOf(async () => {}))).resolves.toBeNull();
  });

  it("⚠ when the history GROUP throws — this runs in the `finally`, outside the try", async () => {
    const { drawing, session } = harness();
    const history = historyFor(drawing) as unknown as { group: unknown };
    const original = history.group;
    history.group = () => {
      throw new Error("group exploded");
    };
    try {
      await expect(session.run(defOf(async () => {}))).resolves.toBeNull();
    } finally {
      history.group = original;
    }
  });

  it("⚠ when the history MARK throws — this runs before the try opens", async () => {
    const { drawing, session } = harness();
    const history = historyFor(drawing) as unknown as { groupMark: unknown };
    const original = history.groupMark;
    history.groupMark = () => {
      throw new Error("mark exploded");
    };
    try {
      await expect(session.run(defOf(async () => {}))).resolves.toBeNull();
    } finally {
      history.groupMark = original;
    }
  });

  it("⚠⚠ and a command that succeeds still behaves — the guard is not a swallow-all", async () => {
    /**
     * ⚠ The control. A top-level `try` that made every failure invisible would
     * pass every test above and be a worse defect than the one it fixed, so the
     * ordinary path is asserted here: the command runs, and its echo arrives.
     */
    const echoes: string[] = [];
    const { session } = harness((text) => echoes.push(text));
    let ran = false;
    await session.run(
      defOf(async () => {
        ran = true;
      }),
    );
    expect(ran, "the command did not run at all").toBe(true);
    expect(echoes.length, "no echo reached the host").toBeGreaterThan(0);
  });
});
