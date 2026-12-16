/**
 * Server-assigned disjoint EntityId ranges (`draftIdReq`) for multi-user
 * collaboration sessions so peers create geometry without ID collisions.
 * Stored in a WeakMap keyed on the `Drawing` instance so `Object.keys(new Drawing)`
 * and persisted `.amdr` schemas stay unchanged.
 */

export interface IdRangeGrant {
  readonly prefix: string;
  readonly start: number;
  readonly end: number;
}

export interface IdRangeRequest {
  readonly kind: "draftIdReq";
  readonly count: number;
  readonly author: string;
}

export function makeIdRangeRequest(count: number, author: string): IdRangeRequest {
  const cleanCount = Number.isFinite(count) ? Math.max(1, Math.floor(count)) : 1000;
  return {
    kind: "draftIdReq",
    count: cleanCount,
    author: author.trim(),
  };
}

export function parseIdRangeGrant(raw: unknown): IdRangeGrant | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.prefix !== "string") return null;
  if (typeof r.start !== "number" || !Number.isSafeInteger(r.start) || r.start < 1) return null;
  if (typeof r.end !== "number" || !Number.isSafeInteger(r.end) || r.end < r.start) return null;
  return {
    prefix: r.prefix.trim(),
    start: r.start,
    end: r.end,
  };
}

interface ActiveRange {
  readonly prefix: string;
  next: number;
  readonly end: number;
}

const activeRanges = new WeakMap<object, ActiveRange>();

/** Attach a server-granted ID range to a `Drawing` instance. */
export function assignDrawingIdRange(drawing: object, grant: IdRangeGrant): void {
  activeRanges.set(drawing, {
    prefix: grant.prefix,
    next: grant.start,
    end: grant.end,
  });
}

/** Remove any active server-assigned ID range from `drawing`. */
export function clearDrawingIdRange(drawing: object): void {
  activeRanges.delete(drawing);
}

/** How many IDs remain in the active granted range for `drawing`, or 0. */
export function drawingIdRangeRemaining(drawing: object): number {
  const cur = activeRanges.get(drawing);
  if (!cur || cur.next > cur.end) return 0;
  return cur.end - cur.next + 1;
}

/**
 * Consume the next ID from `drawing`'s active range, or return `null` when
 * none is assigned or exhausted (clearing the exhausted range).
 */
export function allocateDrawingRangeId(
  drawing: object,
  formatSeq: (n: number) => string,
): string | null {
  const cur = activeRanges.get(drawing);
  if (!cur) return null;
  if (cur.next > cur.end) {
    activeRanges.delete(drawing);
    return null;
  }
  const seq = formatSeq(cur.next);
  cur.next += 1;
  if (cur.next > cur.end) {
    activeRanges.delete(drawing);
  }
  return cur.prefix ? `${cur.prefix}-${seq}` : seq;
}
