const reloadListeners = new Set<() => void>();

/** Subscribe to manual plugin folder reload notifications. */
export function subscribePluginReload(listener: () => void): () => void {
  reloadListeners.add(listener);
  return () => {
    reloadListeners.delete(listener);
  };
}

/** Trigger active plugin hosts to re-read and reload the configured plugin folder. */
export function notifyPluginHostReload(): void {
  for (const fn of reloadListeners) fn();
}
