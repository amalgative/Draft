import { AddMaterialCommand, UpdateMaterialCommand } from "../../engine/commands/materialCommands";
import {
  compileShaderGraphToMaterialPatch,
  parseShaderGraphInput,
  shaderGraphLockViolation,
} from "../../engine/render3d/shaderGraph";
import { materialsNamed, newMaterial, newMaterialId } from "../../engine/scene/materialEdit";
import { t } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * SHADERGRAPH — author or edit a material's PBR Shader Node Graph from
 * `.shader.txt`, JSON `ShaderGraphDoc`, or a built-in template id, enforcing
 * `[locked]` shader nodes and committing as one undoable step.
 */
export const shaderGraphCommand: CommandDef = {
  id: "material.shaderGraph",
  title: "Shader Graph",
  aliases: ["shadergraph", "matgraph"],

  async run(ctx) {
    const nameAns = await ctx.getString({ prompt: t("material.shaderGraph.prompt.name") });
    if (nameAns.kind !== "string" || !nameAns.value.trim()) return;
    const name = nameAns.value.trim();

    const graphAns = await ctx.getString({ prompt: t("material.shaderGraph.prompt.graph") });
    if (graphAns.kind !== "string" || !graphAns.value.trim()) return;

    const parsed = parseShaderGraphInput(graphAns.value);
    if ("error" in parsed) {
      ctx.echo(t("material.shaderGraph.refuse.invalid", { reason: parsed.error }), "error");
      return;
    }

    const existing = materialsNamed(ctx.drawing.materials(), name)[0];
    const violations = shaderGraphLockViolation(existing?.shaderGraph, parsed.graph);
    if (violations.length > 0) {
      ctx.echo(t("material.shaderGraph.refuse.locked", { nodes: violations.join(", ") }), "error");
      return;
    }

    const patch = compileShaderGraphToMaterialPatch(parsed.graph, 128);
    if (existing) {
      ctx.history.execute(
        new UpdateMaterialCommand(ctx.drawing, existing.id, patch, t("cmd.material.shaderGraph.title")),
      );
      ctx.echo(
        t("material.shaderGraph.echo.applied", {
          name: existing.name,
          nodes: String(parsed.graph.nodes.length),
        }),
        "info",
      );
      return;
    }

    const created = { ...newMaterial(newMaterialId(), name), ...patch, source: "draft" as const };
    ctx.history.execute(
      new AddMaterialCommand(ctx.drawing, created, undefined, t("cmd.material.shaderGraph.title")),
    );
    ctx.echo(
      t("material.shaderGraph.echo.created", {
        name: created.name,
        nodes: String(parsed.graph.nodes.length),
      }),
      "info",
    );
  },
};
