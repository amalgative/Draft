import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { useEffect, useState } from "react";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import type { Drawing } from "../../engine/scene/drawing";
import type { NamedView } from "../../engine/scene/namedView";
import { MODEL_SPACE } from "../../engine/scene/layout";
import { PRESET_VIEWS, presetLabel, type PresetView } from "../../engine/render3d/views";
import { visualStyleLabel } from "../../engine/render3d/visualStyle";
import { restoreNamedView, saveCurrentNamedView } from "../../commands/view/viewPreset";
import type { CommandSession } from "../../commands/session";
import { fmtLen } from "../../commands/format";

/**
 * The Views panel (spec.md §16.4, §11.4).
 *
 * The third of §11.4's inventory to be built, and the cheapest: named views were
 * already a table on the drawing with a command that saves, restores, deletes
 * and renames them. What was missing was somewhere to SEE them — `VIEW ?` prints
 * a list that scrolls away, and a drafter who saved six views last week has no
 * way to remember what is in them.
 *
 * **Restoring goes through `restoreNamedView`, the same function `VIEW Restore`
 * calls.** §11.4's rule is that nothing a panel does is reachable only by
 * clicking, and this satisfies it the way that matters: one path, so the space
 * check, the UCS, the visual-style rebuild and the honest "only its window
 * applies" report cannot differ between the two ways in. A panel that
 * reimplemented those four steps would pass the letter of the rule and drop one
 * of them.
 *
 * **It reads the Drawing directly and re-renders on its notification**, like the
 * Layers panel: views are few and change rarely, so a mirrored copy would only
 * be a second thing to keep in step.
 */
export function ViewsPanel({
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
  /** §11.4's right-click — the panel had none, so it fell through to the webview. */
  const menu = usePanelMenu();
  const [, bump] = useState(0);
  const [saving, setSaving] = useState(false);
  const [draftName, setDraftName] = useState("");
  useEffect(() => drawing.subscribe(() => bump((n) => n + 1)), [drawing]);

  const views = drawing.views.list();
  const spaceLabel = (space: string): string =>
    space === MODEL_SPACE
      ? t("viewsPanel.space.model")
      : (drawing.layout(space)?.name ?? t("viewsPanel.space.aLayout"));

  const commitSave = () => {
    const candidate = draftName.trim() || t("views.defaultName", { n: String(views.length + 1) });
    const ok = saveCurrentNamedView(drawing, candidate, (text, kind) => session.echo(text, kind));
    if (ok) {
      setSaving(false);
      setDraftName("");
      bump((n) => n + 1);
    }
  };

  const saveToolbar = (
    <div style={{ display: "flex", gap: 4, padding: "4px 6px", borderBottom: "1px solid var(--border)" }}>
      {!saving ? (
        <button
          type="button"
          className="btn"
          style={{ width: "100%" }}
          title={t("viewsPanel.tip.saveNew")}
          onClick={() => {
            setDraftName(t("views.defaultName", { n: String(views.length + 1) }));
            setSaving(true);
          }}
        >
          {t("viewsPanel.btn.saveNew")}
        </button>
      ) : (
        <form
          style={{ display: "flex", gap: 4, width: "100%" }}
          onSubmit={(e) => {
            e.preventDefault();
            commitSave();
          }}
        >
          <input
            type="text"
            value={draftName}
            aria-label={t("viewsPanel.aria.saveName")}
            placeholder={t("viewsPanel.placeholder.saveName")}
            autoFocus
            style={{ flex: 1, minWidth: 0 }}
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setSaving(false);
            }}
          />
          <button type="submit" className="btn btn-primary">
            {t("viewsPanel.btn.saveConfirm")}
          </button>
        </form>
      )}
    </div>
  );

  if (!views.length) {
    return (
      <div className="views-panel" onContextMenu={menu.open}>
        {saveToolbar}
        <div className="palette-empty">
          {t("viewsPanel.empty.before")} <code>VIEW Save</code> {t("viewsPanel.empty.after")}
        </div>
        <PanelMenu
          anchor={menu.anchor}
          onClose={menu.close}
          items={panelLevelItems(session, "views")}
        />
      </div>
    );
  }

  return (
    <div
      className="views-panel"
      // §16.4's named views — VIEW saves and restores, the presets are the standard six.
      onContextMenu={menu.open}
    >
      {saveToolbar}
      {views.map((v) => {
        // A view of another space is shown rather than hidden — a drafter
        // looking for the view they saved on a sheet should find it and be told
        // where it lives, not wonder whether they saved it at all.
        const elsewhere = v.space !== drawing.activeSpace;
        return (
          <div className="views-row" key={v.name}>
            <button
              type="button"
              className="views-restore"
              title={
                elsewhere
                  ? t("views.tip.otherSpace", { space: spaceLabel(v.space) })
                  : t("viewsPanel.tip.restore", { name: v.name })
              }
              onClick={() =>
                restoreNamedView(drawing, v, (text, kind) => session.echo(text, kind), spaceLabel)
              }
            >
              <span className="views-name">{v.name}</span>
              <span className="views-detail">{describe(v, spaceLabel)}</span>
            </button>
            <button
              type="button"
              className="views-delete"
              aria-label={t("viewsPanel.aria.update", { name: v.name })}
              title={t("viewsPanel.tip.update", { name: v.name })}
              onClick={() => {
                saveCurrentNamedView(drawing, v.name, (text, kind) => session.echo(text, kind));
                bump((n) => n + 1);
              }}
            >
              ↻
            </button>
            <button
              type="button"
              className="views-delete"
              aria-label={t("viewsPanel.aria.delete", { name: v.name })}
              title={t("viewsPanel.tip.delete", { name: v.name })}
              onClick={() => {
                drawing.views.remove(v.name);
                session.echo(t("viewsPanel.echo.deleted", { name: v.name }));
                bump((n) => n + 1);
              }}
            >
              ✕
            </button>
          </div>
        );
      })}
      <PanelMenu
        anchor={menu.anchor}
        onClose={menu.close}
        // ⚠ `view.preset` IS the VIEW command — it saves and restores named
        // views as well as offering the standard six. `"views"` is the PANEL's
        // id in `panels.ts`, not a command, and naming it here produced a dead
        // row that `panelMenu.test.ts` caught on its first run.
        // One item, and that is honest rather than thin: VIEW is what this
        // panel is a view of. Padding it with unrelated commands would make the
        // menu longer and no more useful.
        items={panelLevelItems(session, "views")}
      />
    </div>
  );
}

/**
 * What a view holds, in one line.
 *
 * The DIRECTION first, by preset name where it is one: "Top" tells a drafter
 * more than two angles in radians ever will, and most saved views are taken from
 * a preset because that is how a drafter gets to a usable angle at all. Same
 * rule `VIEW ?` follows, and deliberately the same phrasing — two descriptions
 * of one record that read differently is a small lie about what was saved.
 */
export function describe(v: NamedView, spaceLabel: (space: string) => string): string {
  const where = v.space === MODEL_SPACE ? "" : ` · ${spaceLabel(v.space)}`;
  return (
    `${directionOf(v)} · ${t("views.describe.high", { size: fmtLen(v.halfHeight * 2) })} · ` +
    `${visualStyleLabel(v.visualStyle)}${where}`
  );
}

function directionOf(v: NamedView): string {
  for (const key of Object.keys(PRESET_VIEWS) as PresetView[]) {
    const p = PRESET_VIEWS[key];
    if (Math.abs(p.azimuth - v.azimuth) < 1e-6 && Math.abs(p.elevation - v.elevation) < 1e-6) {
      return presetLabel(key);
    }
  }
  const deg = (r: number) => `${((r * 180) / Math.PI).toFixed(0)}°`;
  return `${deg(v.azimuth)}/${deg(v.elevation)}`;
}
