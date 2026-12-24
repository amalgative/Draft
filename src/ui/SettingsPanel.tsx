import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useModalFocus } from "./common/modalFocus";
import { LicensePanel } from "../licensing/ui/LicensePanel";
import { UpdatesSettings } from "../updater/ui/UpdatesSettings";
import { draftHost } from "../licensing/draftHost";
import { useSettingsStore } from "../state/settingsStore";
import { read, write } from "./settings/settingPath";
import { Select } from "./common/Select";
import { Segmented } from "./common/Segmented";
import type { StringKey } from "../i18n/catalog";
import {
  ALL_SETTING_ROWS,
  SETTINGS_TREE,
  type SettingAction,
  type SettingRow,
} from "./settings/settingsSchema";
import { SnapDiagram } from "./settings/SnapDiagram";
import { CustomPaperSizesEditor } from "./settings/CustomPaperSizesEditor";
import { LanguagePackManager } from "./settings/LanguagePackManager";
import { CamToolsEditor } from "./settings/CamToolsEditor";
import { ViewportColorsEditor } from "./settings/ViewportColorsEditor";
import { DimStyleEditor } from "./settings/DimStyleEditor";
import { t, tPlural } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import { registry } from "../commands/registry";
import { dispatchUiCommand } from "./dialogFirst";
import { bus } from "../ipc/bus";
import { hasTauri } from "../ipc/commands";
import { syncDefaultDrawingUnits } from "../state/documents";
import { effectiveLanguage, ensureLanguageLoaded } from "../i18n/localeMeta";
import type { CommandSession } from "../commands/session";
import { readPluginFolder } from "../plugins/pluginHost";
import { summarizePluginScan, type PluginDiagnosticsSummary } from "../plugins/pluginDiagnostics";
import { pluginApprovals, revokePlugin, type PluginApproval } from "../plugins/pluginConsent";

function SubSurface({ surface }: { surface: string | undefined }) {
  if (surface === "license") return <LicensePanel host={draftHost} />;
  if (surface === "updates") return <UpdatesSettings downloadUrl={draftHost.downloadUrl} />;
  if (surface === "paperSizes") return <CustomPaperSizesEditor />;
  if (surface === "languagePacks") return <LanguagePackManager />;
  if (surface === "camTools") return <CamToolsEditor />;
  if (surface === "viewportColors") return <ViewportColorsEditor />;
  if (surface === "dimStyles") return <DimStyleEditor />;
  return null;
}

/**
 * MODELLED ON amalgative_editor (`src/ui/SettingsPanel.tsx`) — NOT forked.
 *
 * The shell is the editor's: a modal with a vertical group rail, a strip of
 * sub-tabs and a `modal-foot`, using the `modal-*`, `tabbar-v`, `subtabbar` and
 * `frow` classes that were already in Draft's `tokens.css` byte-identically. The
 * CONTENT is not: the editor's is 1,400 lines of hand-written JSX over its own
 * settings, and Draft's is generated from a table over Draft's. Recorded in
 * ⛔ `SHARED_UI.md` §1 — an unfounded citation. The document had no §1 and did
 * not exist until 2026-08-29; what exists now is a generated INDEX with no such
 * section. The DIVERGENCE described above is real and measured; only its
 * supposed record was not. See `theme/tokens.css`'s Toggle block.
 *
 * The Settings surface (spec.md §11.1).
 *
 * **A MODAL rather than a §11.4 panel**, which is the editor's shape and is also
 * the one Draft's own code already argues for: `categories.ts` puts the
 * `settings` namespace in `APP_NAMESPACES` because those commands are "about the
 * APPLICATION rather than about the drawing", and every §11.4 panel is about the
 * drawing. A two-level nav does not fit a 300px dock either. It is the first
 * modal in Draft — the `modal-*` classes have been in `tokens.css` since the
 * design system was forked from the editor, unused until now.
 *
 * **The content is GENERATED from `settingsSchema.ts`**, which is the one
 * deliberate departure from the file it is modelled on: that one writes 1,400
 * lines of JSX, and Draft is table-driven everywhere else because a table can be
 * checked. `settingsSchema.test.ts` asserts every row names a real command, edits
 * a field that exists, uses a control matching that field's TYPE, and — for a
 * choice — offers the current value among its options.
 *
 * **Nothing here is the only way in.** Every row shows the command that does the
 * same thing, which is what keeps this on the right side of §0.1's "no dual
 * command-line/dialog forms": one store, one implementation, two views.
 */

/** Title-case a lowercase enum value for display, leaving hyphens readable. */
const pretty = (v: string): string =>
  v.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

/**
 * The theme's current value for a CSS variable, for controls that must SHOW a
 * default they do not own.
 *
 * ⚠ Read at render rather than captured once: the swatch has to follow a
 * light/dark switch, and a value cached at module load would not.
 */
function cssVarValue(name: string, fallback: string): string {
  if (typeof getComputedStyle === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function Row({ row }: { row: SettingRow }) {
  const drafting = useSettingsStore((s) => s.drafting);
  const setDrafting = useSettingsStore((s) => s.setDrafting);
  /**
   * ⚠⚠ **A row can belong to the DRAWING rather than to the application.**
   *
   * `units` is serialised into every `.amdr` file and `drafting` is not — so a
   * units row edits the open drawing, and closing it takes the change with it.
   * **~200 rows here are preferences, which is why the units hints say in the
   * drafter's own words that these three are not.**
   *
   * ⚠ Both slices are subscribed unconditionally rather than behind the branch:
   * a hook called conditionally is a hook that changes order between renders,
   * and `units` is a small object.
   */
  const units = useSettingsStore((s) => s.units);
  const setUnits = useSettingsStore((s) => s.setUnits);
  const inUnits = row.slice === "units";
  const value = read(inUnits ? units : drafting, row.key);
  const [pluginDiag, setPluginDiag] = useState<PluginDiagnosticsSummary | null>(null);
  const [scanningPlugins, setScanningPlugins] = useState(false);
  const [approvedPlugins, setApprovedPlugins] = useState<readonly PluginApproval[]>(() =>
    row.key === "pluginFolder" ? pluginApprovals() : [],
  );
  /** The reason this build refuses the row, or null — see `webRefusalKey`. */
  const refusedHere = row.webRefusalKey && !hasTauri() ? row.webRefusalKey : null;
  /**
   * ⚠ **And it EMITS, because the commands do.**
   *
   * Every drafting toggle command ends with `bus.emit("theme:changed")`, which is
   * the repaint signal — and this panel wrote the store without it. The 2D pane
   * never noticed, because it depends on the whole drafting object through React;
   * the 3D pane reads the store imperatively inside its scene effect and repaints
   * on that event, so a setting changed HERE reached the store and not the
   * picture. Found while giving the 3D grid its own switch.
   *
   * **A panel is a VIEW of a command (§11.4), and that has to include what the
   * command does afterwards** — not only the store write it makes.
   */
  const set = (raw: unknown) => {
    // ⚠ fix/106: a numeric choice's option is its digits; the store holds the number.
    const v = row.control.kind === "choice" && row.control.numeric ? Number(raw) : raw;
    // ⚠ The same `write` for both, because a dotted key means the same thing in
    // either slice — one path syntax rather than a second one per store.
    if (inUnits) setUnits(write(units, row.key, v) as Partial<typeof units>);
    else {
      setDrafting(write(drafting, row.key, v));
      if (row.key === "language") {
        void ensureLanguageLoaded(effectiveLanguage(String(v))).catch(() => {});
        syncDefaultDrawingUnits();
      } else if (row.key === "defaultUnitSystem") {
        syncDefaultDrawingUnits();
      }
    }
    bus.emit("theme:changed", undefined);
  };

  /**
   * ⚠⚠ A segmented row is a `<div>`, every other row a `<label>`. A click on a
   * label's TEXT is re-dispatched to its first labelable descendant — for a
   * segmented control that is the FIRST SEGMENT, so clicking "Dock" would have
   * docked the ribbon at the top. A dropdown or a switch has one control, where
   * that re-dispatch is the point.
   */
  const segmented = row.control.kind === "choice" && row.control.segmented === true;
  const RowTag = segmented ? "div" : "label";

  return (
    <RowTag className="frow">
      {/*
        A COLUMN, because `.hint` sets only a colour — it is a `<p>` everywhere
        else it is used, and as a `<span>` it stayed on the label's line, so the
        first render read "Show the grid GRID§2.3's lattice. F7." with the
        command jammed against the sentence after it.
      */}
      <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
        <span>
          {row.labelKey ? t(row.labelKey) : row.label}
          {/*
            The COMMAND, beside every label. Not decoration: §0.1 strikes "no
            dual command-line/dialog forms", and what makes this a view rather
            than a second form is that the command owns the setting and this
            says so. It is also how a drafter learns the command exists.
          */}
          <span className="menu-chord">
            {row.command}
          </span>
        </span>
        {/*
          ⚠ A row the web build refuses says WHY in place of what it does — the
          hint describes a feature this build will not run (`webRefusalKey`).
        */}
        <span className="hint">
          {refusedHere ? t(refusedHere) : row.hintKey ? t(row.hintKey) : row.hint}
        </span>
      </span>

      {/*
        ⚠ The picture sits between the words and the control, not after the
        toggle, because it explains the LABEL. Twelve of these stack down the
        Object snap tab and each one teaches the marker the canvas will draw.
      */}
      {row.diagram && <SnapDiagram kind={row.diagram} />}

      {row.control.kind === "toggle" && (
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => set(e.target.checked)}
        />
      )}

      {row.control.kind === "number" && (
        <input
          type="number"
          value={Number(value)}
          min={row.control.min}
          max={row.control.max}
          step={row.control.step ?? "any"}
          onChange={(e) => {
            const n = Number(e.target.value);
            // Refuse NaN and out-of-range rather than writing them: a blank
            // field parses to NaN, and one NaN in `gridSpacing` is a drawing
            // that will not paint.
            if (!Number.isFinite(n)) return;
            const c = row.control as { min: number; max: number };
            set(Math.max(c.min, Math.min(c.max, n)));
          }}
        />
      )}

      {row.control.kind === "text" && (
        <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <input
              type="text"
              value={String(value)}
              disabled={refusedHere !== null}
              spellCheck={false}
              // Written through on every keystroke like every other control here,
              // which is what makes the "No Cancel" rule honest: the command line
              // behind the modal restyles as it is typed, so the drafter is judging
              // the thing rather than a description of it.
              onChange={(e) => set(e.target.value)}
              style={{ minWidth: 200 }}
            />
            {row.key === "pluginFolder" && (
              <button
                type="button"
                className="btn"
                data-testid="settings-plugins-scan"
                disabled={scanningPlugins}
                style={{ whiteSpace: "nowrap", flexShrink: 0 }}
                onClick={() => {
                  setScanningPlugins(true);
                  const folder = String(value);
                  void readPluginFolder(folder)
                    .then((reading) => {
                      setPluginDiag(summarizePluginScan(folder, reading.found, reading.problem));
                      setApprovedPlugins(pluginApprovals());
                    })
                    .finally(() => setScanningPlugins(false));
                }}
              >
                {t("settings.plugins.scan")}
              </button>
            )}
          </span>
          {row.key === "pluginFolder" && pluginDiag && (
            <span
              data-testid="settings-plugins-diagnostics"
              className="hint"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {pluginDiag.problem
                ? t("settings.plugins.scanProblem", { problem: pluginDiag.problem })
                : t("settings.plugins.scanSummary", {
                    total: String(pluginDiag.totalFound),
                    accepted: String(pluginDiag.acceptedCount),
                    pending: String(pluginDiag.pendingCount),
                    rejected: String(pluginDiag.rejectedCount),
                  })}
            </span>
          )}
          {row.key === "pluginFolder" && approvedPlugins.length > 0 && (
            <div
              data-testid="settings-plugins-approved-list"
              style={{ display: "flex", flexDirection: "column", gap: 3, width: "100%", maxWidth: 320 }}
            >
              <span className="hint">
                {t("settings.plugins.approvedHeading", { count: String(approvedPlugins.length) })}
              </span>
              {approvedPlugins.map((ap) => (
                <div
                  key={ap.pluginId}
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11 }}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {ap.pluginId}
                  </span>
                  <button
                    type="button"
                    className="btn"
                    data-testid={`settings-plugins-revoke-${ap.pluginId}`}
                    onClick={() => {
                      revokePlugin(ap.pluginId);
                      setApprovedPlugins(pluginApprovals());
                    }}
                  >
                    {t("settings.plugins.revoke")}
                  </button>
                </div>
              ))}
            </div>
          )}
        </span>
      )}

      {row.control.kind === "color" && (
        /*
          ⚠ A swatch AND a way back, because "" is a real value here and a bare
          `<input type="color">` cannot express it — the control has no empty
          state and would report `#000000` for "unset", quietly pinning the
          marker to black the first time the modal rendered.
        */
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <input
            type="color"
            /*
              ⚠⚠ The SCREEN READER's copy of the label, and it was the one copy
              left unkeyed — the visible label two lines up resolves `labelKey`,
              this one read `row.label`. So the swatch announced *Marker color*
              to a French drafter reading *Couleur du repère*: not a fallback, a
              DIFFERENT LANGUAGE from the text beside it.

              ⚠ An `aria-label` renders. It is not metadata.
            */
            aria-label={row.labelKey ? t(row.labelKey) : row.label}
            value={String(value) || cssVarValue(row.control.themeVar, row.control.themeFallback)}
            onChange={(e) => set(e.target.value)}
            style={{ width: 38, height: 24, padding: 0, background: "none", border: "none" }}
          />
          <button
            type="button"
            className="btn"
            disabled={!String(value)}
            title={t("settings.color.followTheme")}
            onClick={() => set("")}
          >
            {String(value) ? t("settings.color.reset") : t("settings.color.theme")}
          </button>
        </span>
      )}

      {row.control.kind === "choice" && segmented && (
        <Segmented
          ariaLabel={row.labelKey ? t(row.labelKey) : row.label}
          // ⚠ The same fallback as the dropdown below: a stored value no option
          // matches lights the FIRST, which is what the app falls back to.
          value={
            row.control.options.includes(String(value))
              ? String(value)
              : row.control.options[0]!
          }
          onChange={(v) => set(v)}
          options={row.control.options.map((o, i) => {
            const c = row.control as { optionKeys?: readonly StringKey[]; labels?: readonly string[] };
            return {
              value: o,
              label: c.optionKeys?.[i] ? t(c.optionKeys[i]!) : (c.labels?.[i] ?? pretty(o)),
            };
          })}
        />
      )}

      {row.control.kind === "choice" && !segmented && (
        <Select
          /**
           * ⚠⚠ **The value SHOWN falls back to the first option when the stored
           * one is not offered**, and this was driven rather than reasoned: a
           * language withdrawn after being chosen left the app running in
           * English while this control read *"Select…"* — an empty state on a
           * setting that very much had a value.
           *
           * ⚠ The first option is the default by construction for every choice
           * in this schema, and it is what the app falls back to, so this shows
           * WHAT IS IN USE rather than what is recorded. The stored value is
           * deliberately not rewritten — see `effectiveLanguage`.
           */
          value={
            row.control.options.includes(String(value))
              ? String(value)
              : row.control.options[0]
          }
          onChange={(v) => set(v)}
          options={row.control.options.map((o, i) => ({
            value: o,
            // ⚠ An explicit label wins; `pretty()` is the fallback for values that
            // are already words. A tag like `en-GB` is not one.
            /**
             * ⚠⚠ **`optionKeys` FIRST, and resolved HERE rather than in the
             * schema.** `SETTINGS_TREE` is a module-level constant, so a `t()`
             * evaluated inside it would freeze in the language the app booted
             * in — the same reason `labelKey` and `hintKey` resolve at render.
             *
             * ⚠ `labels` remains for the language chooser, whose ENDONYMS are
             * the same word in every language and so are safe to freeze.
             *
             * ⚠⚠ `pretty(o)` is the last resort and shows the STORED TOKEN.
             * `noPrettyChoice.test.ts` keeps every choice off it.
             */
            label:
              row.control.kind === "choice"
                ? row.control.optionKeys?.[i]
                  ? t(row.control.optionKeys[i]!)
                  : (row.control.labels?.[i] ?? pretty(o))
                : pretty(o),
          }))}
        />
      )}
    </RowTag>
  );
}

/**
 * A setting that is a TABLE rather than a value: a button that opens its editor.
 *
 * It CLOSES the modal before running, and that is not tidiness — every one of
 * these commands prompts on the command line, which is behind the modal. A
 * button that left the modal up would put a prompt somewhere the drafter cannot
 * see or answer.
 */
function Action({
  action,
  session,
  onClose,
}: {
  action: SettingAction;
  session: CommandSession;
  onClose: () => void;
}) {
  const def = registry.resolve(action.command.toLowerCase());
  return (
    <label className="frow">
      <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
        <span>
          {action.labelKey ? t(action.labelKey) : action.label}
          <span className="menu-chord">
            {action.command}
          </span>
        </span>
        <span className="hint">{action.hintKey ? t(action.hintKey) : action.hint}</span>
      </span>
      <button
        type="button"
        className="btn"
        disabled={!def}
        onClick={() => {
          onClose();
          if (def) dispatchUiCommand(def.id, session);
        }}
      >
        {t("settings.action.open")}
      </button>
    </label>
  );
}

export function SettingsPanel({
  open,
  openGroup,
  onClose,
  session,
}: {
  open: boolean;
  /**
   * A group to jump to, with the moment it was asked for (spec.md §15's `DS`).
   *
   * The timestamp is the whole of why this is an object: opening on the SAME
   * group twice has to move the panel both times, and a bare string cannot say
   * "asked again".
   */
  openGroup?: { group: string; at: number };
  onClose: () => void;
  session: CommandSession;
}) {
  const [group, setGroup] = useState(SETTINGS_TREE[0].group);
  const [sub, setSub] = useState(SETTINGS_TREE[0].subs[0].sub);
  const [query, setQuery] = useState("");

  // Jump when asked, and CLEAR the search: a stale query would leave the group
  // showing a filtered handful of rows and look like the group was empty.
  useEffect(() => {
    if (!openGroup) return;
    const target = SETTINGS_TREE.find((g) => g.group === openGroup.group);
    if (!target) return;
    setGroup(target.group);
    setSub(target.subs[0].sub);
    setQuery("");
  }, [openGroup]);

  const groupDef = SETTINGS_TREE.find((g) => g.group === group) ?? SETTINGS_TREE[0];
  const subDef = groupDef.subs.find((s) => s.sub === sub) ?? groupDef.subs[0];

  /**
   * Search spans the WHOLE tree, not the current tab.
   *
   * That is the point of a search in a settings surface with thirty-odd rows
   * behind four groups: a drafter looking for "aperture" does not know it is
   * under Drafting ▸ Object snap, and a search that only looked in the tab they
   * happened to be on would answer "nothing" while the setting sat two clicks
   * away. Matches the label, the hint and the COMMAND, so typing `PDMODE` finds
   * the point style.
   */
  /**
   * ⚠⚠ **The index carries BOTH the translated text and the canonical, and
   * matching only the canonical was a LIVE defect in `en-GB`.**
   *
   * The row renders `row.labelKey ? t(row.labelKey) : row.label`; this searched
   * `r.label` alone. So a British drafter read a row labelled **"Centre"**,
   * typed *Centre*, and got nothing — while *Center*, a word not on the row,
   * found it. Two rows today (`Centre`, `Marker colour`); twenty-four in French.
   *
   * ⚠ Both forms, never just the translated one: **translating a searchable
   * string must WIDEN what is accepted, never narrow it.** That is the ruling
   * `searchTitles()` already applies to command titles, and this is the same
   * surface problem one panel over — a drafter who knows the English word, or
   * who read it in the docs, must still find the row.
   *
   * ⚠ `language` is in the dependency list because the memo would otherwise
   * hold results built in the previous language after a toggle.
   */
  const language = useLanguage();
  const hits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return ALL_SETTING_ROWS.filter((r) => {
      const shown = `${r.labelKey ? t(r.labelKey) : ""} ${r.hintKey ? t(r.hintKey) : ""}`;
      return `${shown} ${r.label} ${r.hint} ${r.command} ${r.key}`.toLowerCase().includes(q);
    });
  }, [query, language]);

  // ⚠ A modal for the keyboard too: focus in on open, Tab kept inside, focus back on close (`ui/common/modalFocus.ts`).
  const frameRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  useModalFocus(frameRef, { open });

  if (!open) return null;

  const selectGroup = (g: string) => {
    setGroup(g);
    const first = SETTINGS_TREE.find((x) => x.group === g)?.subs[0].sub;
    if (first) setSub(first);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={frameRef}
        className="modal modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-head">
          <strong id={titleId}>{t("settings.title")}</strong>
          <span className="spacer" />
          <input
            type="search"
            value={query}
            placeholder={t("settings.search.placeholder")}
            aria-label={t("settings.search.placeholder")}
            onChange={(e) => setQuery(e.target.value)}
            style={{ width: 200 }}
          />
        </header>

        <div className="modal-main">
          <nav className="tabbar-v">
            {SETTINGS_TREE.map((g) => (
              <button
                key={g.group}
                className={`tab${group === g.group && !hits ? " active" : ""}`}
                onClick={() => {
                  setQuery("");
                  selectGroup(g.group);
                }}
              >
                {g.groupKey ? t(g.groupKey) : g.group}
              </button>
            ))}
          </nav>

          <div className="modal-body settings-body">
            {hits ? (
              <section>
                {/*
                  ⚠⚠ **`tPlural`, never `hits.length === 1`.** This read
                  `setting{n === 1 ? "" : "s"}` until 2026-08-20, which is right
                  in English and wrong in French at ZERO — *"0 paramètre"*,
                  singular — and zero is the commonest count a search shows,
                  because it is what every mistyped query returns.

                  ⚠ The rule lives on the LANGUAGE (`locales.ts`), so a language
                  with more categories than two is a change there and not here.
                */}
                <p className="hint">{tPlural("settings.search.hits", hits.length, { query })}</p>
                {hits.map((r) => (
                  <Row key={r.key} row={r} />
                ))}
              </section>
            ) : (
              <>
                {groupDef.subs.length > 1 && (
                  <nav className="subtabbar" role="tablist" aria-label={t("settings.section.aria")}>
                    {groupDef.subs.map((s) => (
                      <button
                        key={s.sub}
                        role="tab"
                        aria-selected={sub === s.sub}
                        className={`subtab${sub === s.sub ? " active" : ""}`}
                        onClick={() => setSub(s.sub)}
                      >
                        {s.subKey ? t(s.subKey) : s.sub}
                      </button>
                    ))}
                  </nav>
                )}
                <section className={subDef.fieldWidth ? `settings-w-${subDef.fieldWidth}` : undefined}>
                  {subDef.note && (
                    <p className="hint">
                      {subDef.noteKey ? t(subDef.noteKey) : subDef.note}
                    </p>
                  )}
                  {/*
                    ⚠ `downloadUrl` comes from `draftHost`, which already owns
                    every URL this product publishes. The updater module is meant
                    to move to Editor and Manage unchanged (`updates.md` §11
                    phase 8), so a link written inside it would be Draft's
                    address travelling into two other applications.
                  */}
                  {subDef.rows.map((r) => (
                    <Row key={r.key} row={r} />
                  ))}
                  <SubSurface surface={subDef.surface} />
                  {(subDef.actions ?? []).map((a) => (
                    <Action key={a.command} action={a} session={session} onClose={onClose} />
                  ))}
                </section>
              </>
            )}
          </div>
        </div>

        <footer className="modal-foot">
          {/*
            No Cancel, and that is deliberate rather than an omission. Every
            control here writes THROUGH to the live setting the moment it
            changes — the same store the commands write — so the drawing behind
            the modal already reflects it. A Cancel would have to snapshot and
            restore forty fields, and a settings surface that silently reverted
            a change a drafter had already watched take effect is worse than
            none. UNDO does not cover settings either (§4.5 is the drawing's
            stack), so the way back is the same control, or the command.
          */}
          <span className="hint">{t("settings.applyNote")}</span>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            {t("settings.done")}
          </button>
        </footer>
      </div>
    </div>
  );
}
