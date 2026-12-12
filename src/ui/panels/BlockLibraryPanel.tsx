import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { amdrRead, listDir } from "../../ipc/commands";
import { applyImportedBlock, importDrawingAsBlock } from "../../io/blockImport";
import { isSymbolFile, type BlockLibrary } from "../../engine/scene/blockLibrary";
import { preselectBlock } from "../../commands/block/blockCommands";
import { registry } from "../../commands/registry";
import { BlockThumbnail } from "../BlockThumbnail";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import type { BlockDefinition } from "../../engine/scene/block";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";

/**
 * One block library, as a panel (spec.md §7.5a).
 *
 * **A library is a FOLDER**, so this panel is a directory listing with pictures:
 * every drawing in the folder is a symbol, and clicking one places it. There is
 * no library "contents" to keep in sync, which is the whole reason the folder is
 * the model — a drafter who drops a new door in expects to see it, and the
 * honest way to promise that is to read the folder on open.
 *
 * ⚠⚠ **Clicking INSERTS AS A BLOCK, not as an xref**, and that is §7.5a's
 * central distinction. An xref keeps its geometry in the other file and reloads
 * from it; a library symbol is COPIED in and stops depending on where it came
 * from. A library that attached would make every drawing depend on a folder that
 * may not exist on the next machine.
 *
 * ⚠ The thumbnails are the Blocks panel's, unchanged — `BlockThumbnail` takes a
 * `BlockDefinition`, and a symbol read from a file IS one. The two surfaces
 * cannot come to draw the same door differently.
 */

/** What the panel knows about one file in the folder. */
interface Symbol {
  path: string;
  name: string;
  /**
   * Read lazily: `null` while loading, a definition once read, or the REASON it
   * could not be.
   *
   * ⚠⚠ **The reason, not a boolean.** This was `false`, so a row that failed
   * said only "Could not read column.amdr" — and the actual problem, *"file is
   * not a database"*, was already in hand and thrown away. Found by driving the
   * real app: I had to CLICK the row to learn why it had failed, which is the
   * one thing a drafter looking at a broken row should not have to do.
   */
  definition: BlockDefinition | null | { failed: string };
}

export function BlockLibraryPanel({
  library,
  drawing,
  session,
}: {
  library: BlockLibrary;
  drawing: Drawing;
  session: CommandSession;
}) {
  // ⚠ dockview mounts this outside App's tree — see `readersResolveKeys`.
  useLanguage();
  const [symbols, setSymbols] = useState<Symbol[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /**
   * ⚠ The panel BACKGROUND answers a right-click, not only a row. Every panel
   * here has had to learn this separately — `panelMenu.test.ts` matches
   * `onContextMenu` anywhere in the file, so a row handler alone satisfied it
   * while the space below the last row gave nothing.
   */
  const menu = usePanelMenu();

  useEffect(() => {
    /**
     * ⚠⚠ **CANCELLED on unmount and on a folder change**, because this reads
     * one file per symbol and a drafter clicking down the activity bar would
     * otherwise have three folders' worth of reads racing to set the same state
     * — with the slowest winning. The flag is checked after every await.
     */
    let live = true;
    setSymbols(null);
    setProblem(null);

    void (async () => {
      let entries;
      try {
        entries = await listDir(library.folder);
      } catch {
        if (live) setProblem(t("libraryPanel.unreadable", { folder: library.folder }));
        return;
      }
      if (!live) return;

      const files = entries
        .filter((e) => !e.isDir && !e.hidden && isSymbolFile(e.name))
        .sort((a, b) => a.name.localeCompare(b.name));
      setSymbols(files.map((f) => ({ path: f.path, name: f.name, definition: null })));

      // Read them one at a time rather than all at once: a folder of two hundred
      // symbols would otherwise open two hundred file handles to draw pictures
      // nobody has scrolled to yet, and the first row would arrive no sooner.
      for (const f of files) {
        const got = await importDrawingAsBlock({ path: f.path, read: amdrRead });
        if (!live) return;
        setSymbols((prev) =>
          (prev ?? []).map((s) =>
            s.path === f.path
              ? { ...s, definition: "failed" in got ? { failed: got.failed } : got.definition }
              : s,
          ),
        );
      }
    })();

    return () => {
      live = false;
    };
  }, [library.folder]);

  /**
   * Place a symbol: import it, then let INSERT ask for the point.
   *
   * ⚠ The same shape the Blocks panel uses — the panel CHOOSES and the command
   * PLACES (§3.4). Only a command can ask for a point, and only with the live
   * preview that makes placement judgeable.
   */
  const insert = async (s: Symbol) => {
    const got = await importDrawingAsBlock({ path: s.path, read: amdrRead });
    if ("failed" in got) {
      /**
       * ⚠⚠ WRAPPED IN A KEYED SENTENCE, not echoed raw. `got.failed` is a
       * deserializer's exception message on the bad-content path — English by
       * nature, and nothing anyone can translate. `echoInventory` caught this
       * as an unkeyed echo and it was right twice over: the sentence AROUND the
       * problem is the drafter's, and it is what names the file they clicked.
       */
      session.echo(t("libraryPanel.couldNotRead", { name: s.name, problem: got.failed }), "error");
      return;
    }
    const { id, existed } = applyImportedBlock(drawing, got);
    // ⚠ Said out loud. §7.5a's rule is that the existing definition wins, and a
    // drafter who clicked a library door and got their own would otherwise have
    // no way to know why it looked wrong.
    if (existed) {
      session.echo(t("libraryPanel.echo.alreadyDefined", { name: got.definition.name }));
    }
    const def = registry.get("block.insert");
    if (!def) return;
    preselectBlock(id);
    void session.run(def); // void-safe: session.run — see sessionRunNeverRejects.test.ts
  };

  const withMenu = (body: React.ReactNode) => (
    <div className="views-panel" onContextMenu={menu.open}>
      {body}
      <PanelMenu
        anchor={menu.anchor}
        onClose={menu.close}
        items={panelLevelItems(session, "blocklibrary")}
      />
    </div>
  );

  if (problem) return withMenu(<div className="palette-empty">{problem}</div>);
  if (symbols && !symbols.length) {
    return withMenu(<div className="palette-empty">{t("libraryPanel.empty")}</div>);
  }

  return withMenu(
    (symbols ?? []).map((s) => (
        <div className="views-row" key={s.path}>
          <button
            type="button"
            className="views-restore has-thumb"
            title={
              s.definition && "failed" in s.definition
                ? t("libraryPanel.couldNotRead", { name: s.name, problem: s.definition.failed })
                : t("libraryPanel.tip.insert", { name: s.name })
            }
            onClick={() => void insert(s)}
          >
            {/*
              ⚠ Three states, told apart. `null` is still reading — an empty box
              rather than a wrong picture; `false` could not be read, and gets the
              dashed placeholder `BlockThumbnail` already draws for a definition
              with no geometry, which is the honest shape for "nothing to show".
            */}
            {s.definition && !("failed" in s.definition) ? (
              <BlockThumbnail definition={s.definition} lookup={() => undefined} />
            ) : (
              <span className="block-thumb" aria-hidden="true" />
            )}
            <span className="views-text">
              <span className="views-name">{s.name.replace(/\.[^.]+$/, "")}</span>
              {/*
                ⚠ The row says WHY, not just that. "Could not read X" sends a
                drafter nowhere; "file is not a database" tells them they have
                pointed at something that is not a drawing — which is the actual
                mistake, and the one they can fix.
              */}
              <span className="views-detail">
                {s.definition && "failed" in s.definition
                  ? t("libraryPanel.couldNotRead", { name: s.name, problem: s.definition.failed })
                  : library.name}
              </span>
            </span>
          </button>
        </div>
      )),
  );
}
