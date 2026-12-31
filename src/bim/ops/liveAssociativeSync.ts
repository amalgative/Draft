import type { Drawing } from "../../engine/scene/drawing";
import type { ElementModel } from "../element/model";
import { AUTO_SECTION_TAG, generateAssociativeSection } from "./associativeSection";
import { TOPO_GENERATED_BY, generateBimTopoSite, type TopoProfile } from "./topoSite";

/**
 * Live associative regeneration registry for BIM dependents (`AUTOSECTION` and
 * `TOPOSITE`). Whenever `finishBimSync` completes on a drawing that already
 * carries an active associative section or topography surface, those views
 * regenerate automatically in place.
 */

interface AssociativePrefs {
  sectionAxis: "X" | "Y";
  topoProfile: TopoProfile;
  topoRiseMm?: number;
}

const prefsByDrawing = new WeakMap<Drawing, AssociativePrefs>();

function getPrefs(drawing: Drawing): AssociativePrefs {
  let p = prefsByDrawing.get(drawing);
  if (!p) {
    p = { sectionAxis: "X", topoProfile: "hillside" };
    prefsByDrawing.set(drawing, p);
  }
  return p;
}

export function rememberAssociativeSection(drawing: Drawing, axis: "X" | "Y"): void {
  getPrefs(drawing).sectionAxis = axis;
}

export function rememberAssociativeTopo(
  drawing: Drawing,
  profile: TopoProfile,
  maxRiseMm?: number,
): void {
  const p = getPrefs(drawing);
  p.topoProfile = profile;
  if (maxRiseMm !== undefined) p.topoRiseMm = maxRiseMm;
}

export function refreshAssociativeBimDependents(
  model: ElementModel,
  drawing: Drawing,
): { readonly sectionUpdated: boolean; readonly topoUpdated: boolean } {
  let hasSection = false;
  let hasTopo = false;
  for (const e of drawing.modelSpace().all()) {
    if (e.generatedBy === AUTO_SECTION_TAG) hasSection = true;
    else if (e.generatedBy === TOPO_GENERATED_BY) hasTopo = true;
    if (hasSection && hasTopo) break;
  }

  const prefs = getPrefs(drawing);
  let sectionUpdated = false;
  let topoUpdated = false;

  if (hasSection) {
    generateAssociativeSection(model, drawing, { axis: prefs.sectionAxis });
    sectionUpdated = true;
  }
  if (hasTopo) {
    generateBimTopoSite(model, drawing, {
      profile: prefs.topoProfile,
      maxRiseMm: prefs.topoRiseMm,
    });
    topoUpdated = true;
  }

  return { sectionUpdated, topoUpdated };
}
