/**
 * Ephemeral multi-user room presence state matching `amalgative/Server`'s
 * `PresenceSchema` and `MemberSchema`.
 *
 * Intentionally i18n-free (`src/net/` holds state; callers localize labels).
 */

export interface PeerCursor {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
}

export interface PeerPresence {
  readonly name: string;
  readonly color: string;
  readonly page?: number;
  readonly cursor?: PeerCursor;
  readonly selection?: readonly string[];
  readonly worksetId?: string;
}

export interface PeerMember {
  readonly clientId: string;
  readonly presence: PeerPresence;
}

const PEER_PALETTE = [
  "#f59e0b",
  "#10b981",
  "#06b6d4",
  "#ec4899",
  "#f97316",
  "#3b82f6",
] as const;

/** Deterministic high-contrast color for a peer identifier or name. */
export function peerColorFor(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return PEER_PALETTE[Math.abs(h) % PEER_PALETTE.length]!;
}

function asPresence(raw: unknown, fallbackId: string): PeerPresence | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const name = typeof o.name === "string" && o.name.trim() ? o.name.trim() : fallbackId;
  const color = typeof o.color === "string" && o.color.trim() ? o.color.trim() : peerColorFor(fallbackId);
  let cursor: PeerCursor | undefined;
  if (o.cursor && typeof o.cursor === "object") {
    const c = o.cursor as Record<string, unknown>;
    if (
      typeof c.x === "number" && Number.isFinite(c.x) &&
      typeof c.y === "number" && Number.isFinite(c.y)
    ) {
      const z = typeof c.z === "number" && Number.isFinite(c.z) ? c.z : undefined;
      cursor = { x: c.x, y: c.y, ...(z !== undefined ? { z } : {}) };
    }
  }
  const selection = Array.isArray(o.selection)
    ? o.selection.filter((id): id is string => typeof id === "string")
    : undefined;
  const page = typeof o.page === "number" && Number.isInteger(o.page) && o.page >= 0 ? o.page : undefined;
  const worksetId = typeof o.worksetId === "string" && o.worksetId.trim() ? o.worksetId.trim() : undefined;
  return {
    name,
    color,
    ...(page !== undefined ? { page } : {}),
    ...(cursor !== undefined ? { cursor } : {}),
    ...(selection !== undefined ? { selection } : {}),
    ...(worksetId !== undefined ? { worksetId } : {}),
  };
}

/** Narrow an incoming `{ t: "presence", members }` array, dropping invalid entries. */
export function parsePresenceMembers(raw: unknown): PeerMember[] {
  if (!Array.isArray(raw)) return [];
  const out: PeerMember[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.clientId !== "string" || !rec.clientId) continue;
    const presence = asPresence(rec.presence, rec.clientId);
    if (!presence) continue;
    out.push({ clientId: rec.clientId, presence });
  }
  return out;
}

/** Reactive roster of remote peers in the active room (excludes this connection). */
export class PresenceTracker {
  private readonly members = new Map<string, PeerMember>();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly selfClientId: string) {}

  applyBroadcast(members: readonly PeerMember[]): void {
    this.members.clear();
    for (const m of members) {
      if (m.clientId === this.selfClientId) continue;
      this.members.set(m.clientId, m);
    }
    this.notify();
  }

  peers(): PeerMember[] {
    return [...this.members.values()];
  }

  clear(): void {
    if (this.members.size === 0) return;
    this.members.clear();
    this.notify();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }
}
