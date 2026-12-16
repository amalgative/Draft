import { t, tPlural } from "../../i18n/t";
import { failureText } from "../../failureText";
import { useLanguage } from "../../i18n/useLanguage";
import { useEffect, useState, type DragEvent } from "react";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { registry } from "../../commands/registry";
import type { UnderlayEntity } from "../../engine/scene/entity";
import type { PdfSheetOpen } from "../../io/pdfImport";
import { isImageUnderlayPath, UNDERLAY_EXTENSIONS } from "../../io/imageUnderlay";
import { pathExtension } from "../../commands/file/openFormats";
import {
  preselectUnderlayAttach,
  underlayForget,
  underlaySheetReader,
  underlaysIn,
} from "../../commands/xref/underlayCommands";
import { carriesFiles, droppedFrom, resolveDroppedPath } from "../fileDrop";
import { PanelToolbar } from "./PanelToolbar";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";

/**
 * The Underlays panel (spec.md §7.5b, §11.4).
 *
 * ⚠⚠ **THIS EXISTS BECAUSE A BROKEN UNDERLAY HAD NOWHERE TO BE SEEN.** §7.5b
 * says an underlay "clips, detaches and reloads exactly as an xref does", and
 * §7.5 has a panel — every reference, its path and its state. An underlay whose
 * PDF moves draws §7.5b's placeholder frame correctly and **nothing anywhere
 * names the path that broke or says why**, so the drafter's only signal is an
 * empty rectangle. That gap, not a missing DETACH verb, is what §7.5 parity
 * actually meant: ERASE already removes an underlay completely.
 *
 * ## ⚠⚠ Every row ASKS, and nothing is stored
 *
 * `UnderlaySource` carries a path and a page and **no status**, deliberately —
 * a stored one is a fact about the world frozen into a document, and the only
 * writer of the old `"unresolved"` was a handful of tests. So the state on each
 * row is **derived at render time by asking the reader**, which is the one place
 * the derive ruling has a real cost.
 *
 * ⚠ **The cost is stated rather than discovered as a stall.** Probing is:
 *
 * - **asynchronous** — the rows paint immediately with their paths and fill in
 *   their state as answers arrive, so the panel is never blocked on I/O;
 * - **sequential** — one page at a time, so opening a drawing with twenty
 *   underlays does not start twenty file reads at once;
 * - **cached by the host** — `openSheetOrReason` holds one promise per
 *   `path page`, so a second visit to this panel, and any page already painted
 *   on canvas, answers instantly and reads nothing.
 *
 * ⚠ It also means **opening this panel is what loads pdf.js** on a drawing whose
 * underlays have not been looked at. That is the honest price of not lying about
 * a stale status, and it is paid only by a drafter who asked to see this list.
 *
 * ## ⚠ Three states, not two
 *
 * §7.5's vocabulary is `loaded | unresolved`, and **an underlay's failure modes
 * do not fit it**: this build has no page reader, that file will not read, and
 * that page is not in the document — the last carrying the page COUNT, which is
 * the only actionable half. Flattening them into "unresolved" would throw the
 * count away. The row states ARE `PdfSheetOpen`, the reader's own union, rather
 * than a second vocabulary that would drift from it.
 */

/**
 * A row's state: the reader's answer, or `undefined` while it is still being
 * read.
 *
 * ⚠⚠ **`undefined` IS the checking state, and there is deliberately no value
 * that spells it.** There was one — the string `"checking"` — and recording it
 * is what broke the sweep: the effect below is keyed on *the first row with no
 * answer yet*, so writing a marker into that row **changed the effect's own
 * dependency**, React ran the cleanup, `cancelled` went true, and the answer was
 * thrown away when it arrived. Every row sat at "Checking…" forever. With a
 * single underlay it was not a race — it was certain.
 *
 * ⚠ **The state was already redundant**: the render defaulted a missing entry to
 * `"checking"` anyway, so the write bought nothing and cost the answer. Making
 * the union `PdfSheetOpen | undefined` means `states[k] = "checking"` no longer
 * compiles — the defect cannot be reintroduced rather than merely being absent.
 */
export type RowState = PdfSheetOpen | undefined;

/**
 * The row the sweep works on next: the first with no answer yet.
 *
 * ⚠ Exported so the invariant above can be stated as a test. The property that
 * matters is that **only an answer advances this** — anything else written into
 * `states` advances it too, and that is precisely the bug.
 */
export const nextUnchecked = (
  keys: string[],
  states: Record<string, PdfSheetOpen>,
): string | undefined => keys.find((k) => states[k] === undefined);

const rowKey = (e: UnderlayEntity): string => `${e.source.path} ${e.source.page}`;

/** The file's own name — the path in full is on the row's third line. */
function baseName(path: string): string {
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1] || path;
}

/**
 * What a row SAYS about its file.
 *
 * ⚠ Exported for `underlaysPanel.test.ts`, on `ViewsPanel`'s model: the halves
 * of a panel worth asserting are what a row says and what a row does, and both
 * can be reached without a DOM. **The claim under test is that the three failure
 * causes stay three** — flattening them into §7.5's "unresolved" would throw
 * away the page count, which is the only actionable half.
 */
export function stateMessage(state: RowState): string {
  if (state === undefined) return t("underlaysPanel.state.checking");
  if (state.ok) return t("underlaysPanel.state.ok");
  if (state.reason === "no-reader") return t("underlaysPanel.state.noReader");
  if (state.reason === "no-such-page")
    return t("underlaysPanel.state.noSuchPage", {
      pages: tPlural("underlay.count.pages", state.pages),
    });
  return t("underlaysPanel.state.unreadable");
}

function selectedMessage(e: UnderlayEntity): string {
  const file = baseName(e.source.path);
  return isImageUnderlayPath(e.source.path)
    ? t("underlaysPanel.echo.selectedImage", { file })
    : t("underlaysPanel.echo.selected", { file, page: e.source.page });
}

export function UnderlaysPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  // ⚠ Subscribes this panel to the language — dockview mounts it outside App's
  // tree, so it does not re-render with the rest when the language changes.
  useLanguage();
  /**
   * ⚠⚠ **Without this the panel NEVER UPDATES.** It renders `underlaysIn` once
   * and nothing re-runs it, so attaching an underlay left the row list saying
   * "No underlays attached." while the page was visibly painting on the canvas
   * two inches away — **observed in the running app, not in any test**, because
   * every test here calls `underlaysIn` directly and it was always correct.
   *
   * ⚠ `XrefsPanel` and `ViewsPanel` both carry these two lines. I built this
   * panel against the Xrefs panel's SHAPE — its toolbar, its rows, its menu —
   * and missed the subscription, which sits above all of that and looks like
   * bookkeeping. **Copying a shape does not copy the property that makes it
   * work**, which is the same way a `…Message` helper name was missed earlier.
   */
  const [, bump] = useState(0);
  useEffect(() => drawing.subscribe(() => bump((n) => n + 1)), [drawing]);
  // ⚠ Without this the panel's background falls THROUGH to the webview, and a
  // drafter right-clicking it gets back/forward/stop/reload — reported as a
  // defect once already, which is why `panelMenu.test.ts` checks every panel.
  const menu = usePanelMenu();
  const all = underlaysIn(drawing);
  const [states, setStates] = useState<Record<string, PdfSheetOpen>>({});

  // ⚠ One row at a time. `nextToCheck` is the first row with no answer yet, so
  // each resolution promotes the next — which is what makes the sweep
  // sequential without a queue.
  const nextToCheck = nextUnchecked(all.map(rowKey), states);

  useEffect(() => {
    if (nextToCheck === undefined) return;
    const entity = all.find((e) => rowKey(e) === nextToCheck);
    if (!entity) return;
    const read = underlaySheetReader();
    if (!read) {
      setStates((s) => ({ ...s, [nextToCheck]: { ok: false, reason: "no-reader" } }));
      return;
    }
    // ⚠⚠ `cancelled` guards UNMOUNT, and nothing else may be allowed to trip
    // it. This comment previously defended it as "not defensive decoration" —
    // and it was the line above it, marking the row as being checked, that made
    // this cleanup run on every probe and discard every answer. A rationale
    // arguing for a mechanism is not evidence the mechanism is sound.
    let cancelled = false;
    void read(entity.source)
      .then((r) => {
        if (!cancelled) setStates((s) => ({ ...s, [nextToCheck]: r }));
      })
      .catch(() => {
        // ⚠ A throw is `unreadable`, not a crash. Nothing in the chain PROMISES
        // not to throw, and a panel that fell over would take the dock with it.
        if (!cancelled)
          setStates((s) => ({ ...s, [nextToCheck]: { ok: false, reason: "unreadable" } }));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextToCheck]);

  const [dragOver, setDragOver] = useState(false);

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!carriesFiles(e.dataTransfer?.types)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    setDragOver(true);
  };

  const onDragLeave = () => setDragOver(false);

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!carriesFiles(e.dataTransfer?.types)) return;
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const files = droppedFrom(e.dataTransfer);
    const match = files.find((f) =>
      (UNDERLAY_EXTENSIONS as readonly string[]).includes(pathExtension(f.file.name)),
    );
    if (!match) {
      session.echo(t("underlaysPanel.drop.unsupported", { extensions: UNDERLAY_EXTENSIONS.join(", ") }), "error");
      return;
    }
    const def = registry.get("underlay.attach");
    if (!def) return;
    const errorMessage = (err: unknown): string => failureText(err);
    resolveDroppedPath(match)
      .then((path) => {
        preselectUnderlayAttach({ path });
        return session.run(def).finally(() => preselectUnderlayAttach(null));
      })
      .catch((err) => session.echo(errorMessage(err), "error"));
  };

  const toolbar = (
    <PanelToolbar
      session={session}
      items={[
        { command: "underlay.attach", before: () => preselectUnderlayAttach({ browse: true }) },
        { command: "underlay.extract" },
      ]}
    />
  );

  const dropStyle = dragOver
    ? { outline: "1px dashed var(--accent, #8b5cf6)", outlineOffset: -2 }
    : undefined;

  if (all.length === 0) {
    // ⚠ The toolbar is rendered by BOTH branches. An empty panel is exactly when
    // a drafter wants Attach, and the Xrefs panel's own comment records having
    // shipped its footer only in the populated branch — missing at the moment it
    // was the only thing that could help.
    return (
      <div
        className="views-panel"
        data-drop-target="underlays"
        style={dropStyle}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        onContextMenu={menu.open}
      >
        {toolbar}
        <div className="palette-empty">{t("underlaysPanel.empty")}</div>
        <PanelMenu
          anchor={menu.anchor}
          onClose={menu.close}
          items={panelLevelItems(session, "underlays")}
        />
      </div>
    );
  }

  return (
    // ⚠ The POPULATED background answers too, not just the empty state's — the
    // empty one is gone by the time a drafter has underlays to right-click.
    <div
      className="views-panel"
      data-drop-target="underlays"
      style={dropStyle}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onContextMenu={menu.open}
    >
      {toolbar}
      <PanelMenu
        anchor={menu.anchor}
        onClose={menu.close}
        items={panelLevelItems(session, "underlays")}
      />
      {all.map((e) => {
        const state: RowState = states[rowKey(e)];
        const broken = state !== undefined && !state.ok;
        return (
          <div className="views-row" key={e.id}>
            <button
              type="button"
              className="views-restore"
              title={t("underlaysPanel.tip.select", { file: e.source.path })}
              // ⚠ Clicking SELECTS rather than reloads. §7.5's row reloads
              // because a reference's content IS the drawing; an underlay is
              // paint already on screen, and what a drafter wants from a list of
              // them is to find the one they mean — which is selection.
              onClick={() => {
                drawing.setSelection([e.id]);
                session.echo(selectedMessage(e));
              }}
            >
              <span className="views-text">
                <span className="views-name">
                  {isImageUnderlayPath(e.source.path)
                    ? baseName(e.source.path)
                    : t("underlaysPanel.row.name", {
                        file: baseName(e.source.path),
                        page: e.source.page,
                      })}
                </span>
                <span
                  className="views-detail"
                  style={broken ? { color: "var(--danger)" } : undefined}
                >
                  {stateMessage(state)}
                </span>
                <span className="views-detail">{e.source.path}</span>
              </span>
            </button>
            {/*
              ⚠ RECHECK, not "reload". There is nothing to reload INTO the
              drawing — the paint lives in the other file — so what this offers is
              asking the question again after the drafter has put the file back.
              It drops this row's answer and the effect above re-probes.
            */}
            <button
              type="button"
              className="views-delete"
              aria-label={t("underlaysPanel.aria.recheck", { file: e.source.path })}
              title={t("underlaysPanel.tip.recheck")}
              onClick={() => {
                // ⚠⚠ THE HOST'S CACHE FIRST, and without this the button is a
                // lie. `openSheetOrReason` caches on the RESULT — deliberately,
                // so a missing file is not re-read on every repaint — so a
                // recheck that only cleared this row would ask again and be
                // handed the same remembered refusal about a file the drafter
                // has just put back.
                //
                // ⚠ It drops the cached RASTER too, so the canvas repaints. A
                // row saying "reads normally" beside a frame that is still empty
                // is worse than saying nothing.
                underlayForget()?.(e.source);
                setStates((s) => {
                  const next = { ...s };
                  delete next[rowKey(e)];
                  return next;
                });
              }}
            >
              &#8635;
            </button>
          </div>
        );
      })}
    </div>
  );
}
