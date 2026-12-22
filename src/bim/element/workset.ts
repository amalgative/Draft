import type { Element } from "./element";
import type { LevelId } from "./ids";

export const WORKSET_DISCIPLINES = [
  "architecture",
  "structure",
  "mep",
  "interiors",
  "site",
  "sheets",
  "coordination",
] as const;

export type WorksetDiscipline = (typeof WORKSET_DISCIPLINES)[number];

export const DEFAULT_WORKSET_COLORS: Record<WorksetDiscipline, string> = {
  architecture: "#4c8bf5",
  structure: "#e06c75",
  mep: "#3aa675",
  interiors: "#d19a66",
  site: "#98c379",
  sheets: "#a78bfa",
  coordination: "#56b6c2",
};

export interface WorksetZoneBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface BimWorkset {
  readonly id: string;
  name: string;
  discipline: WorksetDiscipline;
  owner: string;
  color: string;
  levelIds: LevelId[];
  zone?: WorksetZoneBounds;
  elementIds: string[];
  lockedBy?: string;
}

export function pointInWorksetZone(x: number, y: number, zone: WorksetZoneBounds): boolean {
  const loX = Math.min(zone.minX, zone.maxX);
  const hiX = Math.max(zone.minX, zone.maxX);
  const loY = Math.min(zone.minY, zone.maxY);
  const hiY = Math.max(zone.minY, zone.maxY);
  return x >= loX && x <= hiX && y >= loY && y <= hiY;
}

export function elementCenter2d(el: Element): { x: number; y: number } | null {
  const loc = el.location;
  if (!loc) return null;
  if (loc.kind === "line") {
    return { x: (loc.start.x + loc.end.x) / 2, y: (loc.start.y + loc.end.y) / 2 };
  }
  if (loc.kind === "arc") {
    return { x: loc.center.x, y: loc.center.y };
  }
  if (loc.points.length === 0) return null;
  let sx = 0;
  let sy = 0;
  for (const p of loc.points) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / loc.points.length, y: sy / loc.points.length };
}

export function elementMatchesWorkset(el: Element, workset: BimWorkset): boolean {
  if (workset.elementIds.includes(el.id)) return true;
  const hasLevels = workset.levelIds.length > 0;
  const hasZone = Boolean(workset.zone);
  if (!hasLevels && !hasZone) return false;
  if (hasLevels && !workset.levelIds.includes(el.level)) return false;
  if (hasZone && workset.zone) {
    const c = elementCenter2d(el);
    if (!c) return false;
    if (!pointInWorksetZone(c.x, c.y, workset.zone)) return false;
  }
  return true;
}

export function canEditElementInWorksets(
  el: Element,
  worksets: readonly BimWorkset[],
  currentUser: string,
): { allowed: boolean; lockedBy?: string; worksetName?: string } {
  const me = currentUser.trim().toLowerCase();
  for (const ws of worksets) {
    if (!ws.lockedBy) continue;
    if (!elementMatchesWorkset(el, ws)) continue;
    if (ws.lockedBy.trim().toLowerCase() !== me) {
      return { allowed: false, lockedBy: ws.lockedBy, worksetName: ws.name };
    }
  }
  return { allowed: true };
}

export function worksetElementIds(workset: BimWorkset, elements: readonly Element[]): string[] {
  return elements.filter((el) => elementMatchesWorkset(el, workset)).map((el) => el.id);
}
