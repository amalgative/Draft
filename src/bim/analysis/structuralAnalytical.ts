/**
 * Pure-TS structural analytical wireframe extractor for BIM models.
 * Deduplicates 3D joint nodes, classifies 1D members and 2D panels, runs BFS
 * load-path connectivity checks from supported bases, and emits wireframe entities.
 */

import type { Drawing } from "../../engine/scene/drawing";
import { makeLine, makePolyline, type Entity } from "../../engine/scene/entity";
import { beamRun, beamSection, beamSoffit } from "../element/beam";
import { braceRun, braceSection } from "../element/brace";
import { columnAt, columnExtent, columnSection } from "../element/column";
import { floorArea, floorThickness, normalisedBoundary } from "../element/floor";
import { resolveFoundation } from "../element/foundation";
import type { ElementModel } from "../element/model";
import { isStructural } from "../element/structural";
import { wallHeight } from "../element/solve";
import { LAYERS_PARAMETER, readLayers, totalThickness } from "../element/wallType";
import type { Element } from "../element/element";

function wallLengthMm(w: Element): number {
  if (!w.location) return 0;
  if (w.location.kind === "line") {
    return Math.hypot(w.location.end.x - w.location.start.x, w.location.end.y - w.location.start.y);
  }
  if (w.location.kind === "arc") {
    let sweep = w.location.endAngle - w.location.startAngle;
    if (sweep < 0) sweep += Math.PI * 2;
    return w.location.radius * sweep;
  }
  return 0;
}

export const ANALYTICAL_LAYER = "S-ANALYTICAL";
export const ANALYTICAL_GENERATED_BY = "bim:analytical-wireframe";

export type AnalyticalSupport = "fixed" | "pinned" | "free";
export type AnalyticalMemberKind = "column" | "beam" | "brace";
export type AnalyticalPanelKind = "wall" | "floor" | "foundation";
export type AnalyticalWarningKind = "disconnected_member" | "missing_foundation" | "long_span";

export interface AnalyticalNode {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly support: AnalyticalSupport;
}

export interface AnalyticalMember {
  readonly id: string;
  readonly elementId: string;
  readonly kind: AnalyticalMemberKind;
  readonly startNodeId: string;
  readonly endNodeId: string;
  readonly lengthMm: number;
  readonly widthMm: number;
  readonly depthMm: number;
  readonly areaMm2: number;
  readonly volumeM3: number;
  readonly material: string;
  readonly endRelease: "fixed" | "pinned";
}

export interface AnalyticalPanel {
  readonly id: string;
  readonly elementId: string;
  readonly kind: AnalyticalPanelKind;
  readonly areaM2: number;
  readonly thicknessMm: number;
  readonly volumeM3: number;
  readonly elevationMm: number;
  readonly material: string;
}

export interface AnalyticalWarning {
  readonly kind: AnalyticalWarningKind;
  readonly elementId: string;
  readonly message: string;
}

export interface StructuralAnalyticalModel {
  readonly nodes: readonly AnalyticalNode[];
  readonly members: readonly AnalyticalMember[];
  readonly panels: readonly AnalyticalPanel[];
  readonly warnings: readonly AnalyticalWarning[];
  readonly totalConcreteOrSteelM3: number;
  readonly maxSpanMm: number;
}

const NODE_SNAP_MM = 25;
const LONG_SPAN_MM = 9000;

function readMaterial(model: ElementModel, typeId: string, params: Record<string, unknown>): string {
  const mat = params.material ?? model.type(typeId)?.values.material;
  return typeof mat === "string" && mat.trim() ? mat.trim() : "unspecified";
}

/** Extract a connected 3D structural analytical wireframe from a BIM `ElementModel`. */
export function extractStructuralAnalyticalModel(model: ElementModel): StructuralAnalyticalModel {
  const levels = model.levels();
  const lowestElev = levels.length > 0 ? Math.min(...levels.map((l) => l.elevation)) : 0;

  const nodes: { id: string; x: number; y: number; z: number; support: AnalyticalSupport }[] = [];
  const members: AnalyticalMember[] = [];
  const panels: AnalyticalPanel[] = [];
  const warnings: AnalyticalWarning[] = [];

  const getOrCreateNode = (x: number, y: number, z: number): string => {
    for (const n of nodes) {
      if (Math.hypot(n.x - x, n.y - y, n.z - z) <= NODE_SNAP_MM) {
        return n.id;
      }
    }
    const id = `N${nodes.length + 1}`;
    nodes.push({ id, x, y, z, support: "free" });
    return id;
  };

  const setSupport = (nodeId: string, support: AnalyticalSupport) => {
    const n = nodes.find((item) => item.id === nodeId);
    if (!n) return;
    if (support === "fixed" || (support === "pinned" && n.support === "free")) {
      n.support = support;
    }
  };

  const foundations = model.elements().filter((e) => e.category === "foundation");
  const foundationColumnIds = new Set<string>();
  const foundationCenters: { x: number; y: number; z: number }[] = [];

  for (const fnd of foundations) {
    if (typeof fnd.parameters.columnId === "string" && fnd.parameters.columnId) {
      foundationColumnIds.add(fnd.parameters.columnId);
    } else if (fnd.host.kind === "element" && fnd.host.id) {
      foundationColumnIds.add(fnd.host.id);
    }
    const res = resolveFoundation(model, fnd);
    if ("refusal" in res) continue;
    const areaMm2 = floorArea(res.loop);
    const thick = Math.max(1, res.top - res.base);
    panels.push({
      id: `P${panels.length + 1}`,
      elementId: fnd.id,
      kind: "foundation",
      areaM2: areaMm2 / 1e6,
      thicknessMm: thick,
      volumeM3: (areaMm2 * thick) / 1e9,
      elevationMm: res.top,
      material: readMaterial(model, fnd.typeId, fnd.parameters),
    });
    if (res.loop.length > 0) {
      const cx = res.loop.reduce((s, p) => s + p.x, 0) / res.loop.length;
      const cy = res.loop.reduce((s, p) => s + p.y, 0) / res.loop.length;
      foundationCenters.push({ x: cx, y: cy, z: res.top });
      const nid = getOrCreateNode(cx, cy, res.top);
      setSupport(nid, "fixed");
    }
  }

  for (const el of model.elements()) {
    if (!isStructural(model, el)) continue;

    if (el.category === "column") {
      const posRes = columnAt(model, el);
      if ("refusal" in posRes) continue;
      const ext = columnExtent(model, el);
      const sec = columnSection(model, el);
      const startId = getOrCreateNode(posRes.at.x, posRes.at.y, ext.base);
      const endId = getOrCreateNode(posRes.at.x, posRes.at.y, ext.top);
      const len = Math.max(0, ext.top - ext.base);
      const areaMm2 = sec.width * sec.depth;
      const hasExplicitFnd =
        foundationColumnIds.has(el.id) ||
        foundationCenters.some((fc) => Math.hypot(fc.x - posRes.at.x, fc.y - posRes.at.y) <= Math.max(600, sec.width * 2));
      if (ext.base <= lowestElev + NODE_SNAP_MM) {
        setSupport(startId, "fixed");
        if (!hasExplicitFnd) {
          warnings.push({
            kind: "missing_foundation",
            elementId: el.id,
            message: [el.id, "missing_foundation"].join(" · "),
          });
        }
      }
      members.push({
        id: `M${members.length + 1}`,
        elementId: el.id,
        kind: "column",
        startNodeId: startId,
        endNodeId: endId,
        lengthMm: len,
        widthMm: sec.width,
        depthMm: sec.depth,
        areaMm2,
        volumeM3: (areaMm2 * len) / 1e9,
        material: readMaterial(model, el.typeId, el.parameters),
        endRelease: "fixed",
      });
      continue;
    }

    if (el.category === "beam") {
      const runRes = beamRun(model, el);
      if ("refusal" in runRes) continue;
      const sec = beamSection(model, el);
      const topZ = beamSoffit(model, el) + sec.depth;
      const startId = getOrCreateNode(runRes.a.x, runRes.a.y, topZ);
      const endId = getOrCreateNode(runRes.b.x, runRes.b.y, topZ);
      const areaMm2 = sec.width * sec.depth;
      if (runRes.length > LONG_SPAN_MM) {
        warnings.push({
          kind: "long_span",
          elementId: el.id,
          message: [el.id, (runRes.length / 1000).toFixed(2) + " m"].join(" · "),
        });
      }
      members.push({
        id: `M${members.length + 1}`,
        elementId: el.id,
        kind: "beam",
        startNodeId: startId,
        endNodeId: endId,
        lengthMm: runRes.length,
        widthMm: sec.width,
        depthMm: sec.depth,
        areaMm2,
        volumeM3: (areaMm2 * runRes.length) / 1e9,
        material: readMaterial(model, el.typeId, el.parameters),
        endRelease: "pinned",
      });
      continue;
    }

    if (el.category === "brace") {
      const runRes = braceRun(model, el);
      if ("refusal" in runRes) continue;
      const sec = braceSection(model, el);
      const startId = getOrCreateNode(runRes.a.x, runRes.a.y, runRes.a.z);
      const endId = getOrCreateNode(runRes.b.x, runRes.b.y, runRes.b.z);
      const areaMm2 = sec.width * sec.depth;
      members.push({
        id: `M${members.length + 1}`,
        elementId: el.id,
        kind: "brace",
        startNodeId: startId,
        endNodeId: endId,
        lengthMm: runRes.length,
        widthMm: sec.width,
        depthMm: sec.depth,
        areaMm2,
        volumeM3: (areaMm2 * runRes.length) / 1e9,
        material: readMaterial(model, el.typeId, el.parameters),
        endRelease: "pinned",
      });
      continue;
    }

    if (el.category === "wall") {
      const len = wallLengthMm(el);
      const h = wallHeight(model, el);
      const ty = model.type(el.typeId);
      const rawLayers = ty?.values[LAYERS_PARAMETER];
      const thick =
        rawLayers !== undefined
          ? totalThickness(readLayers(rawLayers).layers)
          : typeof ty?.values.thickness === "number"
            ? ty.values.thickness
            : 200;
      const elev = model.level(el.level)?.elevation ?? 0;
      const areaMm2 = len * h;
      panels.push({
        id: `P${panels.length + 1}`,
        elementId: el.id,
        kind: "wall",
        areaM2: areaMm2 / 1e6,
        thicknessMm: thick,
        volumeM3: (areaMm2 * thick) / 1e9,
        elevationMm: elev,
        material: readMaterial(model, el.typeId, el.parameters),
      });
      continue;
    }

    if (el.category === "floor" && el.location?.kind === "boundary") {
      const loop = normalisedBoundary(el.location.points);
      const areaMm2 = floorArea(loop);
      const thick = floorThickness(model, el);
      const elev = model.level(el.level)?.elevation ?? 0;
      panels.push({
        id: `P${panels.length + 1}`,
        elementId: el.id,
        kind: "floor",
        areaM2: areaMm2 / 1e6,
        thicknessMm: thick,
        volumeM3: (areaMm2 * thick) / 1e9,
        elevationMm: elev,
        material: readMaterial(model, el.typeId, el.parameters),
      });
    }
  }

  // BFS connectivity from supported nodes
  const adj = new Map<string, Set<string>>();
  for (const n of nodes) adj.set(n.id, new Set());
  for (const m of members) {
    adj.get(m.startNodeId)?.add(m.endNodeId);
    adj.get(m.endNodeId)?.add(m.startNodeId);
  }
  const visited = new Set<string>();
  const queue: string[] = [];
  for (const n of nodes) {
    if (n.support !== "free") {
      visited.add(n.id);
      queue.push(n.id);
    }
  }
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const next of adj.get(cur) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  for (const m of members) {
    if (!visited.has(m.startNodeId) && !visited.has(m.endNodeId)) {
      warnings.push({
        kind: "disconnected_member",
        elementId: m.elementId,
        message: [m.kind, m.elementId, "disconnected"].join(" · "),
      });
    }
  }

  const totalVolume =
    members.reduce((s, m) => s + m.volumeM3, 0) +
    panels.reduce((s, p) => s + p.volumeM3, 0);
  const maxSpanMm = members
    .filter((m) => m.kind === "beam")
    .reduce((mx, m) => Math.max(mx, m.lengthMm), 0);

  return {
    nodes,
    members,
    panels,
    warnings,
    totalConcreteOrSteelM3: totalVolume,
    maxSpanMm,
  };
}

export function serializeAnalyticalJson(report: StructuralAnalyticalModel): string {
  return JSON.stringify(report, null, 2);
}

/** Export a Structural Analysis Format (SAF)-style CSV table of 1D members and 2D panels. */
export function formatAnalyticalSafCsv(report: StructuralAnalyticalModel): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const nodeMap = new Map(report.nodes.map((n) => [n.id, n]));
  const rows: string[] = [
    ["Kind", "Id", "ElementId", "StartNode", "EndNode", "LengthOrElevMm", "WidthOrThickMm", "DepthMm", "AreaM2", "VolumeM3", "Material", "Release"].join(","),
  ];
  for (const m of report.members) {
    const sn = nodeMap.get(m.startNodeId);
    const en = nodeMap.get(m.endNodeId);
    rows.push(
      [
        m.kind,
        m.id,
        m.elementId,
        sn ? `${sn.id}(${sn.x.toFixed(0)};${sn.y.toFixed(0)};${sn.z.toFixed(0)})` : m.startNodeId,
        en ? `${en.id}(${en.x.toFixed(0)};${en.y.toFixed(0)};${en.z.toFixed(0)})` : m.endNodeId,
        m.lengthMm.toFixed(1),
        m.widthMm.toFixed(1),
        m.depthMm.toFixed(1),
        (m.areaMm2 / 1e6).toFixed(4),
        m.volumeM3.toFixed(4),
        m.material,
        m.endRelease,
      ].map(esc).join(","),
    );
  }
  for (const p of report.panels) {
    rows.push(
      [
        p.kind,
        p.id,
        p.elementId,
        "",
        "",
        p.elevationMm.toFixed(1),
        p.thicknessMm.toFixed(1),
        "",
        p.areaM2.toFixed(3),
        p.volumeM3.toFixed(4),
        p.material,
        "",
      ].map(esc).join(","),
    );
  }
  return rows.join("\n");
}

/**
 * Emit (or toggle off) analytical centerlines & support triangle markers
 * on layer `S-ANALYTICAL` with `generatedBy: "bim:analytical-wireframe"`.
 */
export function emitAnalyticalWireframeEntities(
  drawing: Drawing,
  report: StructuralAnalyticalModel,
): { emitted: number; removed: number } {
  const existing = [...drawing.all()]
    .filter((e) => e.generatedBy === ANALYTICAL_GENERATED_BY)
    .map((e) => e.id);
  if (existing.length > 0) {
    drawing.remove(existing);
    return { emitted: 0, removed: existing.length };
  }

  const nodeMap = new Map(report.nodes.map((n) => [n.id, n]));
  const toAdd: Entity[] = [];
  for (const m of report.members) {
    const a = nodeMap.get(m.startNodeId);
    const b = nodeMap.get(m.endNodeId);
    if (!a || !b) continue;
    const line = makeLine(drawing.nextId(), { x: a.x, y: a.y }, { x: b.x, y: b.y }, ANALYTICAL_LAYER);
    toAdd.push({ ...line, generatedBy: ANALYTICAL_GENERATED_BY });
  }
  for (const n of report.nodes) {
    if (n.support === "free") continue;
    const r = 180;
    const tri = makePolyline(
      drawing.nextId(),
      [
        { x: n.x, y: n.y, bulge: 0 },
        { x: n.x - r, y: n.y - r * 1.4, bulge: 0 },
        { x: n.x + r, y: n.y - r * 1.4, bulge: 0 },
      ],
      true,
      ANALYTICAL_LAYER,
    );
    toAdd.push({ ...tri, generatedBy: ANALYTICAL_GENERATED_BY });
  }
  for (const ent of toAdd) drawing.add(ent);
  return { emitted: toAdd.length, removed: 0 };
}
