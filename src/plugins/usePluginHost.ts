import { useEffect, useReducer } from "react";
import { BridgeDriver } from "../bridge/driver";
import type { CommandSession } from "../commands/session";
import { historyFor } from "../engine/commands/historyFor";
import type { Drawing } from "../engine/scene/drawing";
import { isShellDrawing } from "../state/documents";
import { useSettingsStore } from "../state/settingsStore";
import { acceptedOf } from "./pluginFolder";
import { readPluginFolder } from "./pluginHost";
import { defaultLoaderIo, loadPlugins, stopAllPlugins } from "./pluginLoader";
import { subscribePluginReload } from "./pluginReloadSignal";

/**
 * Load approved-folder plugins into sandboxed Web Workers wired to `BridgeDriver`
 * and `pluginConsentStore`, tearing them down cleanly when the folder clears or
 * the active document session changes.
 */
export function usePluginHost(active: {
  readonly drawing: Drawing;
  readonly session: CommandSession;
}): void {
  const folder = useSettingsStore((s) => s.drafting.pluginFolder);
  const { drawing, session } = active;
  const [reloadTick, bump] = useReducer((n: number) => n + 1, 0);

  useEffect(() => subscribePluginReload(bump), []);

  useEffect(() => {
    stopAllPlugins();
    const trimmed = folder.trim();
    if (!trimmed) return () => stopAllPlugins();

    let cancelled = false;
    const driver = new BridgeDriver(session);

    void (async () => {
      const reading = await readPluginFolder(trimmed);
      if (cancelled || reading.problem) return;
      const accepted = acceptedOf(reading.found);
      if (!accepted.length) return;
      await loadPlugins(
        accepted,
        defaultLoaderIo(() => ({
          session,
          driver,
          availability: {
            drawing,
            canUndo: historyFor(drawing).canUndo(),
            canRedo: historyFor(drawing).canRedo(),
            subobject: null,
          },
          isShell: isShellDrawing(drawing),
          connectionId: "plugin-host",
        })),
      );
      if (cancelled) stopAllPlugins();
    })().catch(() => {
      // Folder read/load errors are reported as typed LoadResult refusals or
      // empty FolderReading problems and must not surface as unhandled rejections.
    });

    return () => {
      cancelled = true;
      stopAllPlugins();
    };
  }, [folder, drawing, session, reloadTick]);
}
