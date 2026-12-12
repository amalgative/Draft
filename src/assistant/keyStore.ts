import { secretsLoad, secretsSave } from "../ipc/commands";
import { providerById, type ProviderId } from "./providers";

/**
 * The API keys, and the one rule about them: **Draft never shows one back.**
 *
 * ⚠⚠ **`keyFor` is the only read, and it exists for a provider's request and
 * nothing else.** There is no bridge verb, no panel field and no echo that can
 * return a key — **a store a drafter can write and nothing can read out loud is
 * the whole design**, and `keyStore.test.ts` gates that no source outside
 * `assistant/` calls it.
 *
 * ⚠ The shape mirrors `pluginConsent.ts`: the rule here, the IO next door,
 * because anything behind `hasTauri()` is invisible to vitest and the preview.
 */

const keys = new Map<ProviderId, string>();

let onChanged: (() => void) | null = null;

/** ⚠ Injected, so the rule stays testable and the write stays out of it. */
export function onKeysChanged(fn: (() => void) | null): void {
  onChanged = fn;
}

/** Whether a key is held. ⚠ The only question a panel or a status may ask. */
export const hasKey = (provider: ProviderId): boolean => (keys.get(provider) ?? "") !== "";

/**
 * The key itself.
 *
 * ⚠⚠ **For a provider's own request, and nowhere else.** Every other caller
 * wants `hasKey`. A gate asserts nothing outside `assistant/` calls this.
 */
export const keyFor = (provider: ProviderId): string | null => keys.get(provider) ?? null;

/**
 * Store a key.
 *
 * ⚠ Refuses a provider that does not take one, and an empty value — **an empty
 * key stored is a provider that reads as configured and fails at the request**,
 * which is the shape `hasKey` exists to prevent.
 */
export function setKey(provider: ProviderId, key: string): boolean {
  const p = providerById(provider);
  if (!p || !p.needsKey || !key) return false;
  keys.set(provider, key);
  onChanged?.();
  return true;
}

/** Forget a key. ⚠ Returns whether there was one, so a caller can say which happened. */
export function clearKey(provider: ProviderId): boolean {
  const had = hasKey(provider);
  keys.delete(provider);
  if (had) onChanged?.();
  return had;
}

/** ⚠ For tests, and for a drafter clearing everything at once. */
export function clearAllKeys(): void {
  keys.clear();
  onChanged?.();
}

/** Which providers hold a key. ⚠ Ids only — there is no listing that carries values. */
export const providersWithKeys = (): readonly ProviderId[] => [...keys.keys()].sort();

/* ── the file ─────────────────────────────────────────────────────────── */

export const SECRETS_SCHEMA = 1;

export function serializeKeys(): string {
  const out: Record<string, string> = {};
  for (const [id, key] of [...keys].sort(([a], [b]) => a.localeCompare(b))) out[id] = key;
  return JSON.stringify({ schema: SECRETS_SCHEMA, keys: out }, null, 2) + "\n";
}

/**
 * Replace the keys with a file's contents. Returns how many were taken.
 *
 * ⚠ A file that will not parse holds nothing and does not throw — the same
 * reading `pluginConsent` gives damage, and for the same reason: the safe answer
 * to a corrupt store is an empty one, which costs a re-entry the drafter can see
 * the reason for.
 */
export function loadKeys(json: string | null): number {
  keys.clear();
  if (!json) return 0;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return 0;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return 0;
  const rows = (parsed as { keys?: unknown }).keys;
  if (!rows || typeof rows !== "object" || Array.isArray(rows)) return 0;
  let taken = 0;
  for (const [id, key] of Object.entries(rows as Record<string, unknown>)) {
    // ⚠ Through `setKey`, so a hand-edited empty value or an unknown provider is
    // refused by the file reader too.
    if (typeof key === "string" && setKey(id as ProviderId, key)) taken++;
  }
  return taken;
}

/* ── the IO half ──────────────────────────────────────────────────────── */

let failed = false;

/** ⚠ A key that did not save is one the drafter must enter again next launch. */
export const keysPersistFailed = (): boolean => failed;

export function clearKeysPersistFailure(): void {
  failed = false;
}

let queue: Promise<void> = Promise.resolve();

/** ⚠ Chained, for `pluginConsentStore`'s reason: two writes in flight can land out of order. */
function scheduleWrite(): void {
  queue = queue.then(async () => {
    try {
      await secretsSave(serializeKeys());
      failed = false;
    } catch {
      failed = true;
    }
  });
}

export function writeKeysNow(): Promise<void> {
  scheduleWrite();
  return queue;
}

/** Read the keys and keep the file current. ⚠ A load never writes back. */
export async function startKeyStore(): Promise<number> {
  let json: string | null = null;
  try {
    json = await secretsLoad();
  } catch {
    json = null;
  }
  const taken = loadKeys(json);
  onKeysChanged(scheduleWrite);
  return taken;
}
