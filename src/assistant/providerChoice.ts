import { defaultProvider } from "./panelState";
import { providerById, type ProviderId } from "./providers";

let chosen: ProviderId = defaultProvider();
const listeners = new Set<() => void>();

/** Active assistant provider selection, defaulting to the local-first provider. */
export function getChosenProvider(): ProviderId {
  return chosen;
}

/** Switch the active assistant provider (ignores unknown ids). */
export function setChosenProvider(id: ProviderId): void {
  if (!providerById(id) || chosen === id) return;
  chosen = id;
  for (const fn of listeners) fn();
}

export function onChosenProviderChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function resetChosenProviderForTests(): void {
  chosen = defaultProvider();
  for (const fn of listeners) fn();
}
