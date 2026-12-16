import { t } from "../../i18n/t";
import { getDrawingIfcMetadata, type DrawingIfcRecord } from "../../state/ifcStore";
import type { IfcElementInfo, IfcSpatialNode } from "../../io/ifcMetadata";
import type { CommandContext, CommandDef } from "../types";

const KEYWORDS = ["Spatial", "Properties", "Filter", "Done"] as const;

function spatialLineMessage(node: IfcSpatialNode, depth: number): string {
  const indent = "  ".repeat(depth);
  const elev = node.elevation !== null ? ` @ ${node.elevation}` : "";
  return t("ifcBrowser.echo.spatialNode", {
    indent,
    type: node.ifcType,
    name: node.name,
    elev,
    elements: node.elementIds.length,
    psets: node.propertySets.length,
  });
}

function elementLineMessage(
  el: IfcElementInfo,
  spatialById: ReadonlyMap<number, IfcSpatialNode>,
): string {
  const host = el.parentSpatialId !== null ? spatialById.get(el.parentSpatialId)?.name : undefined;
  const inSpatial = host ? ` @ ${host}` : "";
  return `#${el.id} [${el.ifcType}] ${el.name}${inSpatial} (${el.propertySets.length} Psets)`;
}

function propertyLineMessage(psetName: string, propName: string, val: string): string {
  return `  ${psetName}.${propName} = ${val || "<empty>"}`;
}

export async function runIfcBrowser(
  ctx: CommandContext,
  lookup: (drawingId: string) => DrawingIfcRecord | null = getDrawingIfcMetadata,
): Promise<void> {
  const rec = lookup(ctx.drawing.id);
  if (!rec) {
    ctx.echo(t("ifcBrowser.refuse.none"), "info");
    return;
  }

  const { file, metadata } = rec;
  ctx.echo(
    t("ifcBrowser.echo.summary", {
      file,
      spatial: metadata.spatialById.size,
      elements: metadata.elements.size,
      psets: metadata.totalPropertySets,
    }),
  );

  for (;;) {
    const res = await ctx.getString({
      prompt: t("ifcBrowser.prompt.mode"),
      keywords: [...KEYWORDS],
    });
    if (res.kind === "cancelled") return;
    const cmd = res.kind === "keyword" ? res.keyword : res.value.trim();
    const upper = cmd.toUpperCase();
    if (!cmd || upper === "DONE") return;

    if (upper === "SPATIAL" || upper === "S") {
      if (metadata.roots.length === 0) {
        ctx.echo(t("ifcBrowser.echo.noSpatial"), "info");
        continue;
      }
      const visit = (node: IfcSpatialNode, depth: number) => {
        ctx.echo(spatialLineMessage(node, depth));
        for (const child of node.children) visit(child, depth + 1);
      };
      for (const root of metadata.roots) visit(root, 0);
      continue;
    }

    if (upper === "PROPERTIES" || upper === "P") {
      const q = await ctx.getString({ prompt: t("ifcBrowser.prompt.elementQuery") });
      if (q.kind !== "string" || !q.value.trim()) continue;
      const needle = q.value.trim().replace(/^#/, "").toLowerCase();
      const matches: IfcElementInfo[] = [];
      for (const el of metadata.elements.values()) {
        if (
          String(el.id) === needle ||
          el.name.toLowerCase().includes(needle) ||
          el.tag.toLowerCase().includes(needle)
        ) {
          matches.push(el);
        }
      }
      if (matches.length === 0) {
        ctx.echo(t("ifcBrowser.echo.noMatches", { query: q.value.trim() }), "info");
        continue;
      }
      for (const el of matches.slice(0, 10)) {
        ctx.echo(elementLineMessage(el, metadata.spatialById));
        for (const pset of el.propertySets) {
          for (const prop of pset.properties) {
            ctx.echo(propertyLineMessage(pset.name, prop.name, prop.value));
          }
        }
      }
      continue;
    }

    if (upper === "FILTER" || upper === "F") {
      const q = await ctx.getString({ prompt: t("ifcBrowser.prompt.classFilter") });
      if (q.kind !== "string" || !q.value.trim()) continue;
      const needle = q.value.trim().toUpperCase();
      const matches: IfcElementInfo[] = [];
      for (const el of metadata.elements.values()) {
        if (el.ifcType.includes(needle)) matches.push(el);
      }
      if (matches.length === 0) {
        ctx.echo(t("ifcBrowser.echo.noMatches", { query: q.value.trim() }), "info");
        continue;
      }
      for (const el of matches.slice(0, 25)) {
        ctx.echo(elementLineMessage(el, metadata.spatialById));
      }
      continue;
    }
  }
}

export const ifcBrowserCommand: CommandDef = {
  id: "inquiry.ifcbrowser",
  title: "IFC Browser",
  aliases: ["ifcbrowser", "ifcinfo", "bimprops"],

  async run(ctx) {
    await runIfcBrowser(ctx);
  },
};
