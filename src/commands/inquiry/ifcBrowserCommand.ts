import { t, tPlural } from "../../i18n/t";
import { getDrawingIfcMetadata, type DrawingIfcRecord } from "../../state/ifcStore";
import type { IfcElementInfo, IfcMetadata, IfcSpatialNode } from "../../io/ifcMetadata";
import type { Drawing } from "../../engine/scene/drawing";
import type { EntityId } from "../../engine/scene/entity";
import type { CommandContext, CommandDef } from "../types";

const KEYWORDS = ["Spatial", "Properties", "Filter", "Select", "Isolate", "Reset", "Done"] as const;

const savedHiddenBeforeIsolate = new WeakMap<Drawing, Map<EntityId, boolean>>();

function collectSubtreeElements(node: IfcSpatialNode, out: Set<number>): void {
  for (const id of node.elementIds) out.add(id);
  for (const child of node.children) collectSubtreeElements(child, out);
}

function resolveMatchingEntityIds(rec: DrawingIfcRecord, drawing: Drawing, query: string): EntityId[] {
  const needle = query.trim().replace(/^#/, "").toLowerCase();
  if (!needle) return [];
  const metadata: IfcMetadata = rec.metadata;
  const stepIds = new Set<number>();

  for (const sp of metadata.spatialById.values()) {
    if (
      String(sp.id) === needle ||
      sp.name.toLowerCase().includes(needle) ||
      sp.ifcType.toLowerCase().includes(needle)
    ) {
      collectSubtreeElements(sp, stepIds);
    }
  }
  for (const el of metadata.elements.values()) {
    if (
      String(el.id) === needle ||
      el.ifcType.toLowerCase().includes(needle) ||
      el.name.toLowerCase().includes(needle) ||
      el.tag.toLowerCase().includes(needle)
    ) {
      stepIds.add(el.id);
    }
  }

  const out: EntityId[] = [];
  const seen = new Set<EntityId>();
  const map = rec.entityIdsByStepId;
  if (map) {
    for (const sid of stepIds) {
      const ids = map.get(sid);
      if (!ids) continue;
      for (const eid of ids) {
        if (!seen.has(eid) && drawing.get(eid)) {
          seen.add(eid);
          out.push(eid);
        }
      }
    }
  }
  return out;
}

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

    if (upper === "SELECT" || upper === "SL") {
      const q = await ctx.getString({ prompt: t("ifcBrowser.prompt.selectQuery") });
      if (q.kind !== "string" || !q.value.trim()) continue;
      const ids = resolveMatchingEntityIds(rec, ctx.drawing, q.value);
      if (ids.length === 0) {
        ctx.echo(t("ifcBrowser.echo.noMatches", { query: q.value.trim() }), "info");
        continue;
      }
      ctx.drawing.setSelection(ids);
      ctx.echo(tPlural("ifcBrowser.echo.selected", ids.length, { query: q.value.trim() }), "info");
      continue;
    }

    if (upper === "ISOLATE" || upper === "I") {
      const q = await ctx.getString({ prompt: t("ifcBrowser.prompt.isolateQuery") });
      if (q.kind !== "string" || !q.value.trim()) continue;
      const ids = resolveMatchingEntityIds(rec, ctx.drawing, q.value);
      if (ids.length === 0) {
        ctx.echo(t("ifcBrowser.echo.noMatches", { query: q.value.trim() }), "info");
        continue;
      }
      const keep = new Set<EntityId>(ids);
      let snap = savedHiddenBeforeIsolate.get(ctx.drawing);
      if (!snap) {
        snap = new Map<EntityId, boolean>();
        for (const e of ctx.drawing.modelSpace().all()) {
          snap.set(e.id, e.hidden === true);
        }
        savedHiddenBeforeIsolate.set(ctx.drawing, snap);
      }
      for (const e of ctx.drawing.modelSpace().all()) {
        const shouldHide = !keep.has(e.id);
        if ((e.hidden === true) !== shouldHide) {
          ctx.drawing.replace({ ...e, ...(shouldHide ? { hidden: true } : { hidden: undefined }) });
        }
      }
      ctx.drawing.setSelection(ids);
      ctx.echo(tPlural("ifcBrowser.echo.isolated", ids.length, { query: q.value.trim() }), "info");
      continue;
    }

    if (upper === "RESET" || upper === "R") {
      const snap = savedHiddenBeforeIsolate.get(ctx.drawing);
      let restored = 0;
      if (snap) {
        for (const e of ctx.drawing.modelSpace().all()) {
          const prevHidden = snap.get(e.id);
          if (prevHidden !== undefined && (e.hidden === true) !== prevHidden) {
            ctx.drawing.replace({ ...e, ...(prevHidden ? { hidden: true } : { hidden: undefined }) });
            restored++;
          }
        }
        savedHiddenBeforeIsolate.delete(ctx.drawing);
      } else if (rec.entityIdsByStepId) {
        for (const ids of rec.entityIdsByStepId.values()) {
          for (const eid of ids) {
            const e = ctx.drawing.get(eid);
            if (e && e.hidden) {
              ctx.drawing.replace({ ...e, hidden: undefined });
              restored++;
            }
          }
        }
      }
      ctx.echo(tPlural("ifcBrowser.echo.reset", restored), "info");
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
