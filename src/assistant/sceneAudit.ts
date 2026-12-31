import type { Drawing } from "../engine/scene/drawing";
import { entityBounds } from "../engine/scene/entity";
import { collectScatterExclusionRegions } from "../engine/geometry/scatter3d";
import {
  getLightingState,
  updateLightingState,
  type GroundSurfaceStyle,
} from "../engine/render3d/lightingRig";

/**
 * AI Visual Self-Critique & Scene Health Auditor (`SCENEAUDIT` / `VISUALCRITIC`).
 * Detects entourage inside buildings, floating solids, overlapping text labels,
 * and missing site ground context, with deterministic 1-click auto-healing.
 */

export type SceneIssueCode =
  | "ENTOURAGE_IN_BUILDING"
  | "FLOATING_SOLID"
  | "OVERLAPPING_TEXT"
  | "MISSING_GROUND_CONTEXT";

export interface SceneAuditIssue {
  readonly code: SceneIssueCode;
  readonly severity: "error" | "warning" | "info";
  readonly message: string;
  readonly entityIds: readonly string[];
}

export interface SceneAuditReport {
  readonly ok: boolean;
  readonly issueCount: number;
  readonly issues: readonly SceneAuditIssue[];
}

function overlapRatio(
  a: { minX: number; minY: number; maxX: number; maxY: number },
  b: { minX: number; minY: number; maxX: number; maxY: number },
): number {
  const ox = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX));
  const oy = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
  if (ox <= 0 || oy <= 0) return 0;
  const inter = ox * oy;
  const areaA = Math.max(1e-3, (a.maxX - a.minX) * (a.maxY - a.minY));
  const areaB = Math.max(1e-3, (b.maxX - b.minX) * (b.maxY - b.minY));
  return inter / Math.min(areaA, areaB);
}

export function auditDrawingScene(
  drawing: Drawing,
  opts?: { readonly groundStyle?: GroundSurfaceStyle },
): SceneAuditReport {
  const all = [...drawing.modelSpace().all()];
  const issues: SceneAuditIssue[] = [];

  // Compute overall scene XY extent for exclusion collection
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let solidCount = 0;
  let hasTopo = false;
  const entourageRefs = [];
  const texts = [];
  const solids = [];

  for (const e of all) {
    if (e.type === "solid") {
      solidCount++;
      solids.push(e);
      if (e.layerId.toUpperCase().includes("TOPO")) hasTopo = true;
    } else if (e.type === "blockref" && e.layerId === "ENTOURAGE_3D") {
      entourageRefs.push(e);
    } else if (e.type === "text") {
      texts.push(e);
    }
    const b = entityBounds(e);
    if (Number.isFinite(b.minX) && Number.isFinite(b.maxX) && Number.isFinite(b.minY) && Number.isFinite(b.maxY)) {
      minX = Math.min(minX, b.minX);
      maxX = Math.max(maxX, b.maxX);
      minY = Math.min(minY, b.minY);
      maxY = Math.max(maxY, b.maxY);
    }
  }

  // 1. Entourage inside building footprint check
  if (entourageRefs.length > 0 && Number.isFinite(minX)) {
    const region = [
      { x: minX - 2000, y: minY - 2000 },
      { x: maxX + 2000, y: minY - 2000 },
      { x: maxX + 2000, y: maxY + 2000 },
      { x: minX - 2000, y: maxY + 2000 },
    ];
    const exclusions = collectScatterExclusionRegions(all, region, {
      ignoreLayerIds: new Set(["ENTOURAGE_3D", "SITE_TOPO"]),
    });
    const insideIds: string[] = [];
    for (const ref of entourageRefs) {
      const hit = exclusions.some(
        (r) => ref.at.x >= r.minX && ref.at.x <= r.maxX && ref.at.y >= r.minY && ref.at.y <= r.maxY,
      );
      if (hit) insideIds.push(ref.id);
    }
    if (insideIds.length > 0) {
      issues.push({
        code: "ENTOURAGE_IN_BUILDING",
        severity: "error",
        message: `${insideIds.length} entourage ${insideIds.length === 1 ? "instance" : "instances"} placed inside an existing building footprint.`,
        entityIds: insideIds,
      });
    }
  }

  // 2. Floating solids check (elevation > 100mm with no solid below matching XY)
  const lowBoxes = solids
    .filter((s) => (s.elevation ?? 0) <= 100 && s.layerId !== "ENTOURAGE_3D")
    .map((s) => entityBounds(s));
  const floatingIds: string[] = [];
  for (const s of solids) {
    if (s.layerId === "ENTOURAGE_3D" || s.layerId === "SITE_TOPO") continue;
    if ((s.elevation ?? 0) <= 100) continue;
    const sb = entityBounds(s);
    const supported = lowBoxes.some((lb) => overlapRatio(sb, lb) > 0.05);
    if (!supported) floatingIds.push(s.id);
  }
  if (floatingIds.length > 0) {
    issues.push({
      code: "FLOATING_SOLID",
      severity: "warning",
      message: `${floatingIds.length} elevated ${floatingIds.length === 1 ? "solid has" : "solids have"} no visible support below.`,
      entityIds: floatingIds,
    });
  }

  // 3. Overlapping text labels check
  const textBoxes = texts.map((t) => ({ id: t.id, box: entityBounds(t) }));
  const overlapTextIds = new Set<string>();
  for (let i = 0; i < textBoxes.length; i++) {
    for (let j = i + 1; j < textBoxes.length; j++) {
      if (overlapRatio(textBoxes[i]!.box, textBoxes[j]!.box) > 0.35) {
        overlapTextIds.add(textBoxes[j]!.id);
      }
    }
  }
  if (overlapTextIds.size > 0) {
    issues.push({
      code: "OVERLAPPING_TEXT",
      severity: "warning",
      message: `${overlapTextIds.size} text ${overlapTextIds.size === 1 ? "annotation overlaps" : "annotations overlap"} other labels by more than 35%.`,
      entityIds: [...overlapTextIds],
    });
  }

  // 4. Missing site ground context check
  const groundStyle = opts?.groundStyle ?? getLightingState().groundStyle ?? "shadow";
  if (solidCount > 0 && groundStyle === "shadow" && !hasTopo) {
    issues.push({
      code: "MISSING_GROUND_CONTEXT",
      severity: "info",
      message: "No solid site ground plane or topography mesh is enabled for 3D renders.",
      entityIds: [],
    });
  }

  return {
    ok: issues.filter((i) => i.severity === "error").length === 0,
    issueCount: issues.length,
    issues,
  };
}

export function autoFixSceneIssues(
  drawing: Drawing,
  report: SceneAuditReport,
): { readonly fixedCount: number; readonly actions: readonly string[] } {
  const ms = drawing.modelSpace();
  const actions: string[] = [];
  let fixedCount = 0;

  for (const issue of report.issues) {
    if (issue.code === "ENTOURAGE_IN_BUILDING") {
      let removed = 0;
      for (const id of issue.entityIds) {
        if (ms.get(id)) {
          ms.remove([id]);
          removed++;
        }
      }
      if (removed > 0) {
        fixedCount += removed;
        actions.push(`Removed ${removed} entourage ${removed === 1 ? "instance" : "instances"} inside building footprints.`);
      }
    } else if (issue.code === "OVERLAPPING_TEXT") {
      let moved = 0;
      for (const id of issue.entityIds) {
        const ent = ms.get(id);
        if (ent && ent.type === "text") {
          const h = Math.max(120, ent.height || 240);
          ms.put({ ...ent, at: { x: ent.at.x, y: ent.at.y + h * 1.45 } });
          moved++;
        }
      }
      if (moved > 0) {
        fixedCount += moved;
        actions.push(`Offset ${moved} overlapping text ${moved === 1 ? "label" : "labels"}.`);
      }
    } else if (issue.code === "MISSING_GROUND_CONTEXT") {
      updateLightingState({ groundStyle: "grass", groundPlane: true });
      fixedCount++;
      actions.push("Enabled grass site ground plane for 3D context.");
    }
  }

  return { fixedCount, actions };
}
