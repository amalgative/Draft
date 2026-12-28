import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import { newDocument, setUnitsOf, unitsOf } from "../../state/documents";
import { precisionDefaults, useSettingsStore } from "../../state/settingsStore";
import { withPrecisionDefaults, type BaseUnit, type LengthType } from "../../engine/units/units";
import { hasNewSystemServer, requestNewSystem } from "../../ui/newSystemRequest";
import { historyFor } from "../../engine/commands/historyFor";
import { SystemEditCommand } from "../../engine/commands/systemCommands";
import {
  EDITABLE_META,
  SYSTEM_EXTENSION,
  categoryProblem,
  mintSystemId,
  newSystemDefinition,
  systemCounts,
  withMeta,
  type EditableMeta,
  type SystemDefinition,
} from "../../engine/system/systemDefinition";

/**
 * **NEWSYSTEM and SYSPROPS — the `.amsys` document kind's two commands**
 * (*Draft — System Definition Spec* §2 and §8).
 *
 * ⚠ §3.3: *"Nothing here is reachable only by clicking … Every operation in this
 * document has a command-line form and is scriptable headless."* Both are
 * command-line commands first; the menu is a door to them, not their home.
 */

/** Why a name cannot be a system's — the command's own rule, not §1's. */
export function nameProblem(v: string): string | null {
  return v.trim() ? null : t("system.validate.needsName");
}

/** §1's one validation of `category`: not empty. Phrased here; decided in the leaf. */
export function categoryText(v: string): string | null {
  return categoryProblem(v) === "empty" ? t("system.validate.needsCategory") : null;
}

/**
 * NEWSYSTEM — a new `.amsys` system definition, in a new tab (§8: *"Creates an
 * `.amsys`"*).
 *
 * ⚠⚠ **Asks for the two things a system cannot exist without: a NAME and a
 * CATEGORY.** §1 makes the category the one field Draft validates — *"validated
 * as non-empty"* — so the only honest moment to ask is before the system
 * exists. Author and description are optional and SYSPROPS sets them.
 *
 * ⚠⚠ **No origin reference-plane pair, though §8 says NEWSYSTEM makes one.**
 * Reference planes are §4's and §4 is not built: there is nothing to draw, snap
 * to or dimension from, and two rows of an invented shape would fix §4's schema
 * before §4 exists. Recorded in `docs/internal/RELEASE.md` as the first thing §4 adds here.
 *
 * ⚠ **A new TAB, like NEW**, and asked BEFORE the tab exists — so cancelling
 * either prompt leaves nothing behind, and the questions belong to the command
 * line the drafter typed into, not to a tab that has not appeared yet.
 *
 * ⚠ **Headless it refuses, as NEW does**: there is no shell to hold a tab, and
 * half-opening a document nothing can draw in is worse than saying so.
 */
export const newSystemCommand: CommandDef = {
  id: "file.newSystem",
  title: "New System Definition",
  aliases: ["newsystem"],

  async run(ctx) {
    let rawName: string;
    let rawCategory: string;
    let pickedUnits: { lengthType: LengthType; baseUnit: BaseUnit } | null = null;
    if (hasNewSystemServer()) {
      const picked = await requestNewSystem();
      if (!picked) return;
      const np = nameProblem(picked.name);
      if (np) {
        ctx.echo(np, "error");
        return;
      }
      const cp = categoryText(picked.category);
      if (cp) {
        ctx.echo(cp, "error");
        return;
      }
      rawName = picked.name;
      rawCategory = picked.category;
      pickedUnits = { lengthType: picked.lengthType, baseUnit: picked.baseUnit };
    } else {
      const name = await ctx.getString({ prompt: t("system.prompt.name"), validate: nameProblem });
      if (name.kind !== "string") return;
      const category = await ctx.getString({ prompt: t("system.prompt.category"), validate: categoryText });
      if (category.kind !== "string") return;
      rawName = name.value;
      rawCategory = category.value;
    }

    const doc = newDocument(rawName.trim());
    if (!doc) {
      ctx.echo(t("system.refuse.newNeedsWindow"), "error");
      return;
    }
    const { drawing, session } = doc;
    if (pickedUnits) {
      const nextUnits = withPrecisionDefaults(
        { ...unitsOf(drawing), lengthType: pickedUnits.lengthType, baseUnit: pickedUnits.baseUnit },
        precisionDefaults(),
      );
      setUnitsOf(drawing, nextUnits);
      useSettingsStore.getState().setUnits(nextUnits);
    }
    const def = newSystemDefinition({
      id: mintSystemId(),
      name: rawName.trim(),
      category: rawCategory.trim(),
    });
    /**
     * ⚠ The drawing takes the system's NAME, so the tab and SAVE's default file
     * name read what the drafter just typed rather than `Drawing3`. It is the
     * drawing's stored name, as NEW's `DrawingN` is — renaming the system later
     * (SYSPROPS) leaves the file's name alone, because the file is the
     * drafter's.
     */
    drawing.name = def.meta.name;
    drawing.setSystem(def);
    // ⚠ NEW's order: the log is empty, the stack is empty, and nothing here is
    // a change a drafter would be asked to save on close.
    session.versions.hydrate({ deltas: [], marks: [] });
    historyFor(drawing).clear();
    drawing.markSaved();
    ctx.echo(
      t("system.echo.created", {
        name: def.meta.name,
        category: def.meta.category,
        extension: SYSTEM_EXTENSION,
      }),
    );
  },
};

/** Every line SYSPROPS prints about a system — exported for the test. */
export function systemPropertyLines(def: SystemDefinition): string[] {
  const c = systemCounts(def);
  const orNone = (v: string): string => (v.trim() ? v : t("system.props.none"));
  return [
    t("system.props.header", { name: def.meta.name, id: def.id }),
    t("system.props.category", { category: orNone(def.meta.category) }),
    t("system.props.version", { version: def.meta.version }),
    t("system.props.author", { author: orNone(def.meta.author) }),
    t("system.props.description", { description: orNone(def.meta.description) }),
    t("system.props.contents", {
      parameters: tPlural("system.count.parameters", c.parameters),
      planes: tPlural("system.count.referencePlanes", c.referencePlanes),
      lines: tPlural("system.count.referenceLines", c.referenceLines),
      dimensions: tPlural("system.count.dimensions", c.dimensions),
      nested: tPlural("system.count.nested", c.nested),
      representations: tPlural("system.count.representations", c.representations),
    }),
  ];
}

/**
 * The KEYWORD for each editable meta field. ⚠ Canonical English in every
 * language — keywords are typed vocabulary, like command names.
 */
const FIELD_KEYWORDS: Record<EditableMeta, string> = {
  name: "Name",
  category: "Category",
  author: "Author",
  description: "Description",
};

/**
 * SYSPROPS — what a system definition IS, and the four meta fields a drafter
 * may change (§2.2's `meta`).
 *
 * ⚠⚠ **Not in §8's table, and here because §2.2's `meta` is unreachable
 * without it.** NEWSYSTEM asks for a name and a category; a typo in either
 * could otherwise never be fixed, and `author` and `description` could never be
 * set at all. §3.3's rule — every operation has a command-line form — applies
 * to the record as much as to parameters.
 *
 * ⚠ **`version` is shown and NOT editable.** §7's publish bumps it; a
 * hand-typed version is a library lying about what it holds.
 *
 * ⚠ **One field per run**, then the command ends.
 * Each change is ONE undo step on the drawing's own stack (§2.1, §10).
 */
export const systemPropsCommand: CommandDef = {
  id: "file.systemProps",
  title: "System Properties",
  aliases: ["sysprops", "systemprops"],

  async run(ctx) {
    const before = ctx.drawing.system;
    if (!before) {
      ctx.echo(t("system.refuse.notASystem", { command: "NEWSYSTEM" }), "error");
      return;
    }
    for (const line of systemPropertyLines(before)) ctx.echo(line);

    const which = await ctx.getString({
      prompt: t("system.prompt.which"),
      keywords: EDITABLE_META.map((f) => FIELD_KEYWORDS[f]),
      validate: () => t("system.validate.pickField"),
    });
    if (which.kind !== "keyword") return;
    const field = EDITABLE_META.find((f) => FIELD_KEYWORDS[f] === which.keyword);
    if (!field) return;
    await editField(ctx, before, field);
  },
};

async function editField(ctx: CommandContext, before: SystemDefinition, field: EditableMeta): Promise<void> {
  const current = before.meta[field];
  const keyword = FIELD_KEYWORDS[field];
  /**
   * ⚠ Name and category may not be EMPTY (the name is what a library lists, the
   * category is §1's one validation); author and description may, so they take
   * `None` to clear — COMPPARAM's word for "no value" at a prompt.
   */
  const required = field === "name" || field === "category";
  const res = await ctx.getString({
    prompt: current
      ? t("system.prompt.fieldCurrent", { field: keyword, current })
      : t("system.prompt.field", { field: keyword }),
    ...(current ? { defaultValue: current } : {}),
    ...(required ? {} : { keywords: ["None"] }),
    validate: field === "name" ? nameProblem : field === "category" ? categoryText : () => null,
  });
  if (res.kind === "cancelled") return;
  const value = res.kind === "keyword" ? "" : res.value.trim();
  if (value === current) {
    ctx.echo(t("system.echo.fieldUnchanged", { field: keyword }));
    return;
  }
  const after = withMeta(before, field, value);
  // ⚠ CANONICAL ENGLISH undo label — it is versioned vocabulary (`Command.label`).
  ctx.history.execute(new SystemEditCommand(ctx.drawing, before, after, `System ${field}`));
  ctx.echo(
    value
      ? t("system.echo.fieldSet", { field: keyword, value })
      : t("system.echo.fieldCleared", { field: keyword }),
  );
}
