/**
 * Pure inbound `amalgative://open` / `amalgative-draft://open` deep-link router.
 *
 * Buffers the most recent resource deep link so `CollabPanel` consumes it cleanly
 * whether it is already mounted or opened asynchronously after the URI arrives.
 */

import type { ParsedOpenResourceUri } from "./serverAuth";

export interface DeepLinkSettingsPatch {
  collabServerUrl?: string;
  linkedPlanroomCode?: string;
  linkedSequenceRoomId?: string;
}

export interface DeepLinkCollabFill {
  readonly kind: ParsedOpenResourceUri["kind"];
  readonly id: string;
  readonly serverUrl?: string;
  readonly draftSpaceJoinCode?: string;
  readonly planroomCode?: string;
  readonly sequenceRoomId?: string;
  readonly label?: string;
}

let pendingResource: ParsedOpenResourceUri | null = null;

/** Compute settings patch keys implied by an inbound deep link. */
export function resolveDeepLinkSettingsPatch(
  resource: ParsedOpenResourceUri,
): DeepLinkSettingsPatch {
  const patch: DeepLinkSettingsPatch = {};
  if (resource.serverUrl) patch.collabServerUrl = resource.serverUrl;
  if (resource.kind === "planroom" && resource.code) {
    patch.linkedPlanroomCode = resource.code;
  }
  if (resource.kind === "sequence_room") {
    patch.linkedSequenceRoomId = resource.id;
  }
  return patch;
}

/** Compute `CollabPanel` input pre-fill values from an inbound deep link. */
export function resolveDeepLinkCollabFill(
  resource: ParsedOpenResourceUri,
): DeepLinkCollabFill {
  return {
    kind: resource.kind,
    id: resource.id,
    ...(resource.serverUrl ? { serverUrl: resource.serverUrl } : {}),
    ...(resource.kind === "draft_space"
      ? { draftSpaceJoinCode: resource.code || resource.id }
      : {}),
    ...(resource.kind === "planroom" && resource.code
      ? { planroomCode: resource.code }
      : {}),
    ...(resource.kind === "sequence_room" ? { sequenceRoomId: resource.id } : {}),
    ...(resource.label ? { label: resource.label } : {}),
  };
}

/** Buffer an inbound deep link for `CollabPanel` to consume upon mount. */
export function queueDeepLink(resource: ParsedOpenResourceUri): void {
  pendingResource = resource;
}

/** Consume and clear the currently buffered deep link, if any. */
export function consumePendingDeepLink(): ParsedOpenResourceUri | null {
  const next = pendingResource;
  pendingResource = null;
  return next;
}

/** TEST ONLY — clear any buffered deep link. */
export function resetPendingDeepLink(): void {
  pendingResource = null;
}
