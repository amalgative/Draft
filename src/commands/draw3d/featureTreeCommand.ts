import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import {
  applyFeatureParam,
  buildFeatureTree,
  editableFeatureParams,
  flattenFeatureTree,
  regenerateFeatureTree,
  type FeatureTreeNode,
} from "../../engine/scene/featureTree";

function featureNodeMessage(node: FeatureTreeNode): string {
  const indent = "| ".repeat(node.depth);
  const paramEntries = Object.entries(node.parameters).map(
    ([k, v]) => `${k}=${Number(v.toFixed(4))}`,
  );
  const params = paramEntries.length ? paramEntries.join(", ") : "-";
  return t("featureTree.echo.node", {
    indent,
    id: node.id,
    kind: node.kind,
    params,
  });
}

/** FEATURETREE — inspect the parametric 2D-to-3D history tree, edit feature parameters, or regenerate. */
export const featureTreeCommand: CommandDef = {
  id: "draw3d.featuretree",
  title: "Feature Tree",
  aliases: ["featuretree", "ftree", "history3d"],

  async run(ctx) {
    const roots = buildFeatureTree(ctx.drawing);
    const flat = flattenFeatureTree(roots);
    if (flat.length === 0) {
      ctx.refuse(t("featureTree.refuse.empty"));
      return;
    }

    for (const node of flat) {
      ctx.echo(featureNodeMessage(node));
    }

    for (;;) {
      const actRes = await ctx.getString({
        prompt: t("featureTree.prompt.action"),
        keywords: ["EditParam", "EditSketch", "Regen", "Done"],
        defaultValue: "Done",
      });
      if (actRes.kind === "cancelled") return;
      const action = (actRes.kind === "keyword" ? actRes.keyword : actRes.value)
        .trim()
        .toLowerCase();

      if (action === "done" || action === "") return;

      if (action === "regen" || action === "r") {
        const res = regenerateFeatureTree(ctx.drawing);
        if (!res.solvedConstraints) {
          ctx.refuse(t("featureTree.refuse.constraintFailed"));
        } else {
          ctx.echo(
            t("featureTree.echo.regenerated", {
              updated: String(res.updatedEntities),
              views: String(res.refreshedViews),
            }),
          );
        }
        continue;
      }

      const idRes = await ctx.getString({
        prompt: t("featureTree.prompt.featureId"),
        defaultValue: flat[0]!.id,
      });
      if (idRes.kind === "cancelled") return;
      const targetId = (idRes.kind === "keyword" ? idRes.keyword : idRes.value).trim();
      const target = ctx.drawing.get(targetId);
      if (!target) {
        ctx.refuse(t("featureTree.refuse.notFound", { id: targetId }));
        continue;
      }

      if (action === "editsketch" || action === "sketch") {
        const opened = ctx.drawing.openSourceEdit(target.id);
        if (opened.length === 0) {
          ctx.drawing.openSourceEdit(null);
          ctx.refuse(t("featureTree.refuse.noSources"));
          continue;
        }
        ctx.echo(t("featureTree.echo.sourceOpened", { id: target.id }));
        return;
      }

      if (target.type !== "solid") {
        ctx.refuse(t("featureTree.refuse.notSolid"));
        continue;
      }

      const params = editableFeatureParams(target);
      const paramNames = Object.keys(params);
      if (paramNames.length === 0) {
        ctx.refuse(t("featureTree.refuse.noEditableParams"));
        continue;
      }

      const paramRes = await ctx.getString({
        prompt: t("featureTree.prompt.paramName", { available: paramNames.join(", ") }),
        keywords: paramNames,
        defaultValue: paramNames[0]!,
      });
      if (paramRes.kind === "cancelled") return;
      const paramName = (paramRes.kind === "keyword" ? paramRes.keyword : paramRes.value).trim();

      const currentVal = params[paramName];
      const valRes = await ctx.getValue({
        prompt: t("featureTree.prompt.paramValue", { name: paramName }),
        defaultValue: currentVal ?? 1,
      });
      if (valRes.kind !== "value") return;

      const updated = applyFeatureParam(target, paramName, valRes.value, (id) => ctx.drawing.get(id));
      if (!updated) {
        ctx.refuse(t("featureTree.refuse.invalidParamValue"));
        continue;
      }

      if (ctx.modify([target], [updated], "FEATURETREE")) {
        ctx.echo(
          t("featureTree.echo.paramUpdated", {
            id: target.id,
            name: paramName,
            value: String(valRes.value),
          }),
        );
      }
    }
  },
};
