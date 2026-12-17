import { t } from "../../i18n/t";
import {
  DEFAULT_UNITS,
  baseUnitName,
  lengthTypeName,
  withPrecisionDefaults,
  type BaseUnit,
  type PrecisionDefaults,
  type LengthType,
  type UnitSettings,
} from "../../engine/units/units";
import { defaultDrawingUnitsFor, type UnitSystemPref } from "../../engine/units/unitSystem";
import { isAuthorTag } from "../../engine/scene/entity";

/**
 * What New File asks for, and what each answer MEANS (`spec.md` §13, §18).
 *
 * ⚠ **The rules live here, away from the form**, which is where this project
 * puts a decision that would otherwise sit inside a component. Every one of
 * these is a judgement that is wrong in a way nobody notices for a week: a
 * drawing set up in the wrong units, an author tag that silently did not take,
 * a branch named something a merge cannot key on.
 */

export interface NewFileOptions {
  /** A `.amdt` to start from, or null for a blank drawing. */
  templatePath: string | null;
  lengthType: LengthType;
  baseUnit: BaseUnit;
  /** §18.2's tag new ids are minted under. Empty means "mint one". */
  authorTag: string;
  /** The trunk's name. Empty means the default. */
  branchName: string;
  /** A first named version, or empty for none. */
  firstVersion: string;
}

/** The trunk a drawing starts on when nothing else is said (`versionLog.ts`). */
export const DEFAULT_BRANCH = "main";

/**
 * What the form starts with.
 *
 * ⚠ **New drawings default to Architectural inches** (`lengthType:
 * "architectural"`, `baseUnit: DEFAULT_UNITS.baseUnit`), while `DEFAULT_UNITS`
 * remains the engine's decimal fallback for serialization/DWG/headless contexts.
 */
export function defaultNewFileOptions(
  language = "en-US",
  unitSystem: UnitSystemPref = "auto",
): NewFileOptions {
  const defaults = defaultDrawingUnitsFor(language, unitSystem);
  return {
    templatePath: null,
    lengthType: defaults.lengthType,
    baseUnit: defaults.baseUnit,
    authorTag: "",
    branchName: "",
    firstVersion: "",
  };
}

/**
 * Why these options cannot be used, or null.
 *
 * ⚠ **Refused BEFORE anything is created.** Half-applying a setup — a drawing
 * made, then the tag refused — leaves a drafter with a document they did not
 * ask for and no obvious way back.
 */
export function newFileProblem(o: NewFileOptions): string | null {
  if (o.authorTag && !isAuthorTag(o.authorTag)) {
    return t("newFile.validate.authorTag");
  }
  const branch = o.branchName.trim();
  if (o.branchName !== o.branchName.trim() && branch) {
    // ⚠ Trailing space is the one that hurts: §18.3 keys name tables by name, so
    // "main " and "main" are two branches that look identical in every list.
    return t("newFile.validate.branchSpace");
  }
  if (branch && /[/\\]/.test(branch)) {
    return t("newFile.validate.branchSlash");
  }
  if (o.firstVersion.trim() !== o.firstVersion) {
    return t("newFile.validate.versionSpace");
  }
  return null;
}

/**
 * The units these options describe, over the app's defaults — with the
 * drafter's own precision for this kind of drawing when it is given (fix/106,
 * `withPrecisionDefaults`). NEW passes the settings; without them, the app's.
 */
export function unitsFor(o: NewFileOptions, precision?: PrecisionDefaults): UnitSettings {
  const u: UnitSettings = { ...DEFAULT_UNITS, lengthType: o.lengthType, baseUnit: o.baseUnit };
  return precision ? withPrecisionDefaults(u, precision) : u;
}

/** The branch the drawing should start on. */
export function branchFor(o: NewFileOptions): string {
  return o.branchName.trim() || DEFAULT_BRANCH;
}

/**
 * A one-line summary of what Create will do, for the button's own hint.
 *
 * ⚠ **It names the TEMPLATE when there is one**, because that is the choice a
 * drafter is most likely to have made by accident — every other field has a
 * visible value, and "no template" looks the same as "template I forgot I
 * picked" once the dialog is closed.
 */
export function describeNewFile(o: NewFileOptions): string {
  // ⚠⚠ Found by DRIVING, 2026-08-27: this line renders in TWO places — the New
  // Drawing dialog's footer and `NEW`'s echo — and it was the only English left
  // in a dialog whose thirty other strings were keyed. It reads *"blank, decimal
  // inches, on main"*, and no scan found it: it is a RETURNED string assembled
  // from fragments, which is neither a JSX child nor a rendered field.
  // ⚠ `lengthType` and `baseUnit` are TOKENS — identity. `lengthTypeName` and
  // `baseUnitName` in `units.ts` are the display half.
  const from = o.templatePath
    ? t("newFile.describe.fromTemplate", { name: o.templatePath.split("/").pop() ?? "" })
    : t("newFile.describe.blank");
  /**
   * ⚠⚠ **A TEMPLATE BRINGS ITS OWN UNITS AND THE DROPDOWNS DO NOT APPLY**, so
   * naming them here would be this line telling a drafter something the command
   * is not going to do. It said *"from Architectural (imperial).amdt, Decimal
   * Inches, on main"* while producing architectural inches — **truthful about
   * the dropdowns and wrong about the outcome**, which is the harder kind to
   * notice because every word of it was accurate about something.
   *
   * ⚠ It does not NAME the template's units because it does not know them: the
   * dialog holds a path, not a loaded drawing. Saying which is the 1.1 shape —
   * see `newFileCommand`.
   */
  const units = o.templatePath
    ? t("newFile.describe.unitsFromTemplate")
    : t("newFile.describe.units", {
        format: lengthTypeName(o.lengthType),
        unit: baseUnitName(o.baseUnit),
      });
  const bits = [from, units, t("newFile.describe.onBranch", { branch: branchFor(o) })];
  if (o.authorTag) bits.push(t("newFile.describe.asAuthor", { tag: o.authorTag }));
  if (o.firstVersion.trim())
    bits.push(t("newFile.describe.marked", { name: o.firstVersion.trim() }));
  return bits.join(", ");
}
