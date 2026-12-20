/**
 * Live BIM section and elevation projection reusing Draft's `generateAssocViewEntities`
 * (`assocViews.ts` + `flatshot` + `sectionSolidsByPlane`), plus level datum lines/labels.
 */

import { t } from "../../i18n/t";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, makePolyline, makeText, solidFacesOf, type Entity, type SolidEntity } from "../../engine/scene/entity";
import { generateAssocViewEntities } from "../../engine/render3d/assocViews";
import { PRESET_VIEWS, type ViewAngles } from "../../engine/render3d/views";
import { graphKey } from "../element/ids";
import type { ElementModel } from "../element/model";
import { elementOfEmitted, regenerate } from "../element/solve";
import { paperToModel, type ElevationDirection, type SectionCut, type View } from "./view";

function elevationAngles(dir: ElevationDirection = "south"): ViewAngles {
  switch (dir) {
    case "north":
      return PRESET_VIEWS.back;
    case "east":
      return PRESET_VIEWS.right;
    case "west":
      return PRESET_VIEWS.left;
    case "south":
    default:
      return PRESET_VIEWS.front;
  }
}

function defaultCutThroughSolids(solids: readonly SolidEntity[]): {
  start: { x: number; y: number };
  end: { x: number; y: number };
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const s of solids) {
    for (const face of solidFacesOf(s, 1)) {
      for (const p of face) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
    }
  }
  if (!Number.isFinite(minX)) {
    return { start: { x: -5000, y: 0 }, end: { x: 5000, y: 0 } };
  }
  const midY = (minY + maxY) / 2;
  return { start: { x: minX - 1000, y: midY }, end: { x: maxX + 1000, y: midY } };
}

function horizontalBounds(entities: readonly Entity[]): { minX: number; maxX: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  const bump = (x: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
  };
  for (const e of entities) {
    if (e.type === "line") {
      bump(e.a.x);
      bump(e.b.x);
    } else if (e.type === "polyline") {
      for (const v of e.vertices) bump(v.x);
    } else if (e.type === "arc" || e.type === "circle") {
      bump(e.center.x - e.radius);
      bump(e.center.x + e.radius);
    }
  }
  if (!Number.isFinite(minX)) return { minX: -5000, maxX: 5000 };
  return { minX, maxX };
}

/**
 * Project the visible BIM 3D solids onto a 2D section cut or elevation plane with
 * level datum reference lines, tagged with BIM `graphKey` metadata so `syncEmitted`
 * reconciles them automatically in one undoable regeneration.
 */
export function projectBimSectionOrElevation(
  model: ElementModel,
  view: View,
  visibleIds?: ReadonlySet<string>,
): Entity[] {
  const regen = regenerate(
    model,
    visibleIds
      ? { detailLevel: view.detailLevel, scale: view.scale, visible: visibleIds }
      : undefined,
  );
  let solids = regen.entities.filter((e): e is SolidEntity => e.type === "solid");
  if (view.type === "elevation" && view.cropBox) {
    const pad = 500;
    const minX = Math.min(view.cropBox.minX, view.cropBox.maxX) - pad;
    const maxX = Math.max(view.cropBox.minX, view.cropBox.maxX) + pad;
    const minY = Math.min(view.cropBox.minY, view.cropBox.maxY) - pad;
    const maxY = Math.max(view.cropBox.minY, view.cropBox.maxY) + pad;
    solids = solids.filter((s) => {
      let sMinX = Infinity;
      let sMaxX = -Infinity;
      let sMinY = Infinity;
      let sMaxY = -Infinity;
      for (const face of solidFacesOf(s, 1)) {
        for (const p of face) {
          if (p.x < sMinX) sMinX = p.x;
          if (p.x > sMaxX) sMaxX = p.x;
          if (p.y < sMinY) sMinY = p.y;
          if (p.y > sMaxY) sMaxY = p.y;
        }
      }
      if (!Number.isFinite(sMinX)) return true;
      return sMaxX >= minX && sMinX <= maxX && sMaxY >= minY && sMinY <= maxY;
    });
  }
  const ownerKey = graphKey("grid", `view:${view.id}`);

  // Group solids by source BIM element so clicking any line in a live section/elevation
  // selects the real BIM element in the Inspector instead of the section view frame.
  const groups = new Map<string, { tag: string; solids: SolidEntity[] }>();
  for (const s of solids) {
    const elId = elementOfEmitted(s);
    const el = elId ? model.element(elId) : undefined;
    const tag = el ? graphKey("element", el.id) : ownerKey;
    const g = groups.get(tag) ?? { tag, solids: [] };
    g.solids.push(s);
    groups.set(tag, g);
  }

  let seq = 0;
  const nextId = () => `bv:${view.id}:${++seq}`;
  const out: Entity[] = [];

  if (solids.length > 0) {
    const cut: SectionCut = view.sectionCut ?? defaultCutThroughSolids(solids);
    const dx = cut.end.x - cut.start.x;
    const dy = cut.end.y - cut.start.y;
    const len = Math.hypot(dx, dy) || 1;
    const sign = cut.flip ? -1 : 1;
    const nx = (dy / len) * sign;
    const ny = (-dx / len) * sign;
    const offset = nx * cut.start.x + ny * cut.start.y;
    const sectionAngles: ViewAngles = { azimuth: Math.atan2(ny, nx), elevation: 0 };

    for (const group of groups.values()) {
      const tmp = new Drawing(`bim-proj-${view.id}`, view.name);
      for (const s of group.solids) {
        tmp.modelSpace().put({ ...s, generatedBy: undefined } as Entity);
      }
      if (view.type === "elevation") {
        const angles = elevationAngles(view.elevationDirection);
        const gen = generateAssocViewEntities(
          tmp,
          { kind: "base", view: angles, scale: 1, curvedHlr: true },
          nextId,
        );
        for (const ent of gen.entities) {
          out.push({ ...ent, generatedBy: group.tag } as Entity);
        }
      } else {
        const cutGen = generateAssocViewEntities(
          tmp,
          {
            kind: "section",
            view: sectionAngles,
            scale: 1,
            sectionPlane: { normal: { x: nx, y: ny, z: 0 }, offset },
          },
          nextId,
        );
        for (const ent of cutGen.entities) {
          out.push({ ...ent, lineweight: 0.5, generatedBy: group.tag } as Entity);
        }

        // Add subtle background elevation edges so openings/walls behind the cut plane read clearly.
        const bgGen = generateAssocViewEntities(
          tmp,
          { kind: "base", view: sectionAngles, scale: 1, curvedHlr: false },
          nextId,
        );
        for (const ent of bgGen.entities) {
          out.push({
            ...ent,
            ...DEFAULT_APPEARANCE,
            lineweight: 0.18,
            generatedBy: group.tag,
          } as Entity);
        }
      }
    }
  }

  // Horizontal level datum lines, triangle target markers, and annotations across projected extents.
  const bounds = horizontalBounds(out);
  const pad = Math.max(1000, (bounds.maxX - bounds.minX) * 0.12);
  const left = bounds.minX - pad;
  const right = bounds.maxX + pad;
  const textH = paperToModel(2.5, { scale: view.scale });
  const triH = textH * 0.9;

  for (const lvl of model.levels()) {
    const lvlKey = graphKey("level", lvl.id);
    out.push({
      ...makeLine(`${view.id}:lvl:${lvl.id}`, { x: left, y: lvl.elevation }, { x: right, y: lvl.elevation }, "0"),
      linetype: "DASHED",
      generatedBy: lvlKey,
    } as Entity);
    // Level datum triangle marker on the right datum end (architectural inverted triangle).
    out.push({
      ...makePolyline(
        `${view.id}:lvltri:${lvl.id}`,
        [
          { x: right, y: lvl.elevation, bulge: 0 },
          { x: right - triH * 0.65, y: lvl.elevation + triH, bulge: 0 },
          { x: right + triH * 0.65, y: lvl.elevation + triH, bulge: 0 },
        ],
        true,
        "0",
      ),
      generatedBy: lvlKey,
    } as Entity);
    out.push({
      ...makeText(
        `${view.id}:lvltxt:${lvl.id}`,
        { x: right + textH * 0.85, y: lvl.elevation + textH * 0.3 },
        t("bim.section.levelLabel", { name: lvl.name, elevation: Math.round(lvl.elevation) }),
        textH,
        "0",
      ),
      generatedBy: lvlKey,
    } as Entity);
  }

  return out;
}

/**
 * Deterministic fingerprint of the model geometry and view parameters that affect a section or
 * elevation projection. Used to detect when a live section/elevation needs refreshing.
 */
export function sectionProjectionSignature(model: ElementModel, view: View): string {
  const parts: string[] = [
    view.id,
    view.type,
    String(view.scale),
    view.detailLevel,
    view.elevationDirection ?? "",
    view.sectionCut
      ? [
          view.sectionCut.start.x,
          view.sectionCut.start.y,
          view.sectionCut.end.x,
          view.sectionCut.end.y,
          view.sectionCut.flip ? 1 : 0,
        ].join(",")
      : "",
  ];
  for (const lvl of model.levels()) {
    parts.push(`L:${lvl.id}:${lvl.name}:${lvl.elevation}`);
  }
  for (const el of model.elements()) {
    const loc = el.location
      ? el.location.kind === "line"
        ? `${el.location.start.x},${el.location.start.y}-${el.location.end.x},${el.location.end.y}`
        : el.location.kind === "boundary" || el.location.kind === "polyline"
          ? el.location.points.map((p) => `${p.x},${p.y}`).join(";")
          : `${el.location.center.x},${el.location.center.y}:${el.location.radius}`
      : "";
    parts.push(`E:${el.id}:${el.category}:${el.typeId}:${el.level}:${loc}`);
  }
  return parts.join("|");
}

/**
 * Re-project every section and elevation view in the model and return the projected entities plus
 * each view's signature so callers can cache or compare live freshness.
 */
export function refreshSectionAndElevationViews(
  model: ElementModel,
): { viewId: string; signature: string; entities: Entity[] }[] {
  const out: { viewId: string; signature: string; entities: Entity[] }[] = [];
  for (const view of model.views()) {
    if (view.type !== "section" && view.type !== "elevation") continue;
    out.push({
      viewId: view.id,
      signature: sectionProjectionSignature(model, view),
      entities: projectBimSectionOrElevation(model, view),
    });
  }
  return out;
}
