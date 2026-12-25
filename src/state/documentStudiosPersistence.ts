/**
 * Combined per-drawing on-disk persistence payload for all workspace studios,
 * CAM setup, and CAD specification books (zero React imports).
 *
 * Stored as an optional, backward-compatible `studios` field in both `.amdr`
 * and `.ambd` files so untouched drawings stay byte-identical.
 */

import type { Drawing } from "../engine/scene/drawing";
import type { SpecDocument } from "../bim/io/amspec";
import { hasCamSetup, getCamSetup, setCamSetup, type CamSetupState } from "./camSetupStore";
import { hydrateCadSpec, serializeCadSpec } from "./cadSpecStore";
import {
  hasWorkspaceStudiosState,
  hydrateWorkspaceStudios,
  serializeWorkspaceStudios,
  type WorkspaceStudiosSnapshot,
} from "./workspaceStudiosStore";

export interface DocumentStudiosPayload {
  readonly version: 1;
  readonly workspaceStudios?: WorkspaceStudiosSnapshot;
  readonly cam?: CamSetupState;
  readonly cadSpec?: {
    readonly doc: SpecDocument | null;
    readonly materialLinks: Record<string, string>;
  };
}

/**
 * Collect any populated studio/CAM/CAD-spec state for `drawing`.
 * Returns `undefined` when no store has been touched for this drawing so
 * saved files remain byte-identical to pre-persistence builds.
 */
export function collectDocumentStudios(drawing: Drawing): DocumentStudiosPayload | undefined {
  const hasWs = hasWorkspaceStudiosState(drawing);
  const hasCam = hasCamSetup(drawing);
  const cadSpec = serializeCadSpec(drawing);
  if (!hasWs && !hasCam && !cadSpec) return undefined;

  return {
    version: 1,
    ...(hasWs ? { workspaceStudios: serializeWorkspaceStudios(drawing) } : {}),
    ...(hasCam ? { cam: getCamSetup(drawing) } : {}),
    ...(cadSpec ? { cadSpec } : {}),
  };
}

/** Safely restore studio/CAM/CAD-spec state from an untrusted file payload. */
export function restoreDocumentStudios(drawing: Drawing, raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) return false;
  let restored = false;
  if (obj.workspaceStudios !== undefined) {
    if (hydrateWorkspaceStudios(drawing, obj.workspaceStudios)) restored = true;
  }
  if (obj.cam && typeof obj.cam === "object") {
    const c = obj.cam as Record<string, unknown>;
    if (c.stock && typeof c.stock === "object" && Array.isArray(c.operations)) {
      setCamSetup(drawing, obj.cam as CamSetupState);
      restored = true;
    }
  }
  if (obj.cadSpec !== undefined) {
    if (hydrateCadSpec(drawing, obj.cadSpec)) restored = true;
  }
  return restored;
}
