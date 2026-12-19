import { t, tPlural } from "../i18n/t";
import {
  bimClashCommand,
  bimDwgSheetCommand,
  bimElevationCommand,
  bimSectionCommand,
  ifcInCommand,
  ifcOutCommand,
} from "./commands/interopCommands";
import {
  bimKeynoteCommand,
  bimSpecAssignCommand,
  bimSpecAuditCommand,
  bimSpecInCommand,
  bimSpecInitCommand,
  bimSpecOutCommand,
  bimSpecPdfCommand,
} from "./commands/specCommands";
import { historyFor } from "../engine/commands/historyFor";
import type { Drawing } from "../engine/scene/drawing";
import type { Entity } from "../engine/scene/entity";
import { registry } from "../commands/registryCore";
import { registerGeneratedEraseHook } from "../commands/modify/erase";
import { registerExtraBindings } from "../commands/settings/keybindCommand";
import { registerDocumentKindDetector } from "../state/documents";
import { registerBimCanvasHooks, type BimCanvasHooks, type BimGestureHandle } from "../state/bimCanvasHooks";
import type { CommandContext, CommandDef } from "../commands/types";
import { dropReport, fromDocument, toDocument, type ModelDocumentDto } from "./io/ambd";
import { GRAPH_NS } from "./element/ids";
import { hostedOpenings } from "./element/opening";
import { hostDeletionReport } from "./element/element";
import { elementOfEmitted } from "./element/solve";
import { syncEmitted } from "./element/sync";
import { makeView } from "./views/view";
import {
  ensureBimState,
  getBimState,
  hasBimState,
  newBimModel,
  setBimState,
} from "./state/bimDocumentStore";
import { bimGridCommand, levelCommand } from "./commands/datumCommands";
import {
  doorCommand,
  flipCommand,
  joinCommand,
  openingCommand,
  wallCommand,
  wallTypeCommand,
  windowCommand,
} from "./commands/wallCommands";
import {
  attachRoofCommand,
  ceilingCommand,
  componentCommand,
  curtainWallCommand,
  detachRoofCommand,
  floorCommand,
  massCommand,
  railingCommand,
  rampCommand,
  roofCommand,
  roofTrimCommand,
  roomCommand,
  stairCommand,
} from "./commands/archCommands";
import {
  beamCommand,
  beamSystemCommand,
  braceCommand,
  columnCommand,
  foundationCommand,
  structuralFlagCommand,
} from "./commands/structCommands";
import { applyLock, inferAt, type Inference } from "./element/inference";
import {
  bimGripsForSelection,
  dragArcWallEnd,
  dragArcWallRadius,
  dragLinearEnd,
  dragRoomTag,
  dragWallEnd,
  grabAt,
  movePointElement,
  pushMassFace,
  pushWallFace,
  slideOpening,
  type WallGrab,
} from "./element/gesture";
import { applyListeningDim, computeListeningDims } from "./element/listeningDims";
import {
  bimCalloutCommand,
  bimDemolishCommand,
  bimDesignOptionCommand,
  bimDimCommand,
  bimLegendCommand,
  bimPhaseCommand,
  bimPlaceViewCommand,
  bimPublishCommand,
  bimSheetCommand,
  bimTagAllCommand,
  bimTakeoffCommand,
  bimViewCommand,
} from "./commands/docCommands";

const BIM_COMMANDS = [
  levelCommand,
  bimGridCommand,
  wallCommand,
  wallTypeCommand,
  doorCommand,
  windowCommand,
  openingCommand,
  flipCommand,
  joinCommand,
  floorCommand,
  roofCommand,
  attachRoofCommand,
  detachRoofCommand,
  roofTrimCommand,
  ceilingCommand,
  roomCommand,
  stairCommand,
  rampCommand,
  railingCommand,
  curtainWallCommand,
  massCommand,
  componentCommand,
  columnCommand,
  beamCommand,
  braceCommand,
  foundationCommand,
  beamSystemCommand,
  structuralFlagCommand,
  bimViewCommand,
  bimSheetCommand,
  bimPlaceViewCommand,
  bimPublishCommand,
  bimPhaseCommand,
  bimDemolishCommand,
  bimTakeoffCommand,
  bimDimCommand,
  bimTagAllCommand,
  bimSectionCommand,
  bimElevationCommand,
  bimCalloutCommand,
  bimLegendCommand,
  bimDesignOptionCommand,
  bimClashCommand,
  ifcOutCommand,
  ifcInCommand,
  bimDwgSheetCommand,
  bimSpecInitCommand,
  bimSpecAssignCommand,
  bimKeynoteCommand,
  bimSpecAuditCommand,
  bimSpecOutCommand,
  bimSpecInCommand,
  bimSpecPdfCommand,
] as const;

let loaded = false;

function isBimGeneratedEntity(e: Entity): boolean {
  if (!e.generatedBy) return false;
  return Object.values(GRAPH_NS).some((ns) => e.generatedBy!.startsWith(`${ns}:`));
}

/**
 * Element-aware ERASE on `.ambd` models: erasing generated entities deletes the parent BIM
 * elements (and hosted openings) in a single `historyFor(drawing)` undo step alongside any
 * selected plain entities.
 */
function bimEraseHook(
  ctx: Parameters<typeof registerGeneratedEraseHook>[0] extends (
    a: infer A,
    b: readonly string[],
  ) => boolean
    ? A
    : never,
  erasableIds: readonly string[],
): boolean {
  const state = getBimState(ctx.drawing);
  if (!state) return false;

  const elementIds = new Set<string>();
  const plain: string[] = [];
  for (const id of erasableIds) {
    const entity = ctx.drawing.get(id);
    if (!entity) continue;
    const owner = elementOfEmitted(entity);
    if (owner && state.model.element(owner)) elementIds.add(owner);
    else plain.push(id);
  }
  if (!elementIds.size) return false;

  const reports: string[] = [];
  for (const id of elementIds) {
    const report = hostDeletionReport(hostedOpenings(state.model, id));
    if (report) reports.push(`${id}: ${report}`);
  }

  let elementsErased = 0;
  for (const id of elementIds) {
    elementsErased += state.model.deleteElement(id).deleted.length;
  }

  const plainEntities = plain
    .map((id) => ctx.drawing.get(id))
    .filter((e): e is Entity => e !== undefined);
  syncEmitted(ctx.drawing, state.model, "Erase", plainEntities);
  ctx.drawing.clearSelection();

  ctx.echo(tPlural("bim.echo.elementsErased", elementsErased));
  if (plain.length > 0) ctx.echo(tPlural("erase.echo.erased", plain.length));
  for (const r of reports) ctx.echo(r);
  return true;
}

const BIM_COMMAND_MAP = new Map<string, CommandDef>(BIM_COMMANDS.map((c) => [c.id, c]));
const lockedInferences = new WeakMap<Drawing, Inference | null>();

const bimCanvasHooks: BimCanvasHooks = {
  infer(drawing, raw, tolerance, base, shiftHeld) {
    const state = getBimState(drawing);
    if (!state) return null;
    if (shiftHeld) {
      const held = lockedInferences.get(drawing);
      if (held) {
        return {
          point: applyLock(held, raw),
          label: held.label,
          guide: held.guide,
          locked: true,
        };
      }
    } else {
      lockedInferences.set(drawing, null);
    }

    const candidates = inferAt(state.model, raw, tolerance, base);
    const best = candidates[0];
    if (!best) return null;
    if (shiftHeld) lockedInferences.set(drawing, best);
    return {
      point: shiftHeld ? applyLock(best, raw) : best.point,
      label: best.label,
      guide: best.guide,
      locked: shiftHeld,
    };
  },
  clearInference(drawing) {
    lockedInferences.delete(drawing);
  },
  beginGesture(drawing, world, tolerance) {
    const state = getBimState(drawing);
    if (!state) return null;
    const grab = grabAt(state.model, world, tolerance);
    if (!grab) return null;
    return { kind: grab.kind, elementId: grab.elementId, meta: grab };
  },
  previewGesture(drawing, handle: BimGestureHandle, world) {
    const state = getBimState(drawing);
    if (!state) return null;
    const grab = handle.meta as WallGrab;
    if (grab.kind === "end") {
      const el = state.model.element(grab.elementId);
      const loc = el?.location;
      if (!el || loc?.kind !== "line") return null;
      const other = grab.at === "start" ? loc.end : loc.start;
      const before = Math.hypot(loc.end.x - loc.start.x, loc.end.y - loc.start.y);
      const after = Math.hypot(world.x - other.x, world.y - other.y);
      return { label: `wall length ${Math.round(before)} -> ${Math.round(after)}`, typeWarning: null };
    }
    if (grab.kind === "face") {
      const res = pushWallFace(state.model, grab, world, { preview: true });
      if ("refused" in res) return { label: "", typeWarning: null, refused: res.refused };
      return res.feedback;
    }
    if (grab.kind === "openingSlide") {
      const res = slideOpening(state.model, grab, world, { preview: true });
      if ("refused" in res) return { label: "", typeWarning: null, refused: res.refused };
      return res.feedback;
    }
    if (grab.kind === "pointMove") {
      const res = movePointElement(state.model, grab, world, { preview: true });
      if ("refused" in res) return { label: "", typeWarning: null, refused: res.refused };
      return res.feedback;
    }
    if (grab.kind === "linearEnd") {
      const res = dragLinearEnd(state.model, grab, world, { preview: true });
      if ("refused" in res) return { label: "", typeWarning: null, refused: res.refused };
      return res.feedback;
    }
    if (grab.kind === "arcEnd") {
      const res = dragArcWallEnd(state.model, grab, world, { preview: true });
      if ("refused" in res) return { label: "", typeWarning: null, refused: res.refused };
      return res.feedback;
    }
    if (grab.kind === "arcRadius") {
      const res = dragArcWallRadius(state.model, grab, world, { preview: true });
      if ("refused" in res) return { label: "", typeWarning: null, refused: res.refused };
      return res.feedback;
    }
    if (grab.kind === "roomTag") {
      const res = dragRoomTag(state.model, grab, world, { preview: true });
      if ("refused" in res) return { label: "", typeWarning: null, refused: res.refused };
      return res.feedback;
    }
    const res = pushMassFace(state.model, grab, world, { preview: true });
    if ("refused" in res) return { label: "", typeWarning: null, refused: res.refused };
    return res.feedback;
  },
  commitGesture(drawing, handle: BimGestureHandle, world, echo) {
    const state = getBimState(drawing);
    if (!state) return false;
    const grab = handle.meta as WallGrab;
    if (grab.kind === "end") {
      const res = dragWallEnd(state.model, grab, world);
      if ("refused" in res) {
        echo(res.refused, "error");
        return false;
      }
      syncEmitted(drawing, state.model, "Drag Wall");
      return true;
    }
    if (grab.kind === "face") {
      const res = pushWallFace(state.model, grab, world);
      if ("refused" in res) {
        echo(res.refused, "error");
        return false;
      }
      if (res.feedback.typeWarning) echo(res.feedback.typeWarning);
      syncEmitted(drawing, state.model, "Push Wall");
      return true;
    }
    if (grab.kind === "openingSlide") {
      const res = slideOpening(state.model, grab, world);
      if ("refused" in res) {
        echo(res.refused, "error");
        return false;
      }
      syncEmitted(drawing, state.model, "Slide Opening");
      return true;
    }
    if (grab.kind === "pointMove") {
      const res = movePointElement(state.model, grab, world);
      if ("refused" in res) {
        echo(res.refused, "error");
        return false;
      }
      syncEmitted(drawing, state.model, "Move Element");
      return true;
    }
    if (grab.kind === "linearEnd") {
      const res = dragLinearEnd(state.model, grab, world);
      if ("refused" in res) {
        echo(res.refused, "error");
        return false;
      }
      syncEmitted(drawing, state.model, "Drag Member");
      return true;
    }
    if (grab.kind === "arcEnd") {
      const res = dragArcWallEnd(state.model, grab, world);
      if ("refused" in res) {
        echo(res.refused, "error");
        return false;
      }
      syncEmitted(drawing, state.model, t("bim.gesture.label.arcLength", { from: 0, to: 0 }));
      return true;
    }
    if (grab.kind === "arcRadius") {
      const res = dragArcWallRadius(state.model, grab, world);
      if ("refused" in res) {
        echo(res.refused, "error");
        return false;
      }
      syncEmitted(drawing, state.model, t("bim.gesture.label.arcRadius", { from: 0, to: 0 }));
      return true;
    }
    if (grab.kind === "roomTag") {
      const res = dragRoomTag(state.model, grab, world);
      if ("refused" in res) {
        echo(res.refused, "error");
        return false;
      }
      syncEmitted(drawing, state.model, t("bim.inspector.resetRoomTag"));
      return true;
    }
    const res = pushMassFace(state.model, grab, world);
    if ("refused" in res) {
      echo(res.refused, "error");
      return false;
    }
    syncEmitted(drawing, state.model, "Push Mass");
    return true;
  },
  getSelectedGrips(drawing, selectedEntityIds) {
    const state = getBimState(drawing);
    if (!state || selectedEntityIds.size === 0) return [];
    const elementIds = new Set<string>();
    const space = drawing.modelSpace();
    for (const entId of selectedEntityIds) {
      const ent = space.get(entId);
      if (ent?.generatedBy?.startsWith("element:")) {
        elementIds.add(ent.generatedBy.slice("element:".length));
      }
    }
    return elementIds.size > 0 ? bimGripsForSelection(state.model, elementIds) : [];
  },
  getListeningDims(drawing, selectedEntityIds) {
    const state = getBimState(drawing);
    if (!state || selectedEntityIds.size === 0) return [];
    const elementIds = new Set<string>();
    const space = drawing.modelSpace();
    for (const entId of selectedEntityIds) {
      const ent = space.get(entId);
      if (ent?.generatedBy?.startsWith("element:")) {
        elementIds.add(ent.generatedBy.slice("element:".length));
      }
    }
    return computeListeningDims(state.model, elementIds).map((ld) => ({
      id: ld.id,
      from: ld.from,
      to: ld.to,
      label: `${Math.round(ld.valueMm)}`,
    }));
  },
  commitListeningDim(drawing, dimId, nextMm) {
    const state = getBimState(drawing);
    if (!state) return false;
    const elementIds = new Set<string>();
    const space = drawing.modelSpace();
    for (const entId of drawing.selected) {
      const ent = space.get(entId);
      if (ent?.generatedBy?.startsWith("element:")) {
        elementIds.add(ent.generatedBy.slice("element:".length));
      }
    }
    const target = computeListeningDims(state.model, elementIds).find((d) => d.id === dimId);
    if (!target) return false;
    const res = applyListeningDim(state.model, target, nextMm);
    if (!res.ok) return false;
    syncEmitted(drawing, state.model, "Listening Dim");
    return true;
  },
};

/**
 * Idempotent lazy entry point for the BIM workspace. Called on `.ambd` open, `NEWBIM`,
 * or switching to BIM mode; never eagerly loaded by 2D CAD startup.
 */
export async function loadBimWorkspace(): Promise<void> {
  if (loaded) return;
  loaded = true;

  registerDocumentKindDetector((d) => (hasBimState(d) ? "ambd" : null));
  registerGeneratedEraseHook(bimEraseHook);
  registerBimCanvasHooks(bimCanvasHooks);

  for (const def of BIM_COMMANDS) {
    if (!registry.get(def.id)) registry.register(def);
  }

  registerExtraBindings([
    { key: "mod+shift+w", command: "bim.wall", when: "bimDoc" },
    { key: "mod+shift+d", command: "bim.door", when: "bimDoc" },
    { key: "mod+shift+l", command: "bim.level", when: "bimDoc" },
    { key: "mod+shift+g", command: "bim.grid", when: "bimDoc" },
  ]);
}

/** Run a lazy-loaded BIM command from its startup registry stub. */
export async function runBimCommand(id: string, ctx: CommandContext): Promise<void> {
  await loadBimWorkspace();
  const def = BIM_COMMAND_MAP.get(id);
  if (def) await def.run(ctx);
}

/** Initialize a brand-new `.ambd` BIM document onto an empty Draft `Drawing`. */
export async function initNewBimDocument(drawing: Drawing): Promise<void> {
  await loadBimWorkspace();
  const model = newBimModel();
  const ground = model.levels()[0];
  if (ground) {
    const view = makeView(model.mint(), `${ground.name} Plan`, "plan", ground.id);
    model.addView(view);
    model.setActiveView(view.id);
  }
  setBimState(drawing, model);
  syncEmitted(drawing, model, "New BIM Model");
  historyFor(drawing).clear();
  drawing.markSaved();
}

export async function initSampleBimDocument(drawing: Drawing): Promise<void> {
  await loadBimWorkspace();
  const [{ populateSampleBimModel }, { emitKeynoteLegendEntities }] = await Promise.all([
    import("./io/sampleBim"),
    import("./element/specLink"),
  ]);
  const model = newBimModel();
  populateSampleBimModel(model);
  setBimState(drawing, model);
  syncEmitted(drawing, model, "Sample BIM");
  const { entities } = emitKeynoteLegendEntities(model, { x: 68500, y: 44000 }, 100);
  for (const ent of entities) drawing.add(ent);
  historyFor(drawing).clear();
  drawing.markSaved();
}

export interface SerializedBimPayload extends ModelDocumentDto {
  authoredEntities?: Entity[];
}

/** Deserialize `.ambd` JSON (from SQLite or browser store) into `drawing`. */
export async function openBimDocumentInto(
  drawing: Drawing,
  docJson: string,
): Promise<{ dropReport: string | null }> {
  await loadBimWorkspace();
  const dto = JSON.parse(docJson) as SerializedBimPayload;
  const { model, drops } = fromDocument(dto);

  if (Array.isArray(dto.authoredEntities)) {
    for (const ent of dto.authoredEntities) {
      if (ent && ent.id && !drawing.get(ent.id)) {
        drawing.modelSpace().put(ent);
      }
    }
  }

  setBimState(drawing, model);
  syncEmitted(drawing, model, "Open");
  historyFor(drawing).clear();
  return { dropReport: dropReport(drops) };
}

/** Serialize a `.ambd` drawing's BIM model + any authored/detached entities. */
export function serializeBimDocument(drawing: Drawing, name: string): string {
  const state = ensureBimState(drawing);
  const dto: SerializedBimPayload = { ...toDocument(state.model, name) };
  const authored = [...drawing.modelSpace().all()].filter((e) => !isBimGeneratedEntity(e));
  if (authored.length > 0) dto.authoredEntities = authored;
  return JSON.stringify(dto);
}
