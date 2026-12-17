export type SuiteActivityKind =
  | "redline.publish"
  | "redline.pull"
  | "redline.markup"
  | "sequence.sync"
  | "collab.push"
  | "collab.branch"
  | "collab.mention";

export interface SuiteActivityEntry {
  readonly id: string;
  readonly kind: SuiteActivityKind;
  readonly heading: string;
  readonly detail: string;
  readonly timestamp: number;
  readonly unread: boolean;
  readonly targetRef?: string;
  readonly coalesceKey?: string;
}

export interface SuiteActivityInput {
  readonly kind: SuiteActivityKind;
  readonly heading: string;
  readonly detail: string;
  readonly targetRef?: string;
  readonly coalesceKey?: string;
  readonly coalesceWindowMs?: number;
  readonly timestamp?: number;
}

const STORAGE_KEY = "amalgative-draft:suite-activity-v1";
const MAX_ENTRIES = 50;

let memoryFeed: SuiteActivityEntry[] | null = null;
let seq = 0;
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) fn();
}

function readStorage(): SuiteActivityEntry[] {
  if (memoryFeed !== null) return memoryFeed;
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          memoryFeed = parsed
            .filter(
              (item): item is SuiteActivityEntry =>
                Boolean(item) &&
                typeof item === "object" &&
                typeof (item as SuiteActivityEntry).id === "string" &&
                typeof (item as SuiteActivityEntry).kind === "string" &&
                typeof (item as SuiteActivityEntry).heading === "string" &&
                typeof (item as SuiteActivityEntry).detail === "string" &&
                typeof (item as SuiteActivityEntry).timestamp === "number",
            )
            .slice(0, MAX_ENTRIES);
          return memoryFeed;
        }
      }
    }
  } catch {
    // Storage unavailable or malformed.
  }
  memoryFeed = [];
  return memoryFeed;
}

function writeStorage(next: SuiteActivityEntry[]): void {
  memoryFeed = next.slice(0, MAX_ENTRIES);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryFeed));
    }
  } catch {
    // Ignore storage quota/security errors cleanly.
  }
}

export function listSuiteActivity(): readonly SuiteActivityEntry[] {
  return readStorage();
}

export function unreadSuiteActivityCount(): number {
  let n = 0;
  for (const item of readStorage()) {
    if (item.unread) n++;
  }
  return n;
}

export function recordSuiteActivity(input: SuiteActivityInput): SuiteActivityEntry {
  const ts = input.timestamp ?? Date.now();
  const existing = readStorage();
  const windowMs = input.coalesceWindowMs ?? 30_000;
  if (input.coalesceKey && existing.length > 0) {
    const top = existing[0]!;
    if (
      top.kind === input.kind &&
      top.coalesceKey === input.coalesceKey &&
      ts >= top.timestamp &&
      ts - top.timestamp <= windowMs
    ) {
      const updated: SuiteActivityEntry = {
        ...top,
        heading: input.heading,
        detail: input.detail,
        timestamp: ts,
        unread: true,
        ...(input.targetRef ? { targetRef: input.targetRef } : {}),
      };
      const next = [updated, ...existing.slice(1)].slice(0, MAX_ENTRIES);
      writeStorage(next);
      notify();
      return updated;
    }
  }
  seq += 1;
  const entry: SuiteActivityEntry = {
    id: `sa-${ts}-${seq}`,
    kind: input.kind,
    heading: input.heading,
    detail: input.detail,
    timestamp: ts,
    unread: true,
    ...(input.targetRef ? { targetRef: input.targetRef } : {}),
    ...(input.coalesceKey ? { coalesceKey: input.coalesceKey } : {}),
  };
  const next = [entry, ...existing].slice(0, MAX_ENTRIES);
  writeStorage(next);
  notify();
  return entry;
}

export function markAllSuiteActivityRead(): void {
  const cur = readStorage();
  if (!cur.some((e) => e.unread)) return;
  const next = cur.map((e) => (e.unread ? { ...e, unread: false } : e));
  writeStorage(next);
  notify();
}

export function clearSuiteActivity(): void {
  const cur = readStorage();
  if (cur.length === 0) return;
  writeStorage([]);
  notify();
}

export function subscribeSuiteActivity(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Test-only reset for isolated unit specs. */
export function resetSuiteActivityForTests(): void {
  memoryFeed = null;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore.
  }
  notify();
}
