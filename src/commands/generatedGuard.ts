import type { Entity } from "../engine/scene/entity";
import { partitionGenerated, refusalMessage, type GeneratedVerb } from "../engine/scene/generated";
import type { CommandContext } from "./types";

/**
 * What a modify command may and may not do to GENERATED geometry (spec.md §17.4).
 *
 * **Deliberately shaped like `planeGuard.ts`**, and §17.4 says why: *"This is the same
 * judgement §16.1's cross-plane refusals make, in the same words: silently wrong is
 * what makes it a refusal rather than a documentation note."* Same shape, same return
 * convention, same reason for existing — so a command that already calls one guard
 * reads identically when it calls this one.
 *
 * ⚠ **There are TWO layers of this, on purpose**, and neither is redundant:
 *
 * - **This guard**, called by a command, refuses *before* the command does its work.
 *   That is what produces a good message and leaves the drawing untouched.
 * - **A backstop in `session.ts`'s `modify` and `erase`**, which refuses even when a
 *   call site forgot to ask. §17.4 is an invariant about the drawing, not a courtesy
 *   from well-behaved commands — and across a registry this size, "every modify
 *   command remembers" is not a property anything checks.
 *   ⚠ This said **193 commands** and the registry held **241**, which
 *   `instructionsNameRealCommands.test.ts` has been asserting all along. The count
 *   only ever made the argument STRONGER, so it is gone rather than corrected —
 *   read it off that gate, which fails the day it moves.
 *
 * The backstop alone would be worse (the refusal would arrive after a command had
 * already prompted for three points), and this guard alone would be worse (one missed
 * call site and a generated entity is quietly authored). Two layers is the cheap
 * answer.
 */

/**
 * The entities are all the drafter's to edit — or a reason the command should stop.
 *
 * Returns the list unchanged in the ordinary case so a caller reads as one line,
 * exactly as `requireSamePlane` does:
 *
 * ```ts
 * const targets = requireNotGenerated(ctx, picked, "moving");
 * if (!targets) return;
 * ```
 *
 * ⚠ **All-or-nothing, not a filter**, and this is the deliberate part: a MOVE that
 * silently moved four of six selected walls is a worse outcome than one that moved
 * none and said why. Partial success in a modify command is indistinguishable from a
 * bug at the moment it happens and impossible to unpick afterwards.
 */
export function requireNotGenerated(
  ctx: CommandContext,
  entities: readonly Entity[],
  verb: GeneratedVerb = "editing",
): Entity[] | null {
  const { generated } = partitionGenerated(entities);
  if (!generated.length) return [...entities];
  ctx.echo(refusalMessage(generated, entities.length, verb), "error");
  return null;
}

/**
 * The same rule for erasing (spec.md §17.4's closing line).
 *
 * *"A graph whose output could be deleted underneath it would regenerate it on the
 * next change, which reads as a bug whatever the reason."* Its own function only so
 * the verb is right without every caller passing a string.
 */
export function requireErasable(
  ctx: CommandContext,
  entities: readonly Entity[],
): Entity[] | null {
  return requireNotGenerated(ctx, entities, "erasing");
}
