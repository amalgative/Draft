import { useEffect } from "react";
import { bus } from "../ipc/bus";
import { drainSettingsNotices, type SettingsNotice } from "../state/settingsPersistence";
import { settingsNoticeLine } from "./settingsNoticeText";

/**
 * **§11.1's four settings notices, from the one place that is always mounted.**
 *
 * ⛔⛔ **These lived in `DrawingView`, on a comment that said "this pane is
 * always mounted". It is not, and the recovery they describe was silent in
 * three situations — two of them measured in the shipped app on 2026-09-08:**
 *
 * - **No drawing open.** `App` renders `StartScreen` INSTEAD of `DrawingView`.
 *   Corrupting `settings.json` and running `SETTINGSRELOAD` quarantined the
 *   file, restored the settings, and said only *"Parametres relus et
 *   appliques"*. With a drawing open, the same command said the whole sentence.
 * - **⛔ On STARTUP, with or without a drawing** — the worse one. The emits
 *   happen inside `main.tsx`'s pre-render `Promise.all`, before React has
 *   rendered anything, and the bus has no replay. Relaunching with a corrupt
 *   file recovered it and printed nothing at all. *That is first-launch after a
 *   crash: exactly when settings are most likely to be corrupt.* Held notices
 *   and the drain below are what answer it.
 * - **The 3D and graph panes**, which swap `DrawingView` out in place.
 *
 * ⚠⚠ **What stops a DOUBLE is that the `DrawingView` copies are DELETED**, not
 * relocated. That is the only way this change could produce two lines, and it
 * is checkable from source — `settingsNotices.test.ts` asserts exactly one file
 * subscribes. Two further guards: this is ONE element rendered unconditionally
 * outside the dock, so no panel lifecycle can duplicate it; and the effect has
 * `[]` deps rather than `[session]`, so a document switch does not resubscribe.
 *
 * ⚠ Rendered outside `Workspace`, for `FileDialog`'s reason: it must not depend
 * on the dock, on a layout, or on §11.7 restoring a panel.
 *
 * ⚠ Through `bus.emit("cli:output")` rather than `session.echo`, because there
 * is no session when no document is open — and this is the documented door for
 * a surface that has none.
 */
export function SettingsNotices(): null {
  useEffect(() => {
    let alive = true;

    const say = (notice: SettingsNotice) => {
      // ⚠ It catches configPaths itself and returns a sentence for every member
      // of the union; asserted TOTAL, all four kinds, in settingsNotices.test.ts
      // -- which is the test behind this claim, since the guard counts
      // annotations and cannot read them.
      // void-safe: settingsNoticeLine
      void settingsNoticeLine(notice).then(({ text, kind }) => {
        // ⚠ The unmount check is not ceremony: `configPaths()` is async, and
        // StrictMode mounts, unmounts and remounts. Without it the first mount's
        // in-flight promise would land after its own cleanup and double the line.
        if (alive) bus.emit("cli:output", { text, kind });
      });
    };

    const off = [
      bus.on("settings:restored", ({ corrupt }) => say({ kind: "restored", corrupt })),
      bus.on("settings:notSaving", () => say({ kind: "notSaving" })),
      bus.on("settings:backupFailed", () => say({ kind: "backupFailed" })),
      bus.on("settings:ignoredValues", ({ keys }) => say({ kind: "ignoredValues", keys })),
    ];

    /**
     * ⚠⚠ **Subscribe FIRST, then drain.** A notice emitted between the two would
     * otherwise fall down the gap: too late for the queue, too early for the
     * listener. In this order it is delivered by whichever is ready.
     */
    for (const notice of drainSettingsNotices()) say(notice);

    return () => {
      alive = false;
      for (const un of off) un();
    };
  }, []);

  return null;
}
