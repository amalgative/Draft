import type { Command } from "../../engine/commands/history";
import type { Entity } from "../../engine/scene/entity";
import { assignMaterial, materialsNamed } from "../../engine/scene/materialEdit";
import {
  MATERIAL_PRESET_NAMES,
  makePresetMaterial,
  type MaterialPresetName,
} from "../../engine/render3d/pbrMaterials";
import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * MATERIALPRESET — create one of the built-in 3D PBR material presets
 * (with procedural textures) and optionally assign it to selected objects.
 */
export const materialPresetCommand: CommandDef = {
  id: "material.preset",
  title: "Material Preset",
  aliases: ["materialpreset", "matpreset"],

  async run(ctx) {
    const ans = await ctx.getValue({
      prompt: t("material.preset.prompt.choose"),
      keywords: [...MATERIAL_PRESET_NAMES],
      emptyKeyword: "OakWood",
    });
    if (ans.kind === "cancelled") return;

    const kw =
      ans.kind === "keyword"
        ? (ans.keyword as MaterialPresetName)
        : MATERIAL_PRESET_NAMES[ans.value - 1];
    if (!kw) return;

    const existing = materialsNamed(ctx.drawing.materials(), kw)[0];
    const mat = existing ?? makePresetMaterial(kw, `mat-preset-${kw.toLowerCase()}`);

    const selectedIds = [...ctx.drawing.selected];
    const selectedEntities = selectedIds
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);

    const { before, after } = selectedEntities.length
      ? assignMaterial(selectedEntities, mat.id)
      : { before: [] as Entity[], after: [] as Entity[] };

    const hadMaterial = !!existing;
    const prevList = ctx.drawing.materials();

    const cmd: Command = {
      label: t("cmd.material.preset.title"),
      do: () => {
        if (!hadMaterial) ctx.drawing.setMaterial(mat);
        if (after.length) ctx.drawing.replaceMany(after);
      },
      undo: () => {
        if (before.length) ctx.drawing.replaceMany(before);
        if (!hadMaterial) ctx.drawing.setMaterials(prevList);
      },
    };
    ctx.history.execute(cmd);

    if (after.length > 0) {
      ctx.echo(
        tPlural("material.preset.echo.assigned", after.length, { name: mat.name }),
        "info",
      );
    } else {
      ctx.echo(t("material.preset.echo.created", { name: mat.name }), "info");
    }
  },
};
