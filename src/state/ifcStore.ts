import type { IfcMetadata } from "../io/ifcMetadata";

export interface DrawingIfcRecord {
  readonly file: string;
  readonly metadata: IfcMetadata;
  readonly entityIdsByStepId?: ReadonlyMap<number, readonly string[]>;
}

const byDrawingId = new Map<string, DrawingIfcRecord>();

export function setDrawingIfcMetadata(
  drawingId: string,
  file: string,
  metadata: IfcMetadata,
  entityIdsByStepId?: ReadonlyMap<number, readonly string[]>,
): void {
  byDrawingId.set(drawingId, {
    file,
    metadata,
    ...(entityIdsByStepId ? { entityIdsByStepId } : {}),
  });
}

export function getDrawingIfcMetadata(drawingId: string): DrawingIfcRecord | null {
  return byDrawingId.get(drawingId) ?? null;
}

export function clearDrawingIfcMetadata(drawingId: string): void {
  byDrawingId.delete(drawingId);
}
