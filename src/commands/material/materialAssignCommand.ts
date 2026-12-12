import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";
import type { Entity } from "../../engine/scene/entity";
import { blocked, needsMaterials } from "../availability";
import { assignMaterial, materialsNamed } from "../../engine/scene/materialEdit";

/**
 * MATERIALASSIGN — give the selected objects a material, or take theirs away
 * (`docs/internal/MATERIALS_SCOPE.md` §9).
 *
 * The typed half of the Materials panel's Assign button and the Properties
 * palette's Material row; all three build their change with ONE function,
 * `assignMaterial`, so which objects can take a material is decided once.
 *
 * ⚠ **`None` CLEARS**, canonical like every prompt keyword — a macro typed in
 * French still says `None`. A material literally called "None" is still
 * reachable from the panel; at this prompt the keyword wins, which is the rule
 * every keyword prompt here already has.
 *
 * ⚠⚠ **A NAME that several materials share is REFUSED, not guessed.** One real
 * model holds five materials called `White`; picking the first would be right
 * one time in five and say nothing. The refusal sends the drafter to the panel,
 * where each row is its own material.
 *
 * ⚠ **One undo step**, through `ctx.modify`, which also carries §17.4's refusal
 * of generated geometry.
 */
export const materialAssignCommand: CommandDef = {
  id: "material.assign",
  title: "Assign Material",
  aliases: ["materialassign"],
  unavailable: needsMaterials,

  async run(ctx) {
    if (blocked(materialAssignCommand, ctx)) return;
    const sel = await ctx.getSelection({ prompt: t("prompt.selectObjects"), useExisting: true });
    if (sel.kind !== "selection" || !sel.ids.length) return;
    const picked = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);
    if (!picked.length) return;

    const res = await ctx.getString({
      prompt: t("material.prompt.name"),
      keywords: ["None"],
      validate: (v) => {
        const found = materialsNamed(ctx.drawing.materials(), v);
        if (found.length === 1) return null;
        return found.length
          ? t("material.refuse.ambiguous", { name: v.trim(), count: found.length, materials: "MATERIALS" })
          : t("material.refuse.noSuchNamed", { name: v.trim() });
      },
    });
    if (res.kind === "cancelled") return;
    const material =
      res.kind === "string" ? materialsNamed(ctx.drawing.materials(), res.value)[0] : undefined;
    // `None` is the only keyword; anything else that is not a found name was
    // already refused by `validate`.
    if (res.kind === "string" && !material) return;

    const { before, after, skipped } = assignMaterial(picked, material?.id);
    if (skipped) ctx.echo(tPlural("material.echo.skipped", skipped));
    if (!before.length) {
      ctx.echo(t("material.echo.nothingChanged"));
      return;
    }
    if (!ctx.modify(before, after, material ? "Assign material" : "Clear material")) return;
    ctx.echo(materialAssignMessage(before.length, material?.name));
  },
};

/**
 * What MATERIALASSIGN says it did. ⚠ Named `…Message` for `echoInventory.test.ts`
 * (`drawOrderMessage`'s note): two whole sentences, never one with a verb
 * interpolated into it. ⚠ Exported for the Materials panel's Assign and Clear
 * buttons, which say the same thing on the command line (fix/068).
 */
export function materialAssignMessage(count: number, name: string | undefined): string {
  return name === undefined
    ? tPlural("material.echo.cleared", count)
    : tPlural("material.echo.assigned", count, { name });
}
