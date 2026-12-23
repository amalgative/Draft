import type { MepSystemKind } from "../engine/workspaces/mepSystems";
import type { CabinetSpec } from "../engine/workspaces/millwork";

export interface MepRouteTool {
  readonly kind: "mepRoute";
  readonly drawingId: string;
  readonly system: MepSystemKind;
  readonly sizeMm: number;
  readonly heightMm: number;
  readonly elevationMm: number;
  readonly slopePct: number;
  readonly flowLps: number;
  readonly points: readonly { readonly x: number; readonly y: number }[];
  readonly onCommit: (pts: readonly { readonly x: number; readonly y: number }[]) => void;
}

export interface SitePadTool {
  readonly kind: "sitePad";
  readonly drawingId: string;
  readonly elevation: number;
  readonly firstCorner: { readonly x: number; readonly y: number } | null;
  readonly onCommit: (minX: number, minY: number, maxX: number, maxY: number) => void;
}

export interface SiteSpotTool {
  readonly kind: "siteSpot";
  readonly drawingId: string;
  readonly elevation: number;
  readonly onPlace: (x: number, y: number) => void;
}

export interface MillworkPlaceTool {
  readonly kind: "millworkPlace";
  readonly drawingId: string;
  readonly spec: CabinetSpec;
  readonly rotationDeg: number;
  readonly onPlace: (x: number, y: number, rotationDeg: number) => void;
}

export type WorkspaceCanvasTool =
  | MepRouteTool
  | SitePadTool
  | SiteSpotTool
  | MillworkPlaceTool;

let activeTool: WorkspaceCanvasTool | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) fn();
}

export function getWorkspaceCanvasTool(): WorkspaceCanvasTool | null {
  return activeTool;
}

export function setWorkspaceCanvasTool(tool: WorkspaceCanvasTool | null): void {
  activeTool = tool;
  notify();
}

export function clearWorkspaceCanvasTool(): void {
  if (activeTool === null) return;
  activeTool = null;
  notify();
}

export function subscribeWorkspaceCanvasTool(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function appendMepRoutePoint(pt: { readonly x: number; readonly y: number }): void {
  if (activeTool?.kind !== "mepRoute") return;
  const last = activeTool.points[activeTool.points.length - 1];
  if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 1e-3) return;
  activeTool = {
    ...activeTool,
    points: [...activeTool.points, { x: pt.x, y: pt.y }],
  };
  notify();
}

export function setSitePadFirstCorner(pt: { readonly x: number; readonly y: number } | null): void {
  if (activeTool?.kind !== "sitePad") return;
  activeTool = {
    ...activeTool,
    firstCorner: pt ? { x: pt.x, y: pt.y } : null,
  };
  notify();
}

export function rotateMillworkTool(deltaDeg = 90): void {
  if (activeTool?.kind !== "millworkPlace") return;
  const next = ((activeTool.rotationDeg + deltaDeg) % 360 + 360) % 360;
  activeTool = {
    ...activeTool,
    rotationDeg: next,
  };
  notify();
}
