import type { CommandCategory } from "../commands/categories";
import type { KeyContextName } from "../commands/keybindings";

/**
 * Document container kinds supported across Amalgative Draft workspaces.
 *
 * Keeping each kind distinct lets a user open a 2D/3D drawing (`.amdr`),
 * parametric system (`.amsys`), or future BIM building model (`.ambd`) side
 * by side in tabs while keeping storage formats cleanly separated.
 */
export const DOCUMENT_KINDS = ["amdr", "amsys", "ambd"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** Built-in Blender-style workflow mode identifiers. */
export const WORKSPACE_MODE_IDS = [
  "drafting",
  "modeling3d",
  "bim",
  "cam",
  "sheets",
  "render",
  "coordination",
  "millwork",
  "site",
  "mep",
  "specs",
] as const;
export type WorkspaceModeId = (typeof WORKSPACE_MODE_IDS)[number] | (string & {});

/** Definition of a workflow mode / workspace profile. */
export interface WorkspaceModeDef {
  readonly id: WorkspaceModeId;
  readonly labelKey: string;
  readonly shortLabelKey: string;
  readonly descriptionKey: string;
  readonly defaultDocKind: DocumentKind;
  readonly compatibleDocKinds: readonly DocumentKind[];
  readonly ribbonTabs: readonly CommandCategory[];
  readonly defaultRibbonTab: CommandCategory;
  readonly defaultPanels: readonly string[];
  readonly keyContext: KeyContextName;
  readonly aliasPriority: "cad" | "bim";
  readonly available: boolean;
  readonly loader?: () => Promise<void>;
}

/**
 * Built-in workflow modes. Future modes (Coordination, Millwork, Site/Civil,
 * Systems/MEP) register through `registerWorkspaceMode` without modifying core.
 */
export const BUILTIN_WORKSPACE_MODES: readonly WorkspaceModeDef[] = [
  {
    id: "drafting",
    labelKey: "workspace.mode.drafting",
    shortLabelKey: "workspace.mode.drafting.short",
    descriptionKey: "workspace.mode.drafting.desc",
    defaultDocKind: "amdr",
    compatibleDocKinds: ["amdr", "amsys"],
    ribbonTabs: ["Draw", "Modify", "Annotate", "Structure", "Output"],
    defaultRibbonTab: "Draw",
    defaultPanels: ["layers", "properties"],
    keyContext: "modeDrafting",
    aliasPriority: "cad",
    available: true,
  },
  {
    id: "modeling3d",
    labelKey: "workspace.mode.modeling3d",
    shortLabelKey: "workspace.mode.modeling3d.short",
    descriptionKey: "workspace.mode.modeling3d.desc",
    defaultDocKind: "amdr",
    compatibleDocKinds: ["amdr", "amsys"],
    ribbonTabs: ["Draw", "Modify", "Model", "Surfaces", "Parametric", "Visualize"],
    defaultRibbonTab: "Model",
    defaultPanels: ["properties", "materials", "parameters", "views"],
    keyContext: "mode3d",
    aliasPriority: "cad",
    available: true,
  },
  {
    id: "bim",
    labelKey: "workspace.mode.bim",
    shortLabelKey: "workspace.mode.bim.short",
    descriptionKey: "workspace.mode.bim.desc",
    defaultDocKind: "ambd",
    compatibleDocKinds: ["ambd"],
    ribbonTabs: ["BIM", "Draw", "Modify", "Annotate", "Output"],
    defaultRibbonTab: "BIM",
    defaultPanels: ["bim", "properties"],
    keyContext: "modeBim",
    aliasPriority: "bim",
    available: true,
  },
  {
    id: "cam",
    labelKey: "workspace.mode.cam",
    shortLabelKey: "workspace.mode.cam.short",
    descriptionKey: "workspace.mode.cam.desc",
    defaultDocKind: "amdr",
    compatibleDocKinds: ["amdr"],
    ribbonTabs: ["Draw", "Modify", "CAM", "Output"],
    defaultRibbonTab: "CAM",
    defaultPanels: ["cam", "properties", "layers"],
    keyContext: "modeCam",
    aliasPriority: "cad",
    available: true,
  },
  {
    id: "sheets",
    labelKey: "workspace.mode.sheets",
    shortLabelKey: "workspace.mode.sheets.short",
    descriptionKey: "workspace.mode.sheets.desc",
    defaultDocKind: "amdr",
    compatibleDocKinds: ["amdr", "ambd"],
    ribbonTabs: ["Annotate", "Output", "Structure"],
    defaultRibbonTab: "Output",
    defaultPanels: ["sheet", "views", "properties"],
    keyContext: "modeSheets",
    aliasPriority: "cad",
    available: true,
  },
  {
    id: "render",
    labelKey: "workspace.mode.render",
    shortLabelKey: "workspace.mode.render.short",
    descriptionKey: "workspace.mode.render.desc",
    defaultDocKind: "amdr",
    compatibleDocKinds: ["amdr", "ambd"],
    ribbonTabs: ["Visualize", "Model", "Surfaces"],
    defaultRibbonTab: "Visualize",
    defaultPanels: ["render", "materials", "views"],
    keyContext: "modeRender",
    aliasPriority: "cad",
    available: true,
  },
  {
    id: "coordination",
    labelKey: "workspace.mode.coordination",
    shortLabelKey: "workspace.mode.coordination.short",
    descriptionKey: "workspace.mode.coordination.desc",
    defaultDocKind: "amdr",
    compatibleDocKinds: ["amdr", "ambd"],
    ribbonTabs: ["BIM", "Model", "Structure", "Output"],
    defaultRibbonTab: "BIM",
    defaultPanels: ["coordination", "properties"],
    keyContext: "modeCoordination",
    aliasPriority: "cad",
    available: true,
  },
  {
    id: "millwork",
    labelKey: "workspace.mode.millwork",
    shortLabelKey: "workspace.mode.millwork.short",
    descriptionKey: "workspace.mode.millwork.desc",
    defaultDocKind: "amdr",
    compatibleDocKinds: ["amdr", "ambd"],
    ribbonTabs: ["Draw", "Modify", "CAM", "Output"],
    defaultRibbonTab: "CAM",
    defaultPanels: ["millwork", "properties"],
    keyContext: "modeMillwork",
    aliasPriority: "cad",
    available: true,
  },
  {
    id: "site",
    labelKey: "workspace.mode.site",
    shortLabelKey: "workspace.mode.site.short",
    descriptionKey: "workspace.mode.site.desc",
    defaultDocKind: "amdr",
    compatibleDocKinds: ["amdr", "ambd"],
    ribbonTabs: ["Draw", "Modify", "Surfaces", "BIM"],
    defaultRibbonTab: "Surfaces",
    defaultPanels: ["site", "properties"],
    keyContext: "modeSite",
    aliasPriority: "cad",
    available: true,
  },
  {
    id: "mep",
    labelKey: "workspace.mode.mep",
    shortLabelKey: "workspace.mode.mep.short",
    descriptionKey: "workspace.mode.mep.desc",
    defaultDocKind: "amdr",
    compatibleDocKinds: ["amdr", "ambd"],
    ribbonTabs: ["BIM", "Draw", "Model", "Output"],
    defaultRibbonTab: "BIM",
    defaultPanels: ["mep", "properties"],
    keyContext: "modeMep",
    aliasPriority: "cad",
    available: true,
  },
  {
    id: "specs",
    labelKey: "workspace.mode.specs",
    shortLabelKey: "workspace.mode.specs.short",
    descriptionKey: "workspace.mode.specs.desc",
    defaultDocKind: "amdr",
    compatibleDocKinds: ["amdr", "ambd"],
    ribbonTabs: ["Annotate", "BIM", "Output"],
    defaultRibbonTab: "Annotate",
    defaultPanels: ["specs", "properties"],
    keyContext: "modeSpecs",
    aliasPriority: "cad",
    available: true,
  },
];

const extraModes = new Map<string, WorkspaceModeDef>();

/** All registered workflow modes, built-in first followed by extensions. */
export function workspaceModes(): readonly WorkspaceModeDef[] {
  return [...BUILTIN_WORKSPACE_MODES, ...extraModes.values()];
}

/** Workflow modes that are currently enabled/available to enter. */
export function availableWorkspaceModes(): readonly WorkspaceModeDef[] {
  return workspaceModes().filter((m) => m.available);
}

/** Look up a workflow mode by id, falling back to `"drafting"` when unknown. */
export function workspaceMode(id: WorkspaceModeId | string | null | undefined): WorkspaceModeDef {
  if (id) {
    const found =
      BUILTIN_WORKSPACE_MODES.find((m) => m.id === id) ?? extraModes.get(id);
    if (found) return found;
  }
  return BUILTIN_WORKSPACE_MODES[0]!;
}

/** Exact lookup by id without falling back. */
export function findWorkspaceMode(id: string): WorkspaceModeDef | undefined {
  return BUILTIN_WORKSPACE_MODES.find((m) => m.id === id) ?? extraModes.get(id);
}

/** Register an extension workflow mode (throws on built-in collision or duplicate id). */
export function registerWorkspaceMode(def: WorkspaceModeDef): void {
  if (BUILTIN_WORKSPACE_MODES.some((m) => m.id === def.id) || extraModes.has(def.id)) {
    throw new Error(`Duplicate workspace mode id: ${def.id}`);
  }
  extraModes.set(def.id, def);
}

export function registerWorkspaceLoader(id: WorkspaceModeId, loader: () => Promise<void>): void {
  const mode = BUILTIN_WORKSPACE_MODES.find((m) => m.id === id) ?? extraModes.get(id);
  if (mode) (mode as { loader?: () => Promise<void> }).loader = loader;
}

/** Remove a dynamically registered workflow mode. */
export function unregisterWorkspaceMode(id: string): boolean {
  return extraModes.delete(id);
}

/** Whether `modeId` can operate on a document of `docKind`. */
export function isModeCompatible(modeId: WorkspaceModeId, docKind: DocumentKind): boolean {
  return workspaceMode(modeId).compatibleDocKinds.includes(docKind);
}

/** Default workflow mode when opening or creating a document of `docKind`. */
export function defaultModeForDocKind(docKind: DocumentKind): WorkspaceModeId {
  if (docKind === "ambd") {
    const bim = findWorkspaceMode("bim");
    return bim && bim.available ? "bim" : "drafting";
  }
  return "drafting";
}

/**
 * Whether the Current bar (`PropertiesBar`) shows by default in `modeId` when
 * nothing is selected. Modes focused on rendering, toolpaths, coordination, or
 * site review hide the drafting bar until an object is selected.
 */
export function showCurrentBarForMode(modeId: WorkspaceModeId): boolean {
  return (
    modeId !== "render" &&
    modeId !== "cam" &&
    modeId !== "coordination" &&
    modeId !== "site" &&
    modeId !== "specs"
  );
}

/**
 * Ribbon categories to display for `modeId`, or every registered category
 * (`allCategories`) when the drafter has enabled `showAllTabs`.
 */
export function ribbonTabsForMode(
  modeId: WorkspaceModeId,
  showAllTabs: boolean,
  allCategories: readonly CommandCategory[],
): readonly CommandCategory[] {
  if (showAllTabs) return allCategories;
  return workspaceMode(modeId).ribbonTabs;
}
