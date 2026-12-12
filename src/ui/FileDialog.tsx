import { useEffect, useMemo, useState } from "react";
import { loadRecent } from "../commands/file/recentFiles";
import { bus } from "../ipc/bus";
import {
  createFile,
  deletePath,
  isDir,
  listDir,
  makeDir,
  parentDir,
  pathExists,
  renamePath,
  userPlaces,
  amdrVersionSummary,
  canonicalPath,
} from "../ipc/commands";
import { useSettingsStore } from "../state/settingsStore";
import { FileChooser, type ChooserFs, type ChooserText } from "./common/FileChooser";
import { t } from "../i18n/t";
import { failureText } from "../failureText";
import { namedPlaces } from "./chooserPlaces";
import { useLanguage } from "../i18n/useLanguage";
import { VersionPreview } from "./version/VersionPreview";
import { ChooserThumbnail, type ThumbnailText } from "./common/ChooserThumbnail";
import { drawingThumbnail } from "../ipc/drawingThumbnail";
import { versionDetail } from "./versionDetail";
/**
 * ⚠ **The tab knowledge lives HERE, not in the chooser.** `ui/common` may
 * import nothing outside itself, so `FileChooser` takes a function on its `text`
 * object and this non-portable host answers it. Same arrangement as `fs`.
 */
import { activeDocumentId, documents } from "../state/documents";
import { sameFile } from "../commands/file/pathIdentity";

/**
 * Draft's wiring for the portable file chooser.
 *
 * ⚠⚠ **This file is the ONLY thing that knows the chooser is running inside
 * Draft**, which is the whole point of the split. `common/FileChooser.tsx`
 * imports nothing from this application — no IPC, no settings store, no command
 * registry — so Editor and Manage can take `ui/common/` and supply their own
 * adapter. That was the request: *make the save/load/import/export dialogs
 * portable enough that Editor and Manage can use them as well.*
 *
 * ⚠ **What a porting app must provide, and nothing else:**
 *
 * 1. A `ChooserFs` — six thin wrappers over its own filesystem commands. Draft's
 *    are Tauri `invoke` calls; the chooser never learns that. The Rust side is
 *    four commands in `src-tauri/src/commands/mod.rs` under "the in-app file
 *    chooser", written to be lifted whole.
 * 2. A `ChooserPrefs` — a working folder, favourites in and out, and a recent
 *    list. Draft keeps them in `settings.json`; another app may keep them
 *    anywhere.
 * 3. The CSS tokens the chooser's rules are written against, and only these:
 *    `--bg-app`, `--bg-panel`, `--bg-elev`, `--border`, `--text`, `--text-dim`,
 *    `--accent`, `--accent-fg`, `--danger`, `--ui-scale`.
 *
 * ⚠ **`fileDialogRequest.ts` and `fileDialogModel.ts` moved into `common/` with
 * it.** They were already free of Draft — the request seam is a promise and the
 * model is arithmetic — and leaving them behind would have made "portable" mean
 * "portable except for the two files that decide everything".
 */
export function FileDialog() {
  // ⚠ The chooser's words are built below and memoised on the LANGUAGE, so a
  // switch rebuilds them. This hook is what re-renders the component at all.
  const language = useLanguage();
  /**
   * ⚠⚠ **Read HERE, and it was a prop from `App` until 2026-10-07.** The chooser
   * moved out of `App` to sit beside the licence gate (`AppRoot`), and `App` is
   * not mounted on first run — so a list held there would not exist when the
   * chooser first does. This file is Draft's adapter, not the portable chooser,
   * so knowing where Draft keeps its recent list is its job; `FileChooser` still
   * receives it as data.
   *
   * ⚠ `StartScreen` reads its own copy the same way, and that is the arrangement
   * its comment argues for: both read the same FILE through `loadRecent` and
   * both re-read on `recent:changed`, so neither holds a copy that can drift.
   */
  const [recent, setRecent] = useState<readonly string[]>([]);
  useEffect(() => {
    const refresh = () => void loadRecent().then(setRecent).catch(() => {});
    refresh();
    return bus.on("recent:changed", refresh);
  }, []);
  const favourites = useSettingsStore((s) => s.drafting.favouriteFolders);
  const workingFolder = useSettingsStore((s) => s.drafting.workingFolder);
  const setDrafting = useSettingsStore((s) => s.setDrafting);

  // ⚠ Memoised: a fresh object each render re-runs the chooser's effects, and
  // the one that matters re-reads the directory under the drafter.
  const fs = useMemo<ChooserFs>(
    () => ({
      listDir,
      /**
       * ⚠ Rust returns `("Home", $HOME)` FIRST, and that label is the only
       * translatable one in the list — the other four are real directory
       * basenames. `namedPlaces` owns that rule and says why.
       */
      userPlaces: async () => namedPlaces(await userPlaces()),
      pathExists,
      parentDir,
      makeDir,
      isDir,
      rename: renamePath,
      remove: deletePath,
      createFile,
      /**
       * ⚠ Draft's answer to the chooser's generic question. A `.amdr` is SQLite,
       * so its branch and marks are readable without opening the drawing —
       * `amdr_version_summary` is read-only for exactly this reason, since the
       * selection moves over files a drafter never opens.
       */
      describeSelection: async (path) => {
        try {
          return versionDetail(await amdrVersionSummary(path), Date.now());
        } catch {
          return null;
        }
      },
    }),
    [],
  );

  /**
   * ⚠⚠ **Draft's words for the portable chooser.** `FileChooser` may import
   * nothing outside `ui/common`, so the catalogue reaches it as a VALUE — the
   * same way `fs` and `prefs` do.
   *
   * ⚠ `useMemo` on the LANGUAGE, not on `[]`. A frozen object here would leave
   * the chooser in the previous language after a switch, which is the
   * `SETTINGS_TREE` trap this repo has met at module scope and inside a
   * `useState` cache. `useLanguage()` above re-renders this component.
   */
  const text: ChooserText = useMemo(
    () => ({
      back: t("chooser.back"),
      forward: t("chooser.forward"),
      upOneFolder: t("chooser.upOneFolder"),
      path: t("chooser.path"),
      places: t("chooser.places"),
      files: t("chooser.files"),
      hiddenFiles: t("chooser.hiddenFiles"),
      newFolder: t("chooser.newFolder"),
      addToFavorites: t("chooser.addToFavorites"),
      removeFromFavorites: t("chooser.removeFromFavorites"),
      addThisFolderToFavorites: t("chooser.addThisFolderToFavorites"),
      removeThisFolderFromFavorites: t("chooser.removeThisFolderFromFavorites"),
      openFolder: t("chooser.openFolder"),
      choose: t("chooser.choose"),
      rename: t("chooser.rename"),
      newFolderItem: t("chooser.newFolderItem"),
      newFileItem: t("chooser.newFileItem"),
      refresh: t("chooser.refresh"),
      deleteItem: t("chooser.delete"),
      renameSelected: t("chooser.renameSelected"),
      fileName: t("chooser.fileName"),
      saveAsType: t("chooser.saveAsType"),
      filesOfType: t("chooser.filesOfType"),
      newName: t("chooser.newName"),
      newFileName: t("chooser.newFileName"),
      newFolderName: t("chooser.newFolderName"),
      chooseFolder: t("chooser.chooseFolder"),
      save: t("chooser.save"),
      open: t("chooser.open"),
      allFiles: t("chooser.allFiles"),
      newFolderButton: t("chooser.newFolderButton"),
      favorites: t("chooser.favorites"),
      recent: t("chooser.recent"),
      renameButton: t("chooser.renameButton"),
      cancel: t("chooser.cancel"),
      create: t("chooser.create"),
      keepIt: t("chooser.keepIt"),
      moveToTrash: t("chooser.moveToTrash"),
      replace: t("chooser.replace"),
      deleteNote: t("chooser.deleteNote"),
      renameHeading: t("chooser.renameHeading"),
      newFileIn: t("chooser.newFileIn"),
      newFolderIn: t("chooser.newFolderIn"),
      deleteConfirmBefore: t("chooser.deleteConfirmBefore"),
      deleteConfirmAfter: t("chooser.deleteConfirmAfter"),
      overwriteAfter: t("chooser.overwriteAfter"),
      /**
       * ⛔ **Excludes the ACTIVE document, and that is the whole distinction.**
       * Saving over the file this very tab already owns is an ordinary re-save;
       * the hazard is saving onto a path a DIFFERENT tab holds, after which two
       * tabs own one path and the next save from either destroys the other's
       * work. Returns null when there is nothing to say, so the prompt is
       * unchanged in the common case.
       */
      openElsewhereNote: async (path: string) => {
        /**
         * ⛔⛔ **RESOLVED, not lexical — this half was blind to symlinks.**
         * `samePath` compares spellings, so a drawing open as
         * `.../real/plans/site.amdr` produced **no warning at all** when another
         * tab saved onto `.../link/plans/site.amdr` — the same file. Measured
         * 2026-09-10 with the real-path save as the control: that one warned and
         * the symlinked one did not.
         *
         * ⚠⚠ **The OPEN door already resolved and this one did not**, so one half
         * of a data-loss guard saw through links and the other half did not.
         * `sameFile` is the decision `openDrawingAt` uses, and a failed resolution
         * falls back to the lexical answer rather than to "different" — never
         * manufacturing the loss it exists to prevent.
         *
         * ⛔ Still excludes the ACTIVE document: saving over the file this very tab
         * owns is an ordinary re-save; the hazard is a path a DIFFERENT tab holds.
         */
        const others = documents().filter((d) => d.drawing.id !== activeDocumentId());
        const [target, ...canonicals] = await Promise.all([
          canonicalPath(path),
          ...others.map((d) =>
            d.drawing.filePath ? canonicalPath(d.drawing.filePath) : Promise.resolve(null),
          ),
        ]);
        return others.some((d, i) =>
          sameFile(d.drawing.filePath, canonicals[i] ?? null, path, target),
        )
          ? t("chooser.overwriteOpenElsewhere")
          : null;
      },
      /**
       * ⛔ Draft's one rule for a caught error: an ENGINE's exception becomes
       * `error.unexpected` and goes to the console; a host's string and Draft's
       * own `Error`s keep their words.
       */
      describeError: failureText,
      removeNamedFromFavorites: (path) => t("chooser.removeNamedFromFavorites", { path }),
      notAFolder: (path) => t("chooser.refuse.notAFolder", { path }),
      noSuchFileOrFolder: (path) => t("chooser.refuse.noSuchPath", { path }),
      noFileCalled: (name) => t("chooser.refuse.noFileCalled", { name }),
      nothingMatching: (format) => t("chooser.nothingMatching", { format }),
    }),
    [language],
  );

  /** ⚠ Same shape as `text` above, for the portable thumbnail. */
  const thumbnailText: ThumbnailText = useMemo(
    () => ({
      previewUnavailable: t("thumbnail.previewUnavailable"),
      noPreview: t("thumbnail.noPreview"),
      previousPage: t("thumbnail.previousPage"),
      nextPage: t("thumbnail.nextPage"),
      previewZoom: t("thumbnail.previewZoom"),
      fit: t("thumbnail.fit"),
      noNamedPreview: (label) => t("thumbnail.noNamedPreview", { label }),
    }),
    [language],
  );

  return (
    <FileChooser
      fs={fs}
      text={text}
      prefs={{
        workingFolder,
        favourites,
        onFavouritesChange: (next) => setDrafting({ favouriteFolders: next }),
        recent,
      }}
      /* ⚠ A COMPONENT, not data — the chooser gives it room and learns nothing
         about §18. `VersionPreview` fetches its own summary and stays silent for
         anything that is not a drawing with history.

         ⚠⚠ **The HOST composes both halves here**, which is why neither had to
         change: `ChooserThumbnail` is the portable shell (loading, cancelling,
         zoom, pager, and the four states) and knows nothing about drawings;
         `drawingThumbnail` knows what a drawing looks like and nothing about
         React. The Editor wires its own pair the same way in `App.tsx`, and
         `FileChooser` still only knows it has a slot to fill. */
      preview={(path) => (
        <>
          <ChooserThumbnail
            path={path}
            render={drawingThumbnail}
            label={t("chooser.kind.drawing")}
            text={thumbnailText}
          />
          <VersionPreview path={path} />
        </>
      )}
    />
  );
}
