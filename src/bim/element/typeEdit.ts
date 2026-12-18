/**
 * Editing a type, and §1.2's protection around it.
 *
 * **NEW in Build.** §1.2:
 *
 * > ⚠ **Editing a type parameter reports how many instances it will change before it changes
 * > them**, and the edit is one undo step. *"This will change 47 walls — continue?"* is the
 * > difference between a powerful feature and a frightening one.
 * >
 * > **Duplicating a type** is a first-class, one-keystroke operation, offered directly from the
 * > properties palette at the moment of an edit: *"change this type, or make a new one from
 * > it?"*
 *
 * ⚠ **So the choice is THREE-WAY, not a yes/no**, and that is the whole reason this module
 * exists rather than a `confirm()` at each call site. A drafter who pushed a wall face almost
 * never means "and also change the other forty-six walls" — they mean *this* wall. Offering
 * only "continue / cancel" would force them to either damage the building or abandon the
 * gesture, and §1.2 calls duplicating "the single most common mistake in every tool of this
 * kind… cheapest to prevent at the gesture".
 */

import { tPlural } from "../../i18n/t";
import type { ElementModel } from "./model";
import { duplicateType, typeEditWarning } from "./elementType";
import type { ElementType } from "./elementType";
import type { TypeId } from "./ids";

/** What a drafter answered to §1.2's offer. */
export type TypeEditChoice =
  /** Change the type. Every instance of it changes. */
  | "type"
  /** Make a new type from it and put THIS element on the new one. */
  | "duplicate"
  | "cancel";

/** The question §1.2 requires, and the answers it takes. */
export interface TypeEditOffer {
  /** "This will change 47 instances of "200 blockwork" — continue?" */
  readonly question: string;
  /** ⚠ The keywords are the answer set; a caller must not invent its own. */
  readonly keywords: readonly ["Type", "Duplicate", "Cancel"];
  /** How many instances a `type` answer would change. */
  readonly instances: number;
}

/**
 * The offer for editing `typeId`, or null when there is nothing to warn about.
 *
 * ⚠ **Null when the type has ONE instance or none**, and that is not an optimisation. §1.2's
 * protection is against changing things you cannot see; a type placed once has no such
 * things, and a confirmation for it would be the dialog that teaches people to dismiss
 * dialogs. The edit simply happens.
 */
export function offerFor(model: ElementModel, typeId: TypeId): TypeEditOffer | null {
  const type = model.type(typeId);
  if (!type) return null;
  const instances = model.instanceCount(typeId);
  if (instances <= 1) return null;
  const question = typeEditWarning(type, instances);
  if (!question) return null;
  return { question, keywords: ["Type", "Duplicate", "Cancel"], instances };
}

/** A change to apply to a type's values, as a patch. */
export type TypeChange = (type: ElementType) => void;

export interface TypeEditResult {
  /** The type the change landed on — a NEW id when the answer was `duplicate`. */
  readonly typeId: TypeId;
  readonly duplicated: boolean;
  /** What to tell the drafter afterwards. */
  readonly message: string;
}

/**
 * Apply a change, honouring the answer.
 *
 * ⚠ **`duplicate` moves only the element that was edited**, and leaves every other instance on
 * the original type. That is what "make a new one from it" means — a duplicate that moved all
 * of them would be a rename, which is a different operation with a different name.
 */
export function applyTypeEdit(
  model: ElementModel,
  typeId: TypeId,
  change: TypeChange,
  choice: TypeEditChoice,
  elementId?: string,
): TypeEditResult | { refused: string } {
  const type = model.type(typeId);
  if (!type) return { refused: `No type "${typeId}"` };
  if (choice === "cancel") return { refused: "Cancelled — nothing changed." };

  if (choice === "type") {
    const affected = model.instanceCount(typeId);
    change(type);
    return {
      typeId,
      duplicated: false,
      message: tPlural("bim.echo.typeInstancesUpdated", affected, { name: type.name }),
    };
  }

  // Duplicate: a new type from this one, and the edited element moves to it.
  const element = elementId ? model.element(elementId) : undefined;
  if (!element) {
    return {
      refused:
        "Duplicating needs to know which element to put on the new type, and none was given.",
    };
  }
  const copy = duplicateType(type, model.mint(), nextName(model, type.name));
  change(copy);
  model.addType(copy);
  element.typeId = copy.id;
  return {
    typeId: copy.id,
    duplicated: true,
    message: `Made "${copy.name}" from "${type.name}" — only this element uses it.`,
  };
}

/**
 * "200 blockwork" → "200 blockwork 2" → "200 blockwork 3".
 *
 * A number rather than "copy of", because a type name is read in a schedule (§14.2) and in a
 * tag (§13.3), where "copy of copy of 200 blockwork" is what a real project ends up with.
 */
function nextName(model: ElementModel, base: string): string {
  const used = new Set(model.types().map((ty) => ty.name));
  const stem = base.replace(/ \d+$/, "");
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${stem} ${n}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${stem} ${Date.now()}`;
}
