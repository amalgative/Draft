/**
 * 1-Prompt End-to-End Architectural Project Scaffolds (`PROJECT_SCAFFOLD_RECIPES`).
 * Produces deterministic, ordered multi-step command plans with undo checkpoints
 * chaining site grading, BIM planning, roof/section generation, analysis, and QA.
 */

export type ProjectScaffoldId = "timberOfficeHillside" | "residentialVilla" | "civicTheater";

export interface ProjectScaffoldStep {
  readonly command: string;
  readonly args: readonly string[];
  readonly checkpoint: string;
  readonly description: string;
}

export interface ProjectScaffoldRecipe {
  readonly id: ProjectScaffoldId;
  readonly label: string;
  readonly summary: string;
  readonly steps: readonly ProjectScaffoldStep[];
}

export const PROJECT_SCAFFOLD_RECIPES: Readonly<Record<ProjectScaffoldId, ProjectScaffoldRecipe>> = {
  timberOfficeHillside: {
    id: "timberOfficeHillside",
    label: "Hillside Timber Office",
    summary: "Graded hillside office suite with gable roof, energy & code audit, yard trees, section sync, and visual critic pass.",
    steps: [
      { command: "FLOORPLAN", args: ["OfficeSuite", "0,0", "16000,11000"], checkpoint: "spaceplan", description: "Generate Office Suite BIM layout" },
      { command: "ROOFGEN", args: ["Gable"], checkpoint: "roof", description: "Add gable roof and attach exterior walls" },
      { command: "TOPOSITE", args: ["Hillside"], checkpoint: "topo", description: "Grade building pad into hillside TIN terrain" },
      { command: "ENERGYAUDIT", args: ["Temperate"], checkpoint: "energy", description: "Evaluate EUI, envelope U-value, and carbon" },
      { command: "CODECHECK", args: [], checkpoint: "code", description: "Audit IBC egress travel and ADA door widths" },
      { command: "SCATTER3D", args: ["DeciduousTree", "5000", "-14000,-14000", "30000,25000"], checkpoint: "landscape", description: "Scatter terrain-draped yard trees excluding building" },
      { command: "AUTOSECTION", args: ["X"], checkpoint: "section", description: "Sync associative 2D section cut with datums" },
      { command: "SCENEAUDIT", args: ["AutoFix"], checkpoint: "qa", description: "Run visual self-critic audit and auto-fix" },
    ],
  },
  residentialVilla: {
    id: "residentialVilla",
    label: "Modern Residential Villa",
    summary: "Two-bedroom villa on gentle slope with hip roof, shrubs/planters, ground context, and synced section.",
    steps: [
      { command: "FLOORPLAN", args: ["Apartment2BR", "0,0", "14000,10000"], checkpoint: "spaceplan", description: "Generate 2BR residential layout" },
      { command: "ROOFGEN", args: ["Hip"], checkpoint: "roof", description: "Add pitched hip roof with overhangs" },
      { command: "TOPOSITE", args: ["GentleSlope"], checkpoint: "topo", description: "Generate gently sloped graded site" },
      { command: "GROUNDSTYLE", args: ["Grass"], checkpoint: "ground", description: "Enable grass ground context for renders" },
      { command: "SCATTER3D", args: ["ConiferTree", "4500", "-12000,-12000", "26000,22000"], checkpoint: "landscape", description: "Scatter evergreen screening around site perimeter" },
      { command: "AUTOSECTION", args: ["Y"], checkpoint: "section", description: "Sync transverse associative section cut" },
      { command: "SCENEAUDIT", args: ["AutoFix"], checkpoint: "qa", description: "Audit and auto-heal scene framing" },
    ],
  },
  civicTheater: {
    id: "civicTheater",
    label: "Civic Performance Theater",
    summary: "Clinic/civic shell upgraded with flat parapet roof, 3D ray-traced theater acoustics, WAV auralization, and code check.",
    steps: [
      { command: "FLOORPLAN", args: ["Clinic", "0,0", "22000,14000"], checkpoint: "spaceplan", description: "Generate civic interior shell" },
      { command: "ROOFGEN", args: ["FlatParapet"], checkpoint: "roof", description: "Add flat drainage roof with perimeter parapet" },
      { command: "ACOUSTICRAY", args: ["ConcertHall"], checkpoint: "acoustics", description: "Run 3D acoustic ray-tracing and seat heatmap" },
      { command: "CODECHECK", args: [], checkpoint: "code", description: "Verify egress travel distances and door widths" },
      { command: "GROUNDSTYLE", args: ["Plaza"], checkpoint: "ground", description: "Enable plaza hardscape ground plane" },
      { command: "SCENEAUDIT", args: ["AutoFix"], checkpoint: "qa", description: "Run final scene health audit" },
    ],
  },
};

export function buildProjectScaffoldPlan(
  recipeId: ProjectScaffoldId,
  opts?: { readonly footprintCorner2?: string },
): readonly ProjectScaffoldStep[] {
  const recipe = PROJECT_SCAFFOLD_RECIPES[recipeId];
  return recipe.steps.map((step) => {
    if (step.command === "FLOORPLAN" && opts?.footprintCorner2 && step.args.length >= 3) {
      return {
        ...step,
        args: [step.args[0]!, step.args[1]!, opts.footprintCorner2],
      };
    }
    return step;
  });
}
