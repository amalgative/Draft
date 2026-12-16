import { t, tPlural } from "../../i18n/t";
import { failureText } from "../../failureText";
import { useLanguage } from "../../i18n/useLanguage";
import { useEffect, useState, type DragEvent } from "react";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { registry } from "../../commands/registry";
import { BlockThumbnail } from "../BlockThumbnail";
import { isNested, xrefPrefix, type XrefSource } from "../../engine/scene/xref";
import { pathExtension, REFERENCE_EXTENSIONS } from "../../commands/file/openFormats";
import {
  clearPreselectedXrefAction,
  detachXref,
  preselectXrefAction,
  reloadAll,
  reloadXref,
  xrefs,
} from "../../commands/xref/xrefCommands";
import { carriesFiles, droppedFrom, resolveDroppedPath } from "../fileDrop";
import { historyFor } from "../../engine/commands/historyFor";
import { RemoveIcon } from "../icons";
import { actionItem, commandItem, PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { PanelToolbar } from "./PanelToolbar";

/**
 * The Xrefs panel (spec.md §7.5, §11.4).
 *
 * §11.4's inventory says what it is for in one line — "attached references,
 * their paths and their reload state" — and the PATH is the half a command line
 * cannot carry well: it is long, it is the thing that goes wrong, and a drafter
 * chasing a broken reference wants to read it rather than ask for it.
 *
 * **Clicking a row RELOADS**, which is the one action §7.5 specifies for a
 * reference that already exists. It goes through `reloadXref` — the same
 * function the command calls — so the panel cannot grow its own idea of what a
 * reload does, and the sentence a drafter gets is identical either way.
 *
 * **There is no delete button here, and that is deliberate.** An xref is a block
 * definition (§7.4), so ERASE takes the reference and PURGE takes the definition
 * — with the refusals a drafter already knows. A ✕ here would be a third
 * spelling of two commands that exist, and it would have to reproduce PURGE's
 * "still in use" rule or quietly break it. The Blocks panel next door already
 * carries that button, against the same definitions.
 */
export function XrefsPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  /**
   * ⚠ Subscribes this panel to the language — dockview mounts it outside App's
   * React tree, so it would keep its last render after a switch.
   */
  useLanguage();
  const [, bump] = useState(0);
  useEffect(() => drawing.subscribe(() => bump((n) => n + 1)), [drawing]);
  const [busy, setBusy] = useState<string | null>(null);
  /** §11.4's right-click. `target` is null for the container menu. */
  const menu = usePanelMenu();
  const [target, setTarget] = useState<string | null>(null);

  /**
   * Reload one reference — the same call the row's own button makes.
   *
   * ⚠ Hoisted out of the button so the menu and the button are ONE path. A menu
   * item that reimplemented the busy flag would be a second way to reload, and
   * the two would disagree the first time one of them learned something.
   */
  const reloadOne = (d: (typeof all)[number]) => {
    setBusy(d.id);
    /**
     * ⚠⚠ **`.finally` CLEARED THE SPINNER AND SAID NOTHING.** On a rejection the
     * `.then` is skipped, so `busy` returned to null and **no message reached
     * the drafter** — a reload that failed looked exactly like a reload that
     * found nothing to change. The UI recovered and the news did not.
     *
     * ⚠ Honest about which kind of fix this is: **no rejection could be
     * constructed.** Every I/O await in the chain is guarded — `resolveFile`
     * catches both of its awaits and returns `{ failed }`, and `loadXref` only
     * awaits that. What is exposed is `applyXref`, which is SYNCHRONOUS drawing
     * mutation inside an async function, and this callback itself. So this was
     * unguarded by luck rather than demonstrably broken, and the catch is here
     * because nothing in the chain PROMISES not to throw — unlike
     * `ensureShippedTemplates`, whose "never throws" is documented and earned.
     */
    void reloadXref(drawing, d)
      .then((said) => session.echo(said.message, said.ok ? "info" : "error"))
      .catch((err) => session.echo(t("xref.echo.reloadFailed", { error: failureText(err) }), "error"))
      .finally(() => setBusy(null));
  };

  const all = xrefs(drawing);
  const usage = drawing.blockUsage();

  /**
   * ⚠⚠ **Rendered by BOTH branches, and it was not at first.** The empty state
   * returns early, so the footer lived only in the populated panel — missing at
   * exactly the moment it is the only thing that can help. An Xrefs panel with
   * no rows is precisely when a drafter wants Attach, and the empty text was
   * still naming the XREF command instead of offering it. Found by opening the
   * panel and looking, not by a test.
   */
  /**
   * ⚠ Attach and Overlay are the same command with a different preselected
   * VERB (§3.4 applied to one), which is why both reach `xref.manage`. Clip
   * needs a reference picked in the drawing, so it greys itself through its own
   * availability predicate rather than being left out.
   */
  const toolbar = (
    <PanelToolbar
      session={session}
      items={[
        { command: "xref.manage", before: () => preselectXrefAction("Attach", { browse: true }) },
        { command: "xref.xclip", separatorBefore: true },
      ]}
    />
  );

  const footer = (
    <div
      style={{
        marginTop: "auto",
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 6px",
        borderTop: "1px solid var(--border)",
      }}
    >
        {/*
          ⚠ `+ Attach` was here. It is in the toolbar above now — two controls
          for one command in one panel is the clutter the toolbar removes.
        */}
      <span
        style={{
          color: "var(--text-dim)",
          fontSize: 11,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {t("xrefsPanel.tip.rightClick")}
      </span>
    </div>
  );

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
      (REFERENCE_EXTENSIONS as readonly string[]).includes(pathExtension(f.file.name)),
    );
    if (!match) {
      session.echo(
        t("xrefsPanel.drop.unsupported", { extensions: REFERENCE_EXTENSIONS.join(", ") }),
        "error",
      );
      return;
    }
    const def = registry.get("xref.manage");
    if (!def) return;
    resolveDroppedPath(match)
      .then((path) => {
        preselectXrefAction("Attach", { path });
        return session.run(def).finally(() => clearPreselectedXrefAction());
      })
      .catch((err) => session.echo(failureText(err), "error"));
  };

  const dropStyle = dragOver
    ? { outline: "1px dashed var(--accent, #8b5cf6)", outlineOffset: -2 }
    : undefined;

  if (!all.length) {
    return (
      <div
        className="views-panel"
        data-drop-target="xrefs"
        style={dropStyle}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        onContextMenu={menu.open}
      >
        {toolbar}
        <div className="palette-empty">
          {/* ⚠ XREF is a TYPED command — canonical. Only the sentence translates. */}
          {t("xrefsPanel.empty.before")} <code>XREF</code> {t("xrefsPanel.empty.after")}
        </div>
        {footer}
        <PanelMenu
          anchor={menu.anchor}
          onClose={menu.close}
          items={panelLevelItems(session, "xrefs")}
        />
      </div>
    );
  }

  return (
    <div
      className="views-panel"
      data-drop-target="xrefs"
      style={dropStyle}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      // ⚠ On the CONTAINER as well as the rows, so a right-click on the empty
      // space below the list still answers. "Reload all" is a panel-level
      // action and has nowhere else to live.
      onContextMenu={(e) => {
        setTarget(null);
        menu.open(e);
      }}
    >
      {toolbar}
      {all.map((d) => {
        const s = d.source!;
        const nested = isNested(s);
        const used = usage.get(d.id) ?? 0;
        return (
          <div
            className="views-row"
            key={d.id}
            onContextMenu={(e) => {
              setTarget(d.id);
              menu.open(e);
            }}
          >
            <button
              type="button"
              className="views-restore has-thumb"
              // A nested reference cannot be reloaded on its own: its geometry
              // belongs to the parent's resolution, and reloading the parent is
              // what refreshes it. The tooltip names the parent rather than
              // saying no, which is §11.5's rule for a refusal.
              disabled={nested || busy !== null}
              title={
                nested
                  ? t("xref.tip.cameThrough", { via: xrefPrefix(s.via[s.via.length - 1]) })
                  : t("xref.tip.reload", { name: d.name, path: s.path })
              }
              onClick={() => reloadOne(d)}
            >
              {/*
                The same component the Blocks panel uses, because an xref IS a
                block definition (§7.5) — one picture, and the two panels cannot
                drift apart. An UNRESOLVED reference has no entities, so it draws
                the dashed placeholder, which is the honest answer.
              */}
              <BlockThumbnail definition={d} lookup={(id) => drawing.block(id)} />
              <span className="views-text">
                <span className="views-name">
                  {nested ? "↳ " : ""}
                  {d.name}
                </span>
                <span className="views-detail">{describeXref(s, used, d.entities.length)}</span>
                <span className="views-detail">{s.path}</span>
              </span>
            </button>
            {/*
              ⚠⚠ DETACH — the "delete" §7.5 never had. XREF's keywords were
              Attach, Overlay, Reload and List, so a drafter who attached the
              wrong drawing had to erase every insertion by hand and then find
              PURGE, which refuses a definition while any reference stands.
              ⚠ A NESTED reference is disabled with the reason rather than
              absent: its geometry belongs to its parent's resolution, and
              detaching it here would be undone by that parent's next reload.
            */}
            <button
              type="button"
              className="views-delete"
              aria-label={t("xrefsPanel.aria.detach", { name: d.name })}
              disabled={nested || busy !== null}
              title={
                nested
                  ? t("xref.tip.cameThrough", { via: xrefPrefix(s.via[s.via.length - 1]) })
                  : t("xrefsPanel.tip.detach", { name: d.name })
              }
              onClick={() => {
                const why = detachXref(drawing, d, historyFor(drawing));
                if (why) session.echo(why, "error");
                else session.echo(t("xref.echo.detached", { name: d.name }));
              }}
            >
              <RemoveIcon />
            </button>
            <button
              type="button"
              className="views-delete"
              aria-label={t("xref.tip.commandsFor", { name: d.name })}
              title={t("xrefsPanel.tip.openXref")}
              onClick={() => {
                const def = registry.get("xref.manage");
                if (def) void session.run(def);
              }}
            >
              ⋯
            </button>
          </div>
        );
      })}
      {(() => {
        const d = all.find((x) => x.id === target);
        const nested = d ? isNested(d.source!) : false;
        return (
          <PanelMenu
            anchor={menu.anchor}
            onClose={menu.close}
            items={[
              ...(d
                ? [
                    actionItem(
                      t("xrefsPanel.action.reload", { name: d.name }),
                      "the row's own button calls the same `reloadOne`; XREF Reload asks " +
                        t("xref.tip.whichReference"),
                      () => {
                        reloadOne(d);
                        menu.close();
                      },
                      // ⚠ A nested reference cannot be reloaded alone — its
                      // geometry belongs to the parent's resolution. Disabled
                      // here for the same reason the button is.
                      { disabled: nested || busy !== null },
                    ),
                    commandItem(session, "xref.xclip", {
                  label: t("xrefsPanel.action.clip", { name: d.name }),
                }),
                  ]
                : []),
              actionItem(
                t("xrefsPanel.action.reloadAll"),
                "a sweep over every direct reference rather than one command's " +
                  "argument — `reloadAll` is the function XREF's own Reload-all path calls",
                () => {
                  setBusy("*");
                  // ⚠ Same silent failure as `reloadOne` above, and fixed the
                  // same way — a sweep that threw cleared its own spinner and
                  // told the drafter nothing. Both sites, one change: fixing one
                  // would leave the next reader assuming the other was fine.
                  void reloadAll(drawing)
                    .then((said) => said.forEach((r) => session.echo(r.message, r.ok ? "info" : "error")))
                    .catch((err) => session.echo(t("xref.echo.reloadFailed", { error: failureText(err) }), "error"))
                    .finally(() => setBusy(null));
                  menu.close();
                },
                { separatorBefore: d !== undefined, disabled: busy !== null },
              ),
              commandItem(session, "xref.manage", { separatorBefore: true }),
            ]}
          />
        );
      })()}

      {footer}
    </div>
  );
}


/**
 * The line under the name: what kind, where it stands, and how much of it there is.
 *
 * The STATUS only when it is not "loaded", because "loaded" is the state every
 * healthy row is in and a word repeated down the whole panel says nothing. "Not
 * placed" is separate from it and means something else again: the file was read
 * and nothing in the drawing points at it yet.
 */
export function describeXref(s: XrefSource, used: number, objects: number): string {
  /**
   * ⚠⚠ **A guess that stays LABELLED is a different thing from a guess that is
   * announced once and thereafter indistinguishable.** §7f: a DWG's own
   * reference flag contradicts its own pathname, so `mode` is defaulted on that
   * path — and the import echo is read by whoever is at the screen, while this
   * is read by whoever inherits the drawing in six months.
   */
  const kind = s.modeDefaulted
    ? t("xref.mode.overlayAssumed")
    : s.mode === "attach"
      ? t("xref.mode.attach")
      : t("xref.mode.overlay");
  const state = s.status === "loaded" ? "" : ` · ${s.status}`;
  const refs = used === 0 ? t("xref.use.notPlaced") : tPlural("blocks.use.refs", used);
  return `${kind}${state} · ${refs} · ${tPlural("blocks.use.objects", objects)}`;
}
