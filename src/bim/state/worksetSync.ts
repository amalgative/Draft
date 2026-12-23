import type { Drawing } from "../../engine/scene/drawing";
import type { ElementModel } from "../element/model";
import { BimWorksetSchema } from "../element/schema";
import { canEditElementInWorksets, type BimWorkset } from "../element/workset";
import { getBimState } from "./bimDocumentStore";
import { currentPeers } from "../../commands/version/shareCommands";
import type { PeerMember } from "../../net/presenceState";
import {
  fetchDraftSpaceAsset,
  uploadDraftSpaceAsset,
  type ClientCallOpts,
  type DraftAssetCache,
  type DraftSpaceAsset,
} from "../../net/draftSpacesClient";

export const WORKSETS_ASSET_NAME = "worksets.amws.json";

export interface DraftSpaceWorksetContext {
  readonly baseUrl: string;
  readonly spaceId: string;
  readonly ticket: string;
}

/**
 * Overlay live collaborator checkout claims from room presence onto stored worksets
 * so every participant sees remote locks immediately even before a Draft Space sync.
 */
export function mergeWorksetLocksWithPeers(
  worksets: readonly BimWorkset[],
  peers: readonly PeerMember[],
): BimWorkset[] {
  const peerLockByWs = new Map<string, string>();
  for (const peer of peers) {
    const wsId = peer.presence.worksetId;
    if (!wsId) continue;
    if (!peerLockByWs.has(wsId)) {
      peerLockByWs.set(wsId, peer.presence.name);
    }
  }
  return worksets.map((ws) => {
    const remoteHolder = peerLockByWs.get(ws.id);
    if (remoteHolder && !ws.lockedBy) {
      return { ...ws, lockedBy: remoteHolder };
    }
    return ws;
  });
}

/**
 * Check whether `currentUser` may edit `elementId`, combining persisted `.ambd`
 * workset locks with live peer checkout claims from the active collaboration room.
 */
export function guardBimWorksetEdit(
  drawing: Drawing,
  elementId: string,
  currentUser: string,
  peers?: readonly PeerMember[],
): { allowed: boolean; lockedBy?: string; worksetName?: string } {
  const model = getBimState(drawing)?.model;
  if (!model) return { allowed: true };
  const el = model.element(elementId);
  if (!el) return { allowed: true };
  const merged = mergeWorksetLocksWithPeers(model.worksets(), peers ?? currentPeers());
  return canEditElementInWorksets(el, merged, currentUser);
}

/** Serialize worksets to deterministic UTF-8 JSON bytes for Draft Space asset upload. */
export function serializeWorksetsPayload(worksets: readonly BimWorkset[]): Uint8Array {
  const sorted = [...worksets].sort((a, b) => a.id.localeCompare(b.id));
  const text = JSON.stringify({ format: "amalgative-worksets", version: 1, worksets: sorted }, null, 2);
  return new TextEncoder().encode(text);
}

/**
 * Parse and validate a `worksets.amws.json` payload. Fails closed on invalid JSON or
 * malformed envelope; drops invalid individual rows per ADR B2 forward-compatibility rules.
 */
export function parseWorksetsPayload(bytes: Uint8Array): BimWorkset[] {
  const text = new TextDecoder().decode(bytes);
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid worksets payload");
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.format !== "amalgative-worksets" || !Array.isArray(obj.worksets)) {
    throw new Error("Unsupported worksets payload format");
  }
  const out: BimWorkset[] = [];
  for (const row of obj.worksets) {
    const res = BimWorksetSchema.safeParse(row);
    if (res.success) {
      out.push(res.data);
    }
  }
  return out;
}

/** Upload the model's current workset definitions and checkout locks to the active Draft Space. */
export async function pushWorksetsToDraftSpace(
  model: ElementModel,
  ctx: DraftSpaceWorksetContext,
  opts: ClientCallOpts = {},
): Promise<DraftSpaceAsset> {
  const bytes = serializeWorksetsPayload(model.worksets());
  return uploadDraftSpaceAsset(
    ctx.baseUrl,
    ctx.spaceId,
    ctx.ticket,
    { name: WORKSETS_ASSET_NAME, bytes, contentType: "application/json" },
    { ...opts, resumable: false },
  );
}

/** Pull and merge the newest `worksets.amws.json` asset from the active Draft Space. */
export async function pullWorksetsFromDraftSpace(
  model: ElementModel,
  ctx: DraftSpaceWorksetContext,
  assets: readonly DraftSpaceAsset[],
  cache?: DraftAssetCache,
  opts: ClientCallOpts = {},
): Promise<number> {
  const matching = assets
    .filter((a) => a.name === WORKSETS_ASSET_NAME)
    .sort((a, b) => b.uploadedAt - a.uploadedAt);
  const latest = matching[0];
  if (!latest) return 0;
  const fetched = await fetchDraftSpaceAsset(
    ctx.baseUrl,
    ctx.spaceId,
    latest.assetId,
    ctx.ticket,
    cache,
    opts,
  );
  const incoming = parseWorksetsPayload(fetched.bytes);
  let merged = 0;
  for (const ws of incoming) {
    const existing = model.workset(ws.id);
    if (existing) {
      model.updateWorkset(ws.id, {
        name: ws.name,
        discipline: ws.discipline,
        owner: ws.owner,
        color: ws.color,
        levelIds: [...ws.levelIds],
        ...(ws.zone ? { zone: { ...ws.zone } } : {}),
        elementIds: [...new Set([...existing.elementIds, ...ws.elementIds])],
        lockedBy: ws.lockedBy,
      });
    } else {
      model.addWorkset(ws);
    }
    merged++;
  }
  return merged;
}
