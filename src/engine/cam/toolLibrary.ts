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

const VALID_POSTS = new Set<string>(["grbl", "linuxcnc", "mach3", "laser"]);

export function serializeToolLibrary(tools: readonly CamToolPreset[]): string {
  return JSON.stringify(
    {
      format: "amalgative-cam-tools",
      schemaVersion: 1,
      tools,
    },
    null,
    2,
  ) + "\n";
}

export function parseToolLibrary(
  jsonText: string,
): { tools: CamToolPreset[] } | { error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return { error: "invalid_json" };
  }
  const arr = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { tools?: unknown }).tools)
      ? (raw as { tools: unknown[] }).tools
      : null;
  if (!arr) return { error: "invalid_format" };
  const tools: CamToolPreset[] = [];
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id.trim() : "";
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const diameter = Number(rec.diameter);
    const stepoverPct = Number(rec.stepoverPct);
    const stepDown = Number(rec.stepDown);
    const feedRate = Number(rec.feedRate);
    const plungeFeed = Number(rec.plungeFeed);
    const spindleRpm = Number(rec.spindleRpm);
    const post = typeof rec.post === "string" && VALID_POSTS.has(rec.post) ? (rec.post as GcodePostId) : "grbl";
    if (
      !id ||
      !name ||
      !Number.isFinite(diameter) ||
      diameter <= 0 ||
      !Number.isFinite(stepoverPct) ||
      stepoverPct <= 0 ||
      !Number.isFinite(stepDown) ||
      stepDown <= 0 ||
      !Number.isFinite(feedRate) ||
      feedRate <= 0 ||
      !Number.isFinite(plungeFeed) ||
      plungeFeed <= 0 ||
      !Number.isFinite(spindleRpm) ||
      spindleRpm < 0
    ) {
      continue;
    }
    tools.push({ id, name, diameter, stepoverPct, stepDown, feedRate, plungeFeed, spindleRpm, post });
  }
  if (tools.length === 0) return { error: "no_valid_tools" };
  return { tools };
}

export function mergeToolLibraries(
  existing: readonly CamToolPreset[],
  incoming: readonly CamToolPreset[],
): { tools: CamToolPreset[]; added: number; updated: number } {
  const byId = new Map(existing.map((t) => [t.id.toLowerCase(), t]));
  let added = 0;
  let updated = 0;
  const out = [...existing];
  for (const tool of incoming) {
    const key = tool.id.toLowerCase();
    if (byId.has(key)) {
      const idx = out.findIndex((t) => t.id.toLowerCase() === key);
      if (idx >= 0) out[idx] = tool;
      updated += 1;
    } else {
      out.push(tool);
      added += 1;
    }
    byId.set(key, tool);
  }
  return { tools: out, added, updated };
}
