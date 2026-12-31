import { registry } from "./registryCore";
import type { CommandDef, CommandEffect } from "./types";

/**
 * Declared, fail-closed effect classification for every registered command
 * (`plan.md` Phase 7.3).
 *
 * Explicit override sets are checked before prefix defaults so security
 * boundaries and non-undoable side effects are never misclassified. Unknown
 * command IDs or namespaces fail closed to `"restricted"`.
 */
export const COMMAND_EFFECTS = [
  "read",
  "view",
  "drawing",
  "confirm",
  "restricted",
] as const satisfies readonly CommandEffect[];

/** Security/credential/bridge/session-boundary commands refused to AI proposals. */
export const RESTRICTED_COMMAND_IDS = new Set<string>([
  "settings.aikey",
  "settings.aiaccess",
  "settings.mcpbridge",
  "settings.plugins",
  "settings.assistant",
  "file.quit",
]);

/** Explicit read-only commands outside the `inquiry.` namespace. */
export const READ_COMMAND_IDS = new Set<string>([
  "graph.nodeList",
  "cam.profilecheck",
  "bim.clash",
  "bim.specAudit",
  "bim.takeoff",
  "file.identify",
  "file.copyPath",
  "version.list",
  "version.branches",
  "version.diff",
  "settings.history",
  "settings.copyhist",
  "help.about",
  "help.acknowledgements",
  "help.eula",
  "help.reference",
  "help.shortcuts",
  "help.updates",
  "draw3d.interfere",
  "draw3d.featuretree",
  "system.flexTest",
]);

/** Explicit view/selection/panel-only commands outside `panel.` and `view.`. */
export const VIEW_COMMAND_IDS = new Set<string>([
  "graph.nodeWindow",
  "layout.mspace",
  "layout.pspace",
  "layout.plotPreview",
  "modify.select",
  "modify.qselect",
  "modify.selectsimilar",
  "modify.filter",
  "modify.properties",
  "block.designcenter",
  "block.library",
  "cam.preview",
  "bim.view",
]);

/** Explicit undoable drawing-mutating commands in mixed namespaces. */
export const DRAWING_COMMAND_IDS = new Set<string>([
  "tools.sceneAudit",
  "view.ucs",
  "cam.nest2d",
  "cam.textoutline",
  "edit.cutclip",
  "edit.pasteclip",
  "edit.pasteblock",
  "settings.units",
  "settings.elev",
  "settings.limits",
  "file.audit",
  "file.dxfin",
  "file.svgin",
  "file.pdfimport",
  "file.stepin",
  "file.dwgin",
  "file.importInto",
  "layout.manage",
  "layout.mview",
  "layout.pagesetup",
  "layout.papersize",
  "layout.plotstyle",
  "layout.vpclip",
  "layout.vplayer",
  "layout.vplock",
  "layout.vpscale",
  "layout.vpview",
]);

/** Explicit confirm-required commands in otherwise read/drawing namespaces. */
export const CONFIRM_COMMAND_IDS = new Set<string>([
  "layout.plot",
  "layout.publish",
  "layout.publishRedline",
  "layout.sheetset",
  "bim.publish",
  "bim.ifcOut",
  "bim.dwgSheet",
  "bim.specOut",
  "bim.specPdf",
  "cam.profileout",
  "cam.profilesvg",
  "cam.gcodeout",
  "cam.pocketout",
  "cam.drillout",
  "block.wblock",
  "block.attext",
  "edit.copyclip",
  "edit.undo",
  "edit.redo",
  "help.docs",
  "help.feature",
  "help.github",
  "help.report",
  "help.support",
]);

/** All explicit ID overrides, exported for stale-ID test auditing. */
export const EFFECT_OVERRIDE_IDS: Readonly<Record<CommandEffect, ReadonlySet<string>>> = {
  restricted: RESTRICTED_COMMAND_IDS,
  read: READ_COMMAND_IDS,
  view: VIEW_COMMAND_IDS,
  drawing: DRAWING_COMMAND_IDS,
  confirm: CONFIRM_COMMAND_IDS,
};

const READ_PREFIXES = ["inquiry."] as const;
const VIEW_PREFIXES = ["panel.", "view."] as const;
const DRAWING_PREFIXES = [
  "draw.",
  "draw3d.",
  "modify.",
  "annotate.",
  "layer.",
  "style.",
  "group.",
  "material.",
  "underlay.",
  "xref.",
  "graph.",
  "block.",
  "system.",
  "bim.",
] as const;
const CONFIRM_PREFIXES = ["file.", "version.", "settings."] as const;

/**
 * Resolve the declared effect class of a registered command definition.
 * Defaults fail-closed to `"restricted"` when neither `def.effect`, an explicit
 * override set, nor a known namespace prefix matches.
 */
export function commandEffect(def: CommandDef): CommandEffect {
  if (def.effect) return def.effect;
  const id = def.id;
  if (RESTRICTED_COMMAND_IDS.has(id)) return "restricted";
  if (READ_COMMAND_IDS.has(id)) return "read";
  if (VIEW_COMMAND_IDS.has(id)) return "view";
  if (DRAWING_COMMAND_IDS.has(id)) return "drawing";
  if (CONFIRM_COMMAND_IDS.has(id)) return "confirm";
  if (READ_PREFIXES.some((p) => id.startsWith(p))) return "read";
  if (VIEW_PREFIXES.some((p) => id.startsWith(p))) return "view";
  if (DRAWING_PREFIXES.some((p) => id.startsWith(p))) return "drawing";
  if (CONFIRM_PREFIXES.some((p) => id.startsWith(p))) return "confirm";
  return "restricted";
}

/** Resolve the effect class by command id; unknown ids fail closed to `"restricted"`. */
export function commandEffectOf(id: string): CommandEffect {
  const def = registry.get(id);
  return def ? commandEffect(def) : "restricted";
}

/** Whether a command with this effect class may be included in an AI proposal. */
export function isAiProposableEffect(effect: CommandEffect): boolean {
  return effect !== "restricted";
}

/** Whether `id` is matched by an explicit override or known namespace table. */
export function isCommandEffectClassified(def: CommandDef): boolean {
  if (def.effect) return true;
  const id = def.id;
  if (
    RESTRICTED_COMMAND_IDS.has(id) ||
    READ_COMMAND_IDS.has(id) ||
    VIEW_COMMAND_IDS.has(id) ||
    DRAWING_COMMAND_IDS.has(id) ||
    CONFIRM_COMMAND_IDS.has(id)
  ) {
    return true;
  }
  return (
    READ_PREFIXES.some((p) => id.startsWith(p)) ||
    VIEW_PREFIXES.some((p) => id.startsWith(p)) ||
    DRAWING_PREFIXES.some((p) => id.startsWith(p)) ||
    CONFIRM_PREFIXES.some((p) => id.startsWith(p))
  );
}
