/**
 * Firestop Penetration Auditor & Schedule Generator (`PENETRATIONS` / `bim.penetrationAudit`).
 *
 * Automatically detects MEP-wall crossings, creates sleeved wall openings when missing,
 * reads host wall/slab fire-resistance ratings, tags every wall/floor/shaft penetration
 * with UL firestop collar / fire-damper specifications & annular clearances, and ensures
 * a native `Penetration & Firestop Schedule` BIM view exists.
 */

import {
  createWallPenetrationSleeves,
  detectMepWallPenetrations,
  MEP_SLEEVE_SOURCE_PARAMETER,
  MEP_SYSTEM_PARAMETER,
} from "../element/mepBim";
import type { ElementModel } from "../element/model";
import { SHAFT_PARAMETER } from "../element/opening";
import { makeSchedule } from "../views/schedule";
import { makeView } from "../views/view";

export const FIRESTOP_SYSTEM_PARAMETER = "firestopSystem";
export const ANNULAR_GAP_PARAMETER = "annularGapMm";
export const FIRE_DAMPER_PARAMETER = "fireDamper";

export interface PenetrationAuditResult {
  readonly sleevesCreated: number;
  readonly penetrationsTagged: number;
  readonly fireRatedCount: number;
  readonly damperRequiredCount: number;
  readonly scheduleViewId: string;
}

export function auditAndTagPenetrations(
  model: ElementModel,
  opts?: { readonly autoCreateSleeves?: boolean },
): PenetrationAuditResult {
  let sleevesCreated = 0;
  if (opts?.autoCreateSleeves !== false) {
    const detected = detectMepWallPenetrations(model);
    if (detected.length > 0) {
      const res = createWallPenetrationSleeves(model);
      sleevesCreated = res.created;
    }
  }

  const openings = model.elementsOfCategory("opening");
  let penetrationsTagged = 0;
  let fireRatedCount = 0;
  let damperRequiredCount = 0;

  openings.forEach((op, idx) => {
    const isShaft = op.parameters[SHAFT_PARAMETER] === true;
    const hostEl = op.host.kind === "element" ? model.element(op.host.id) : undefined;
    const hostType = hostEl ? model.type(hostEl.typeId) : undefined;
    const rawRating =
      hostEl?.parameters.fireRatingHours ??
      hostType?.values.fireRatingHours ??
      (isShaft ? 2 : 0);
    const fireRating = typeof rawRating === "number" && Number.isFinite(rawRating) ? rawRating : 0;

    // Resolve originating MEP system if this sleeve came from a BIM MEP run
    let mepSystem = "";
    const sleeveSrc = op.parameters[MEP_SLEEVE_SOURCE_PARAMETER];
    if (typeof sleeveSrc === "string" && sleeveSrc.includes(":")) {
      const mepId = sleeveSrc.split(":")[0]!;
      const mepEl = model.element(mepId);
      if (mepEl && typeof mepEl.parameters[MEP_SYSTEM_PARAMETER] === "string") {
        mepSystem = String(mepEl.parameters[MEP_SYSTEM_PARAMETER]);
      }
    }

    const isDuct = mepSystem === "supply_air" || mepSystem === "return_air";
    const needsDamper = isDuct && fireRating >= 1;
    const annularGapMm = isDuct ? 38 : 25;

    let firestopSystem = "Non-Rated Acoustic Seal";
    if (fireRating >= 2) {
      firestopSystem = needsDamper
        ? "UL 2-Hr Fire/Smoke Damper"
        : "UL 2-Hr Intumescent Collar";
    } else if (fireRating >= 1) {
      firestopSystem = needsDamper
        ? "UL 1-Hr Fire Damper"
        : "UL 1-Hr Firestop Sealant";
    }

    op.parameters.mark = `PEN-${String(idx + 1).padStart(2, "0")}`;
    op.parameters[FIRESTOP_SYSTEM_PARAMETER] = firestopSystem;
    op.parameters[ANNULAR_GAP_PARAMETER] = annularGapMm;
    op.parameters[FIRE_DAMPER_PARAMETER] = needsDamper ? "Yes" : "No";

    penetrationsTagged += 1;
    if (fireRating >= 1) fireRatedCount += 1;
    if (needsDamper) damperRequiredCount += 1;
  });

  // Ensure native BIM Penetration & Firestop Schedule view
  let schedView = model
    .views()
    .find((v) => v.type === "schedule" && v.name === "Penetration & Firestop Schedule");
  if (!schedView) {
    schedView = makeView(model.mint(), "Penetration & Firestop Schedule", "schedule");
    schedView.schedule = makeSchedule("opening", [
      "mark",
      "level",
      "width",
      "height",
      FIRESTOP_SYSTEM_PARAMETER,
      ANNULAR_GAP_PARAMETER,
      FIRE_DAMPER_PARAMETER,
    ]);
    model.addView(schedView);
  }

  return {
    sleevesCreated,
    penetrationsTagged,
    fireRatedCount,
    damperRequiredCount,
    scheduleViewId: schedView.id,
  };
}
