import type { GcodePostId } from "./postProcessors";

export interface CamToolPreset {
  readonly id: string;
  readonly name: string;
  readonly diameter: number;
  readonly stepoverPct: number;
  readonly stepDown: number;
  readonly feedRate: number;
  readonly plungeFeed: number;
  readonly spindleRpm: number;
  readonly post: GcodePostId;
}

export const DEFAULT_CAM_TOOLS: readonly CamToolPreset[] = [
  {
    id: "em-3mm",
    name: "3 mm Flat Endmill",
    diameter: 3,
    stepoverPct: 45,
    stepDown: 1.5,
    feedRate: 700,
    plungeFeed: 240,
    spindleRpm: 16000,
    post: "grbl",
  },
  {
    id: "em-6mm",
    name: "6 mm Flat Endmill",
    diameter: 6,
    stepoverPct: 50,
    stepDown: 3,
    feedRate: 1000,
    plungeFeed: 350,
    spindleRpm: 14000,
    post: "grbl",
  },
  {
    id: "em-025in",
    name: "1/4 in Endmill",
    diameter: 0.25,
    stepoverPct: 50,
    stepDown: 0.125,
    feedRate: 40,
    plungeFeed: 15,
    spindleRpm: 14000,
    post: "mach3",
  },
  {
    id: "laser-02mm",
    name: "0.2 mm Laser Beam",
    diameter: 0.2,
    stepoverPct: 50,
    stepDown: 1,
    feedRate: 1200,
    plungeFeed: 1200,
    spindleRpm: 1000,
    post: "laser",
  },
];

export function findCamTool(
  tools: readonly CamToolPreset[],
  idOrName: string,
): CamToolPreset | undefined {
  const q = idOrName.trim().toLowerCase();
  if (!q) return undefined;
  return (
    tools.find((t) => t.id.toLowerCase() === q) ??
    tools.find((t) => t.name.toLowerCase() === q) ??
    tools.find((t) => t.name.toLowerCase().includes(q))
  );
}

export function upsertCamTool(
  tools: readonly CamToolPreset[],
  tool: CamToolPreset,
): CamToolPreset[] {
  const idx = tools.findIndex((t) => t.id.toLowerCase() === tool.id.toLowerCase());
  if (idx < 0) return [...tools, tool];
  const next = [...tools];
  next[idx] = tool;
  return next;
}

export function removeCamTool(
  tools: readonly CamToolPreset[],
  id: string,
): CamToolPreset[] {
  const q = id.trim().toLowerCase();
  return tools.filter((t) => t.id.toLowerCase() !== q);
}
