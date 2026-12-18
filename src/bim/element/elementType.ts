/**
 * Types (spec.md §1.2), and assemblies (§1.7).
 *
 * **NEW in Build.** *"A type is the definition; an instance is one placement of it."*
 *
 * ⚠ **A GROUP IS A TYPE — there is exactly one reuse mechanism** (plan.md B15,
 * spec.md §1.7). An assembly is a type whose definition is a *set of elements* rather
 * than a stack of layers or a grid of panels, and it is represented here as a
 * `members` field on the same object rather than as a parallel concept. If you find
 * yourself adding a second, group-shaped table, read B15 first: it is what that entry
 * refuses.
 */

import type { Category } from "./category";
import type { ParameterDef, Parameters } from "./parameter";
import type { ElementId, TypeId } from "./ids";

export interface ElementType {
  readonly id: TypeId;
  /** The category every instance of this type has. A type never spans categories. */
  readonly category: Category;
  name: string;
  /** The parameters this type declares, type-level and instance-level alike (§1.2). */
  parameters: ParameterDef[];
  /** Values for the TYPE-level parameters. Instance-level values live on the instance. */
  values: Parameters;
  /**
   * For an **assembly** (§1.7): the elements this type is made of.
   *
   * Empty for every ordinary type. ⚠ An assembly's members are hosted *within* the
   * assembly — see `spec.md` §1.7's rule, which is enforced in `model.ts`: an element
   * inside an assembly may not host on something outside it, or placing the assembly
   * twice creates two instances whose host exists once.
   */
  members?: readonly ElementId[];
}

/** Whether this type is an assembly (§1.7) rather than an ordinary definition. */
export function isAssembly(type: ElementType): boolean {
  return !!type.members?.length;
}

/** The type-level parameter declarations. */
export function typeParameters(type: ElementType): ParameterDef[] {
  return type.parameters.filter((p) => p.binding === "type");
}

/** The instance-level parameter declarations — what each placement carries its own of. */
export function instanceParameters(type: ElementType): ParameterDef[] {
  return type.parameters.filter((p) => p.binding === "instance");
}

/**
 * The confirmation a type edit owes the user (spec.md §1.2).
 *
 * ⚠ **"This will change 47 walls — continue?" is the difference between a powerful
 * feature and a frightening one**, and it is why this returns a *message* rather than
 * a count. A caller that got a number would have to compose the sentence, and two
 * callers would compose it differently.
 *
 * Returns null when nothing is placed yet — there is no one to warn about, and a
 * confirmation for zero instances trains people to dismiss confirmations.
 */
export function typeEditWarning(type: ElementType, instanceCount: number): string | null {
  if (instanceCount <= 0) return null;
  const noun = instanceCount === 1 ? "instance" : "instances";
  return `This will change ${instanceCount} ${noun} of "${type.name}" — continue?`;
}

/**
 * The offer §1.2 requires at the moment of a type edit.
 *
 * *"change this type, or make a new one from it?"* — §1.2 calls this the single most
 * common mistake in every tool of this kind, and the cheapest place to prevent it is
 * the gesture rather than a dialog somewhere else.
 */
export type TypeEditChoice = "changeType" | "duplicateType" | "cancel";

/** A copy of `type` under a new id and name. §1.2's one-keystroke duplicate. */
export function duplicateType(type: ElementType, id: TypeId, name: string): ElementType {
  return {
    ...type,
    id,
    name,
    parameters: type.parameters.map((p) => ({ ...p })),
    values: { ...type.values },
    ...(type.members ? { members: [...type.members] } : {}),
  };
}
