import { t } from "../i18n/t";
import type { GripMode, TypedGripAnswer } from "../engine/geometry/gripMode";
import type { Point } from "../engine/geometry/vec";
import { parseInput } from "./coords";
import type { CommandContext, CommandDef } from "./types";
import type { CommandSession } from "./session";

/**
 * A line TYPED at a hot 2D grip (spec.md §6.11) — `@10,0`, `@10<45`, `5,5`, a
 * bare `10` along the cursor, an angle at Rotate, a factor at Scale.
 *
 * ⛔⛔ **Typed input at a hot grip did nothing, in every mode.** Reported
 * 2026-10-30 for MOVE: *"if I input the dimensions of where I want the object to
 * move, it doesn't work."* A 2D hot grip is not a command — it lives in the
 * pane while the session is IDLE — so a typed line went down the idle route and
 * was looked up as a command name: `@10,0` answered *Unknown command "@10,0"*,
 * and the grip stayed hot under it, so it looked like the input was ignored.
 *
 * ⚠⚠ **The answer is the session's own prompts, not a second parser.** A
 * point-shaped line at a hot grip runs a one-shot command whose first act is
 * the prompt the mode needs — `getPoint` with the hot grip as its base point,
 * `getAngle` as ROTATE's, `getDistance` as SCALE's — and the line answers it. So
 * relative, polar, absolute, direct distance, `<45`, point filters, the UCS and
 * the calculator all mean at a hot grip exactly what they mean at MOVE's second
 * point, because they are read by the same code.
 *
 * ⚠ **A line that is NOT point-shaped still runs as a command** — §6.11's rule
 * that `MOVE` typed at a hot grip runs MOVE. Nothing alphabetic parses as a
 * coordinate (`parseInput`'s `none`), so the two cannot be confused.
 *
 * ⚠ The pane owns the grip, so the pane says what it is — `registerHotGrip` —
 * and commits the answer through the SAME path a dropped drag takes, one undo
 * step, the grip cooled after.
 */
export interface HotGrip {
  mode: GripMode;
  /** The hot grip's position when it went hot, on the construction plane. */
  base: Point;
  /** Commit the edit the typed answer asks for (one undo step), and cool the grip. */
  commit(answer: TypedGripAnswer): void;
  /** The prompt was cancelled (Esc): cool the grip, as Esc at a hot grip does. */
  cancel(): void;
}

type Source = (session: CommandSession) => HotGrip | null;
const sources = new Set<Source>();

/**
 * A pane's hot grip, asked for at the moment a line is submitted. Returns the
 * unregister function. A source answers null when it has no hot grip, or is not
 * the pane of the document being typed into.
 */
export function registerHotGrip(source: Source): () => void {
  sources.add(source);
  return () => void sources.delete(source);
}

function hotGrip(session: CommandSession): HotGrip | null {
  for (const s of sources) {
    const g = s(session);
    if (g) return g;
  }
  return null;
}

/** Is this line an ANSWER a grip prompt reads — a coordinate, a distance, an angle, a factor? */
export function isHotGripText(line: string): boolean {
  return parseInput(line).kind !== "none";
}

/**
 * Answer the hot grip with a typed line, if there is a hot grip and the line is
 * one it reads. False otherwise, and the line goes on to be what it was before.
 */
export function answerHotGrip(session: CommandSession, line: string): boolean {
  if (session.isBusy || !isHotGripText(line)) return false;
  const grip = hotGrip(session);
  if (!grip) return false;
  // ⚠ `run` reaches the command's first prompt synchronously — `runAtTheDoor`
  // calls `def.run` without awaiting anything first — so the line submitted
  // next answers THAT prompt, rather than arriving at an idle session.
  void session.run(hotGripCommand(grip)); // void-safe: session.run — see sessionRunNeverRejects.test.ts
  session.submitText(line);
  return true;
}

/** Ask the mode's own question, with the hot grip as the base. */
async function ask(ctx: CommandContext, grip: HotGrip): Promise<TypedGripAnswer | null> {
  const basePoint = grip.base;
  switch (grip.mode) {
    case "rotate": {
      const r = await ctx.getAngle({ prompt: t("grip.prompt.rotation"), measures: "turn", basePoint });
      return r.kind === "angle" ? { kind: "angle", radians: r.radians } : null;
    }
    case "scale": {
      const r = await ctx.getDistance({
        prompt: t("grip.prompt.scaleFactor"),
        basePoint,
        // SCALE's own rule (spec.md §6.4): zero collapses, negative reflects.
        validate: (v) => (v > 0 ? null : t("scale.validate.factorPositive")),
      });
      return r.kind === "distance" ? { kind: "factor", value: r.value } : null;
    }
    case "stretch":
    case "move":
    case "mirror": {
      const prompt =
        grip.mode === "stretch"
          ? t("grip.prompt.stretchTo")
          : grip.mode === "move"
            ? t("grip.prompt.moveTo")
            : t("mirror.prompt.second");
      const r = await ctx.getPoint({ prompt, basePoint });
      return r.kind === "point" ? { kind: "point", point: r.point } : null;
    }
  }
}

export function hotGripCommand(grip: HotGrip): CommandDef {
  return {
    id: "grip.typed",
    title: "Grip edit",
    aliases: [],
    notRepeated: true,
    async run(ctx) {
      const answer = await ask(ctx, grip);
      if (answer) grip.commit(answer);
      else grip.cancel();
    },
  };
}
