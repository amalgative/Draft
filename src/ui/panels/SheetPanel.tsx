import { useEffect, useMemo, useState } from "react";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { ViewportEntity } from "../../engine/scene/entity";
import type { Layer } from "../../engine/scene/layer";
import {
  allPaperNames,
  allPaperSizes,
  formatScale,
  isRectangularViewport,
  paperSizeIn,
  parseScale,
  scaleLabel,
  scaleOptions,
  scaleSystemOf,
  type PaperSize,
} from "../../engine/scene/layout";
import { overrideFor, vpFreezeState } from "../../engine/scene/vpOverride";
import { STANDARD_LINEWEIGHTS } from "../../engine/scene/linetype";
import { PRESET_VIEWS, presetLabel, type PresetView } from "../../engine/render3d/views";
import type { CommandSession } from "../../commands/session";
import { registry } from "../../commands/registry";
import { commandTitle } from "../../commands/commandTitle";
import { errorText } from "../../commands/errorText";
import { useSettingsStore } from "../../state/settingsStore";
import { Toggle } from "../common/Toggle";
import { Select } from "../common/Select";
import { ContextMenu } from "../SurfaceMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { toHex } from "./LayersPanel";
import { historyFor } from "../../engine/commands/historyFor";
import {
  BatchRenameLayoutsCommand,
  DuplicateLayoutCommand,
  ReorderLayoutCommand,
  SetLayoutPageSetupCommand,
} from "../../engine/commands/layoutCommands";
import {
  buildSheetIndexEntities,
  buildViewportTitleEntities,
  planBatchRenumber,
  SHEET_INDEX_GENERATED_BY,
  syncSheetIndexOnAllLayouts,
  vpTitleGeneratedBy,
} from "../../engine/scene/sheetOrganizer";
import { pageSetupAppliedMessage } from "../../commands/layout/pageSetupOutput";
import { setSpace } from "../../commands/layout/spaces";
import { bus } from "../../ipc/bus";
import { sheetMargins, sheetPenTable, sheetPlotSettings } from "../../engine/scene/plotPresets";
import { printableArea } from "../../engine/scene/viewportArrangement";
import { ArrangementIcon, arrangementIconGeometry } from "./arrangementIcon";
import { FoldButton, useFold } from "./foldSection";
import {
  marginsRefusal,
  noMargins,
  plotInkOf,
  plotsLineweights,
  PLOT_INKS,
  type PlotInk,
  type PlotMargins,
} from "../common/plotDialogModel";
import { PEN_TABLE_AS_DRAWN, PlotStyleTableControls } from "../common/PlotInkControls";
import { plotModelText } from "../plotModelText";
import { plotTextNow } from "../plotPreviewState";
import { TitleblockEditorModal } from "./TitleblockEditorModal";
import { RedlineReviewSection } from "./RedlineReviewSection";
import {
  applyTitleblockToAllLayouts,
  applyWatermarkToAllLayouts,
  buildTitleblockEntities,
  stampRevisionOnAllLayouts,
  TITLEBLOCK_GENERATED_BY,
  type TitleblockConfig,
} from "../../engine/scene/titleblockBuilder";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { makeBlockRefFields } from "../../engine/scene/block";
import { DEFAULT_APPEARANCE, type Entity } from "../../engine/scene/entity";
import {
  arrangementOf,
  CREATE_CHOICES,
  runForPanel,
  viewOf,
  viewportsOf,
  type CreateChoice,
} from "./sheetPanelModel";

/**
 * **The Sheet panel** — paper space's own surface (requested 2026-10-06):
 *
 * *A panel that pops up when a drafter is in paper space and lets them
 * create and modify the model-space windows/viewports that are viewable
 * on the paper space, with options to set up how that paper space
 * prints.*
 *
 * Three sections: the sheet's VIEWPORTS, the LAYER OVERRIDES of the one chosen
 * in the list, and the sheet's PRINT SETUP. ⚠ Each heading FOLDS its section
 * (fix/070, `foldSection.tsx`, as the Materials editor's do), because the panel
 * shares the ~160 px top dock group with Layers and the print setup sat below
 * one row per viewport and one per layer.
 *
 * ⚠⚠ **Every change is a registered command** (`sheetPanelModel.ts` says why):
 * the panel chooses the answers and `runGesture` types them. Undo, the version
 * log and the command line's history are the typed command's, unchanged.
 *
 * ⚠ **It opens by itself on a sheet and hides in model space** — that is the
 * shell's job (`sheetPanelAuto.ts`). Opened by hand in model space it says
 * where the sheets are, rather than showing an empty frame.
 *
 * ⚠ **The CHOSEN viewport is the drawing's selection**, both ways (requested:
 * choosing a viewport in the list selects it in the drawing, and the reverse). It is also
 * remembered here, because running a command can leave nothing selected and
 * the overrides grid should not vanish under the drafter's hand.
 */

/** The scale dropdown's way into the typed box. Not a ratio, so it cannot collide with one. */
const CUSTOM = "custom";
/** The create menu's resting value — not an option, so the trigger shows its placeholder. */
const CREATE_PROMPT = "";
/** A viewport looking from a named view's own angles — shown, not choosable. */
const OWN_VIEW = "own";
/** A sheet whose size is none of the stock papers — shown, not choosable. */
const OWN_PAPER = "own";
/** The preset row's "no preset of its own" — the drawing's default, or the built-in answers. */
const FROM_DEFAULT = "\u0000default";
/** The preset row's "this sheet's own settings" — shown, not choosable. */
const OWN_SETTINGS = "\u0000own";

const INK_LABEL: Record<PlotInk, StringKey> = {
  color: "sheetPanel.print.inkColor",
  gray: "sheetPanel.print.inkGray",
  mono: "sheetPanel.print.inkMono",
};

export function SheetPanel({ drawing, session }: { drawing: Drawing; session?: CommandSession }) {
  const [, bump] = useState(0);
  useEffect(() => drawing.subscribe(() => bump((n) => n + 1)), [drawing]);
  // dockview mounts this panel in its own React root, so a language switch has
  // to reach it here (see `LayersPanel`).
  const language = useLanguage();
  const customPaperSizes = useSettingsStore((s) => s.drafting.customPaperSizes);
  const paperNames = useMemo(() => allPaperNames(), [customPaperSizes]);
  /** The PLOT dialog's own words for the shared pen-table control. */
  const plotText = useMemo(() => plotTextNow(), [language]);
  /**
   * The three sections FOLD (fix/070): this panel shares the ~160 px top dock
   * group with Layers, and the print setup sat below one row per viewport and
   * one per LAYER. Kept per drafter in the settings, never in the drawing
   * (`foldSection.tsx`). ⚠ Called before the model-space return below — hooks.
   */
  const viewportsFold = useFold("collapsedSheetSections", "viewports");
  const layersFold = useFold("collapsedSheetSections", "layers");
  const printFold = useFold("collapsedSheetSections", "print");
  const sheetsFold = useFold("collapsedSheetSections", "sheets");

  const [chosenId, setChosenId] = useState<string | null>(null);
  const [custom, setCustom] = useState<{ id: string; text: string } | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [tbOpen, setTbOpen] = useState(false);
  const [renumPrefix, setRenumPrefix] = useState("A");
  const [renumStart, setRenumStart] = useState("101");
  const [batchRev, setBatchRev] = useState("R1");
  const [batchNote, setBatchNote] = useState("");
  const [batchWatermark, setBatchWatermark] = useState("");
  const [batchNotice, setBatchNotice] = useState<string | null>(null);

  const layout = drawing.layout(drawing.activeSpace);
  const viewports = layout ? viewportsOf(layout) : [];
  const selected = viewports.filter((v) => drawing.selected.has(v.id));
  const chosen = selected[0] ?? viewports.find((v) => v.id === chosenId) ?? null;

  // The drawing's selection is the source; remember the last viewport it named
  // so the grid survives a command that leaves nothing selected.
  const selectedId = selected[0]?.id ?? null;
  useEffect(() => {
    if (selectedId && selectedId !== chosenId) setChosenId(selectedId);
  }, [selectedId, chosenId]);

  const onMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY });
  };

  if (!layout) {
    return (
      <div className="sheet-panel" style={{ ...root, padding: 8 }} onContextMenu={onMenu}>
        <div style={muted}>{t("sheetPanel.notOnSheet", { layout: "LAYOUT" })}</div>
        {menu && session && (
          <ContextMenu x={menu.x} y={menu.y} items={panelLevelItems(session, "sheet")} onClose={() => setMenu(null)} />
        )}
      </div>
    );
  }

  /** Run `commandId` on these viewports with these answers. Nothing happens without a session. */
  const run = (commandId: string, answers: readonly string[], targets: readonly string[] | null) => {
    setRefused(null);
    if (!session) return;
    // ⚠ Caught rather than voided bare: `runGesture` awaits only `session.run`,
    // which never rejects, but the selection and the activation it touches
    // first are ordinary calls that could.
    runForPanel(drawing, session, commandId, answers, targets).catch((err: unknown) => {
      const def = registry.get(commandId);
      session.echo(
        t("session.echo.commandFailed", { command: def ? commandTitle(def) : commandId, error: errorText(err) }),
        "error",
      );
    });
  };

  const choose = (v: ViewportEntity) => {
    setChosenId(v.id);
    drawing.setSelection([v.id]);
  };

  const number = (v: ViewportEntity) => viewports.indexOf(v) + 1;
  const units = useSettingsStore.getState().units;
  const system = scaleSystemOf(units.baseUnit);

  const scaleChosen = (v: ViewportEntity, value: string) => {
    if (value === CUSTOM) {
      setCustom({ id: v.id, text: formatScale(v.scale) });
      return;
    }
    setCustom(null);
    const ratio = Number(value);
    if (ratio === v.scale) return;
    // ⚠ Typed as the RATIO's notation — every listed scale is 1:n or n:1, which
    // `formatScale` writes exactly and `parseScale` reads back to the same number.
    run("layout.vpscale", [formatScale(ratio)], [v.id]);
  };

  const customCommit = () => {
    if (!custom) return;
    const v = viewports.find((x) => x.id === custom.id);
    if (!v) return setCustom(null);
    const text = custom.text.trim();
    // ⚠ Checked HERE with VPSCALE's own parser before anything runs: a text
    // VPSCALE would refuse leaves the command waiting at its prompt for a
    // retype the drafter never sees from the panel.
    if (parseScale(text) === null) {
      setRefused(t("sheetPanel.refuse.scale", { text, examples: `1:48, 1/4"=1'-0"` }));
      return;
    }
    setCustom(null);
    run("layout.vpscale", [text], [v.id]);
  };

  const viewChoices = [
    { value: "plan", label: t("sheetPanel.view.plan") },
    ...(Object.keys(PRESET_VIEWS) as PresetView[]).map((k) => ({ value: k, label: presetLabel(k) })),
    ...drawing.views.list().map((nv) => ({ value: `named:${nv.name}`, label: nv.name })),
  ];

  // ── Print setup ───────────────────────────────────────────────────────
  const paperKey = stockPaperOf(layout.paper, units.baseUnit);
  const landscape = layout.paper.width >= layout.paper.height;
  const tables = drawing.plotStyleTableNames();
  // How this sheet plots, resolved the ONE way every surface resolves it
  // (`plotPresets.ts`): its own settings, else its preset, else the default.
  const effective = sheetPlotSettings(drawing, layout);
  // The table the sheet plots through when it names none: its preset's, else the drawing's default.
  const pens = sheetPenTable(drawing, layout);
  const defaultPreset = drawing.defaultPageSetup();
  /**
   * Put the sheet under a named preset, or under none (the drawing's default)
   * — through `SetLayoutPageSetupCommand`, the PLOT dialog's own "apply" step:
   * one undo step, one version-log row.
   *
   * ⚠⚠ **It RUNS `PAGESETUP Apply` now (fix/068, DRIVE 10-19 (d)).** The typed
   * door was added on 2026-10-06 and this note said the row was "typed as" it —
   * but the row went on executing the history command itself, so the one edit
   * the command line never heard of was this one: nothing was echoed. Ink,
   * lineweights and margins below are PAGESETUP Ink / Lineweights / Margins
   * (`pageSetupOutput.ts`), and now so is this.
   *
   * ⚠ **Two choices the typed command cannot express keep the direct edit**, and
   * say PAGESETUP Apply's own sentence through `cli:output`: going back to the
   * default on a drawing with NO named setups (Apply refuses there, yet the row
   * still has a sheet's own settings to clear), and a preset literally named
   * `None`, which the typed keyword would read as "no preset". And with no
   * session there is no command line to type into.
   * ⚠ Choosing a preset CLEARS the sheet's own settings — the rule
   * `Layout.settings` states: applying a named setup means issuing under it.
   */
  const applyPreset = (name: string | undefined) => {
    setRefused(null);
    const typable =
      drawing.pageSetups().length > 0 && (name === undefined || name.trim().toLowerCase() !== "none");
    if (session && typable) {
      run("layout.pagesetup", ["Apply", name ?? "None"], null);
      return;
    }
    historyFor(drawing).execute(new SetLayoutPageSetupCommand(drawing, layout.id, { name, settings: undefined }));
    bus.emit("cli:output", { text: pageSetupAppliedMessage(layout.name, name), kind: "info" });
  };

  const lockedCount = viewports.filter((v) => v.locked).length;
  return (
    <div className="sheet-panel" style={root} onContextMenu={onMenu}>
      <WorkspaceHeader
        title={layout.name}
        testId="sheet-workspace-header"
        metrics={[
          { label: t("sheetPanel.metric.paper"), value: paperKey ?? [layout.paper.width, layout.paper.height].join("×") },
          { label: t("sheetPanel.metric.viewports"), value: String(viewports.length) },
          { label: t("sheetPanel.metric.locked"), value: String(lockedCount), accent: lockedCount > 0 },
        ]}
        actions={
          session
            ? [
                {
                  label: t("sheetStudio.openStudio"),
                  onClick: () => bus.emit("pane:mode", { documentId: drawing.id, mode: "sheets" }),
                  testId: "sheet-panel-open-studio",
                },
                {
                  label: t("sheetPanel.action.printPreview"),
                  onClick: () => run("layout.plot", [], null),
                  primary: true,
                },
              ]
            : [
                {
                  label: t("sheetStudio.openStudio"),
                  onClick: () => bus.emit("pane:mode", { documentId: drawing.id, mode: "sheets" }),
                  testId: "sheet-panel-open-studio",
                },
              ]
        }
      />
      {/* ── Viewports ─────────────────────────────────────────────────── */}
      <section aria-label={t("sheetPanel.section.viewports")}>
        <div style={heading}>
          <FoldButton
            open={viewportsFold.open}
            name={t("sheetPanel.section.viewports")}
            onToggle={viewportsFold.toggle}
            style={headingFold}
          />
          {/*
            ⚠ The Add… menu sits BESIDE the fold button, never inside it, so
            choosing an arrangement cannot fold the section — and it stays
            reachable while the section is folded.
          */}
          {/*
            ⚠ The ICON rides in the option's `label`, which `ui/common`'s Select
            already takes as a node, rather than through a new icon slot there:
            Select.tsx is byte-identical with the sibling products' copies
            (`portableDrift.test.ts`), so a slot would put it in flight in three
            repositories for one menu. The cost is Select's type-ahead, which
            matches STRING labels only — on a ten-item list nine of whose
            items begin with T. The text stays the accessible name: the icon is
            `aria-hidden` and holds no text.
          */}
          <Select
            ariaLabel={t("sheetPanel.aria.create")}
            value={CREATE_PROMPT}
            placeholder={t("sheetPanel.create.placeholder")}
            options={(Object.keys(CREATE_CHOICES) as CreateChoice[]).map((k) => ({
              value: k,
              label: (
                <span className="sheet-create-option" data-choice={k}>
                  <ArrangementIcon
                    geometry={arrangementIconGeometry(
                      layout.paper,
                      printableArea(layout, sheetMargins(drawing, layout), units.baseUnit),
                      arrangementOf(k),
                    )}
                  />
                  <span>{t(CREATE_LABEL[k])}</span>
                </span>
              ),
            }))}
            onChange={(k) => run("layout.mview", CREATE_CHOICES[k as CreateChoice], null)}
          />
        </div>
        {viewportsFold.open && (
          <>
            {viewports.length === 0 ? (
              <div style={muted}>{t("sheetPanel.noViewports", { mview: "MVIEW" })}</div>
            ) : (
              <table style={table}>
                <thead>
                  <tr style={{ color: "var(--text-dim)", textAlign: "left" }}>
                    <th style={th}>{t("sheetPanel.col.viewport")}</th>
                    <th style={th}>{t("sheetPanel.col.scale")}</th>
                    <th style={{ ...th, width: 44 }}>{t("sheetPanel.col.locked")}</th>
                    <th style={{ ...th, width: 44 }}>{t("sheetPanel.col.on")}</th>
                  </tr>
                </thead>
                <tbody>
                  {viewports.map((v) => {
                    const n = number(v);
                    const isChosen = chosen?.id === v.id;
                    return (
                      <tr
                        key={v.id}
                        data-viewport={v.id}
                        aria-selected={isChosen}
                        onPointerDown={() => choose(v)}
                        style={{
                          background: isChosen ? "var(--bg-elev)" : "transparent",
                          outline: isChosen ? "1px solid var(--accent)" : undefined,
                          outlineOffset: -1,
                          color: v.on ? "var(--text)" : "var(--text-dim)",
                        }}
                      >
                        <td style={td}>
                          <button type="button" style={nameButton} onClick={() => choose(v)}>
                            {t("sheetPanel.viewportName", { n })}
                          </button>
                          {!isRectangularViewport(v) && <span style={tag}>{t("sheetPanel.tag.clipped")}</span>}
                        </td>
                        <td style={td}>
                          <div style={yields}>
                            <Select
                              ariaLabel={t("sheetPanel.aria.scaleOf", { n })}
                              title={formatScale(v.scale)}
                              value={String(v.scale)}
                              options={[
                                ...scaleOptions(v.scale, system).map((sc) => ({ value: String(sc), label: scaleLabel(sc) })),
                                { value: CUSTOM, label: t("sheetPanel.scale.custom") },
                              ]}
                              onChange={(value) => scaleChosen(v, value)}
                            />
                          </div>
                        </td>
                        <td style={td}>
                          <Toggle
                            label=""
                            inline
                            ariaLabel={t("sheetPanel.aria.lockedOf", { n })}
                            checked={v.locked}
                            // A single window's VPLOCK is a toggle, so it needs no answer.
                            onChange={() => run("layout.vplock", [], [v.id])}
                          />
                        </td>
                        <td style={td}>
                          <Toggle
                            label=""
                            inline
                            ariaLabel={t("sheetPanel.aria.onOf", { n })}
                            checked={v.on}
                            onChange={(on) => run("layout.mview", [on ? "ON" : "OFF"], [v.id])}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {custom && (
              <div style={row}>
                <label style={label} htmlFor="sheet-panel-custom-scale">
                  {t("sheetPanel.scale.customFor", {
                    n: number(viewports.find((x) => x.id === custom.id) ?? viewports[0]!),
                  })}
                </label>
                <input
                  id="sheet-panel-custom-scale"
                  aria-label={t("sheetPanel.aria.customScale")}
                  value={custom.text}
                  autoFocus
                  onChange={(e) => setCustom({ ...custom, text: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") customCommit();
                    if (e.key === "Escape") setCustom(null);
                  }}
                  style={input}
                />
              </div>
            )}
            {chosen && (
              <div style={{ ...row, flexWrap: "wrap" }}>
                <Select
                  ariaLabel={t("sheetPanel.aria.viewOf", { n: number(chosen) })}
                  value={viewValueOf(chosen)}
                  options={[
                    ...viewChoices,
                    ...(viewValueOf(chosen) === OWN_VIEW
                      ? [{ value: OWN_VIEW, label: t("sheetPanel.view.own"), disabled: true }]
                      : []),
                  ]}
                  onChange={(value) => {
                    if (value === OWN_VIEW || value === viewValueOf(chosen)) return;
                    // ⚠ VPVIEW takes a preset's KEY (`sw`), a named view's name, or `Plan`.
                    const answer = value === "plan" ? "Plan" : value.startsWith("named:") ? value.slice(6) : value;
                    run("layout.vpview", [answer], [chosen.id]);
                  }}
                />
                <button
                  type="button"
                  style={button}
                  title={t("sheetPanel.tip.clip", { vpclip: "VPCLIP" })}
                  // VPCLIP then waits for the drafter to pick the shape on the sheet.
                  onClick={() => run("layout.vpclip", ["Select"], [chosen.id])}
                >
                  {t("sheetPanel.action.clip")}
                </button>
                {!isRectangularViewport(chosen) && (
                  <button
                    type="button"
                    style={button}
                    onClick={() => run("layout.vpclip", ["Delete"], [chosen.id])}
                  >
                    {t("sheetPanel.action.unclip")}
                  </button>
                )}
                <button
                  type="button"
                  style={button}
                  onClick={() => {
                    const idx = number(chosen);
                    const gen = vpTitleGeneratedBy(chosen.id);
                    const prev = [...layout.space.all()].filter((e) => e.generatedBy === gen);
                    const next = buildViewportTitleEntities(
                      chosen,
                      idx,
                      t("sheetPanel.viewportName", { n: idx }),
                      formatScale(chosen.scale),
                      drawing.activeLayer,
                    );
                    historyFor(drawing).execute(
                      new ModifyEntitiesCommand(drawing, prev, next, t("sheetPanel.org.vpTitleAdded")),
                    );
                  }}
                >
                  {t("sheetPanel.org.addVpTitle")}
                </button>
                <button
                  type="button"
                  style={button}
                  aria-label={t("sheetPanel.aria.delete", { n: number(chosen) })}
                  onClick={() => run("modify.erase", [], [chosen.id])}
                >
                  {t("sheetPanel.action.delete")}
                </button>
              </div>
            )}
            {refused && (
              <div role="alert" style={alert}>
                {refused}
              </div>
            )}
          </>
        )}
      </section>

      {/* ── Layer overrides ───────────────────────────────────────────── */}
      <section aria-label={t("sheetPanel.section.layers")}>
        <div style={heading}>
          <FoldButton
            open={layersFold.open}
            name={
              chosen
                ? t("sheetPanel.section.layersOf", { n: number(chosen) })
                : t("sheetPanel.section.layers")
            }
            onToggle={layersFold.toggle}
            style={headingFold}
          />
          {chosen?.layerOverrides && (
            <button
              type="button"
              style={button}
              title={t("sheetPanel.tip.resetLayers", { vplayer: "VPLAYER Reset" })}
              onClick={() => run("layout.vplayer", ["Reset"], [chosen.id])}
            >
              {t("sheetPanel.action.resetLayers")}
            </button>
          )}
        </div>
        {layersFold.open &&
          (!chosen ? (
            <div style={muted}>{t("sheetPanel.chooseViewport")}</div>
          ) : (
            <OverrideGrid
              viewport={chosen}
              layers={drawing.layers()}
              vplayer={(answers) => run("layout.vplayer", answers, [chosen.id])}
            />
          ))}
      </section>

      {/* ── Print setup ───────────────────────────────────────────────── */}
      <section aria-label={t("sheetPanel.section.print")}>
        <div style={heading}>
          <FoldButton
            open={printFold.open}
            name={t("sheetPanel.section.printOf", { name: layout.name })}
            onToggle={printFold.toggle}
            style={headingFold}
          />
        </div>
        {printFold.open && (
          <>
            <div style={grid}>
              <span style={label}>{t("sheetPanel.print.paper")}</span>
              <Select
                ariaLabel={t("sheetPanel.print.paper")}
                value={paperKey ?? OWN_PAPER}
                options={[
                  ...paperNames.map((k) => ({ value: k, label: k })),
                  ...(paperKey ? [] : [{ value: OWN_PAPER, label: t("sheetPanel.print.ownPaper"), disabled: true }]),
                ]}
                onChange={(k) => {
                  if (k === OWN_PAPER || k === paperKey) return;
                  // PAGESETUP: the size, then the orientation — kept as it is.
                  run("layout.pagesetup", [k, landscape ? "Landscape" : "Portrait"], null);
                }}
              />
              <span style={label}>{t("sheetPanel.print.orientation")}</span>
              <Select
                ariaLabel={t("sheetPanel.print.orientation")}
                value={landscape ? "Landscape" : "Portrait"}
                options={[
                  { value: "Portrait", label: t("sheetPanel.print.portrait") },
                  { value: "Landscape", label: t("sheetPanel.print.landscape") },
                ]}
                onChange={(o) => {
                  if ((o === "Landscape") === landscape) return;
                  // PAGESETUP's first prompt takes the orientation as a keyword and keeps the size.
                  run("layout.pagesetup", [o], null);
                }}
              />
              <span style={label}>{t("sheetPanel.print.preset")}</span>
              <Select
                ariaLabel={t("sheetPanel.print.preset")}
                value={layout.settings ? OWN_SETTINGS : (layout.pageSetup ?? FROM_DEFAULT)}
                options={[
                  {
                    value: FROM_DEFAULT,
                    label: defaultPreset
                      ? t("sheetPanel.print.presetDefault", { name: defaultPreset.name })
                      : t("sheetPanel.print.presetBuiltin"),
                  },
                  ...drawing.pageSetups().map((s) => ({ value: s.name, label: s.name })),
                  ...(layout.settings ? [{ value: OWN_SETTINGS, label: t("sheetPanel.print.presetOwn"), disabled: true }] : []),
                ]}
                onChange={(v) => {
                  if (v === OWN_SETTINGS) return;
                  const name = v === FROM_DEFAULT ? undefined : v;
                  if (name === layout.pageSetup && !layout.settings) return;
                  applyPreset(name);
                }}
              />
              {/*
                Ink, lineweights and margins are PAGESETUP's own keywords
                (`pageSetupOutput.ts`), typed with the panel's answers — so they
                depart from the preset exactly as the command does
                (`sheetSettingsWith`), undo in one step and echo on the command line.
              */}
              <span style={label}>{t("sheetPanel.print.ink")}</span>
              <Select
                ariaLabel={t("sheetPanel.print.ink")}
                value={plotInkOf(effective.settings)}
                options={PLOT_INKS.map((ink) => ({ value: ink, label: t(INK_LABEL[ink]) }))}
                onChange={(ink) => {
                  if (ink === plotInkOf(effective.settings)) return;
                  run("layout.pagesetup", ["Ink", INK_KEYWORD[ink as PlotInk]], null);
                }}
              />
              <span style={label}>{t("sheetPanel.print.lineweights")}</span>
              <Toggle
                label=""
                inline
                ariaLabel={t("sheetPanel.aria.plotLineweights")}
                checked={plotsLineweights(effective.settings)}
                onChange={(on) => run("layout.pagesetup", ["Lineweights", on ? "On" : "Off"], null)}
              />
              <span style={label}>{t("sheetPanel.print.margins")}</span>
              <MarginsBox
                key={marginsKey(effective.settings.margins)}
                margins={effective.settings.margins}
                onCommit={(texts) => {
                  // ⚠ Checked HERE, with the command's own rules, before anything
                  // runs: a value PAGESETUP Margins refuses would leave it waiting at
                  // its prompt for a retype the drafter never sees from the panel.
                  const why = marginsTextRefusal(texts, layout.paper.width, layout.paper.height);
                  if (why) {
                    setRefused(why);
                    return false;
                  }
                  const answer = texts.every((s) => Number(s) === 0) ? "Off" : texts.join(",");
                  run("layout.pagesetup", ["Margins", answer], null);
                  return true;
                }}
              />
            </div>
            {/*
              The pen table through the SHARED control the PLOT dialog uses — three
              answers, two of them not tables: "Follow the drawing's default"
              (`undefined`, PLOTSTYLE Set Inherit) and "Plot as drawn"
              (`PEN_TABLE_AS_DRAWN`, PLOTSTYLE Set None).
            */}
            <div style={{ padding: "2px 8px" }}>
              <PlotStyleTableControls
                text={plotText}
                tables={tables}
                {...(layout.plotStyleTable !== undefined ? { selected: layout.plotStyleTable } : {})}
                {...(layout.plotStyleTable === undefined && pens.name ? { defaultTable: pens.name } : {})}
                onSelected={(name) => {
                  if (name === layout.plotStyleTable) return;
                  run(
                    "layout.plotstyle",
                    ["Set", name === undefined ? "Inherit" : name === PEN_TABLE_AS_DRAWN ? "None" : name],
                    null,
                  );
                }}
                command="PLOTSTYLE"
              />
            </div>
            <div style={row}>
              <button type="button" style={button} onClick={() => run("layout.plot", [], null)}>
                {t("sheetPanel.action.plot")}
              </button>
              <button type="button" style={button} onClick={() => setTbOpen(true)}>
                {t("titleblock.button")}
              </button>
            </div>
          </>
        )}
      </section>

      {/* ── Sheet Set Organizer ───────────────────────────────────────── */}
      <section aria-label={t("sheetPanel.org.section")} data-testid="sheet-organizer-section">
        <div style={heading}>
          <FoldButton
            open={sheetsFold.open}
            name={t("sheetPanel.org.section")}
            onToggle={sheetsFold.toggle}
            style={headingFold}
          />
          <button
            type="button"
            data-testid="sheet-sync-index-btn"
            style={button}
            onClick={() => {
              const res = syncSheetIndexOnAllLayouts(drawing);
              setBatchNotice(t("sheetPanel.org.indexSynced", { count: String(res.updatedLayouts) }));
            }}
          >
            {t("sheetPanel.org.syncIndex")}
          </button>
          <button
            type="button"
            style={button}
            onClick={() => {
              const prev = [...layout.space.all()].filter((e) => e.generatedBy === SHEET_INDEX_GENERATED_BY);
              const next = buildSheetIndexEntities(drawing.layouts(), layout.paper, drawing.activeLayer);
              historyFor(drawing).execute(
                new ModifyEntitiesCommand(drawing, prev, next, t("sheetPanel.org.indexInserted")),
              );
            }}
          >
            {t("sheetPanel.org.insertIndex")}
          </button>
        </div>
        {sheetsFold.open && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "4px 8px" }}>
            {drawing.layouts().map((l, idx, all) => {
              const active = l.id === layout.id;
              return (
                <div
                  key={l.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "2px 4px",
                    borderRadius: 3,
                    background: active ? "var(--bg-elev)" : "transparent",
                    outline: active ? "1px solid var(--accent)" : undefined,
                  }}
                >
                  <button
                    type="button"
                    style={{ ...nameButton, flex: 1, textAlign: "left" }}
                    onClick={() => setSpace(drawing, l.id)}
                  >
                    {l.name}
                  </button>
                  <button
                    type="button"
                    style={{ ...button, padding: "1px 5px" }}
                    aria-label={t("sheetPanel.org.moveUp")}
                    disabled={idx === 0}
                    onClick={() => {
                      historyFor(drawing).execute(new ReorderLayoutCommand(drawing, l.id, idx - 1));
                    }}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    style={{ ...button, padding: "1px 5px" }}
                    aria-label={t("sheetPanel.org.moveDown")}
                    disabled={idx === all.length - 1}
                    onClick={() => {
                      historyFor(drawing).execute(new ReorderLayoutCommand(drawing, l.id, idx + 1));
                    }}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    style={{ ...button, padding: "1px 5px" }}
                    onClick={() => {
                      let suffix = 2;
                      let candidate = `${l.name} (${suffix})`;
                      while (drawing.layoutByName(candidate)) {
                        suffix += 1;
                        candidate = `${l.name} (${suffix})`;
                      }
                      historyFor(drawing).execute(new DuplicateLayoutCommand(drawing, l.id, candidate));
                    }}
                  >
                    {t("sheetPanel.org.duplicate")}
                  </button>
                </div>
              );
            })}
            <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
              <input
                type="text"
                aria-label={t("sheetPanel.org.prefix")}
                value={renumPrefix}
                onChange={(e) => setRenumPrefix(e.target.value)}
                style={{ ...input, width: 42 }}
              />
              <input
                type="number"
                aria-label={t("sheetPanel.org.startNum")}
                value={renumStart}
                onChange={(e) => setRenumStart(e.target.value)}
                style={{ ...input, width: 58 }}
              />
              <button
                type="button"
                style={button}
                onClick={() => {
                  const entries = planBatchRenumber(drawing.layouts(), renumPrefix, Number(renumStart) || 1);
                  if (entries.length === 0) return;
                  historyFor(drawing).execute(new BatchRenameLayoutsCommand(drawing, entries));
                }}
              >
                {t("sheetPanel.org.renumber")}
              </button>
            </div>
            <div
              data-testid="sheet-batch-issue-row"
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 4,
                paddingTop: 6,
                borderTop: "1px solid var(--border)",
              }}
            >
              <div style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>
                {t("sheetPanel.batch.heading")}
              </div>
              <button
                type="button"
                data-testid="sheet-apply-tb-all-btn"
                style={button}
                onClick={() => {
                  const count = applyTitleblockToAllLayouts(
                    drawing,
                    {
                      layout: "right",
                      paperWidth: layout.paper.width,
                      paperHeight: layout.paper.height,
                      projectName: t("bim.spec.pdf.untitledProject"),
                      projectNumber: "A-001",
                      sheetNumber: layout.name,
                      sheetTitle: layout.name,
                      clientName: "",
                      scale: "1:100",
                      drawnBy: "",
                      issueDate: new Date().toISOString().slice(0, 10),
                    },
                    drawing.activeLayer,
                  );
                  setBatchNotice(t("sheetPanel.batch.tbApplied", { count: String(count) }));
                }}
              >
                {t("sheetPanel.batch.applyTbAll")}
              </button>
              <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                <input
                  type="text"
                  aria-label={t("sheetPanel.batch.revPlaceholder")}
                  placeholder={t("sheetPanel.batch.revPlaceholder")}
                  value={batchRev}
                  onChange={(e) => setBatchRev(e.target.value)}
                  style={{ ...input, width: 62 }}
                />
                <input
                  type="text"
                  aria-label={t("sheetPanel.batch.notePlaceholder")}
                  placeholder={t("sheetPanel.batch.notePlaceholder")}
                  value={batchNote}
                  onChange={(e) => setBatchNote(e.target.value)}
                  style={{ ...input, flex: 1, minWidth: 0 }}
                />
                <button
                  type="button"
                  data-testid="sheet-stamp-rev-all-btn"
                  style={button}
                  onClick={() => {
                    const count = stampRevisionOnAllLayouts(
                      drawing,
                      batchRev,
                      new Date().toISOString().slice(0, 10),
                      batchNote,
                      drawing.activeLayer,
                    );
                    setBatchNotice(t("sheetPanel.batch.revStamped", { count: String(count) }));
                  }}
                >
                  {t("sheetPanel.batch.stampAll")}
                </button>
              </div>
              <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                <input
                  type="text"
                  aria-label={t("sheetPanel.batch.watermarkPlaceholder")}
                  placeholder={t("sheetPanel.batch.watermarkPlaceholder")}
                  value={batchWatermark}
                  onChange={(e) => setBatchWatermark(e.target.value)}
                  style={{ ...input, flex: 1, minWidth: 0 }}
                />
                <button
                  type="button"
                  data-testid="sheet-batch-watermark-btn"
                  style={button}
                  onClick={() => {
                    const count = applyWatermarkToAllLayouts(drawing, batchWatermark, drawing.activeLayer);
                    setBatchNotice(
                      batchWatermark.trim()
                        ? t("sheetPanel.batch.watermarkApplied", { count: String(count) })
                        : t("sheetPanel.batch.watermarkCleared", { count: String(count) }),
                    );
                  }}
                >
                  {t("sheetPanel.batch.watermarkApply")}
                </button>
              </div>
              {batchNotice && (
                <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{batchNotice}</div>
              )}
            </div>
          </div>
        )}
      </section>

      <RedlineReviewSection drawing={drawing} />

      <div style={{ ...muted, padding: "6px 8px" }}>
        {t("sheetPanel.footer", {
          commands: "MVIEW, VPSCALE, VPLOCK, VPLAYER, VPCLIP, VPVIEW, PAGESETUP, PLOTSTYLE",
        })}
      </div>
      {menu && session && (
        <ContextMenu x={menu.x} y={menu.y} items={panelLevelItems(session, "sheet")} onClose={() => setMenu(null)} />
      )}
      <TitleblockEditorModal
        open={tbOpen}
        initial={{
          layout: "right",
          paperWidth: layout.paper.width,
          paperHeight: layout.paper.height,
          projectName: t("bim.spec.pdf.untitledProject"),
          projectNumber: "A-001",
          sheetNumber: layout.name,
          sheetTitle: layout.name,
          clientName: "",
          scale: "1:100",
          drawnBy: "",
          issueDate: "",
        }}
        onCancel={() => setTbOpen(false)}
        onApply={(cfg: TitleblockConfig) => {
          const prev = [...drawing.all()].filter((e) => e.generatedBy === TITLEBLOCK_GENERATED_BY);
          const next = buildTitleblockEntities(cfg, drawing.activeLayer);
          historyFor(drawing).execute(
            new ModifyEntitiesCommand(drawing, prev, next, t("titleblock.applied")),
          );
          setTbOpen(false);
        }}
        blockDefinitions={drawing.blocks().map((b) => ({ id: b.id, name: b.name }))}
        onApplyBlock={(blockId) => {
          const prev = [...drawing.all()].filter((e) => e.generatedBy === TITLEBLOCK_GENERATED_BY);
          const ref: Entity = {
            id: `tb:blk:${blockId}`,
            layerId: drawing.activeLayer,
            ...DEFAULT_APPEARANCE,
            ...makeBlockRefFields(blockId, { x: 0, y: 0 }),
            generatedBy: TITLEBLOCK_GENERATED_BY,
          };
          historyFor(drawing).execute(
            new ModifyEntitiesCommand(drawing, prev, [ref], t("titleblock.applied")),
          );
          setTbOpen(false);
        }}
      />
    </div>
  );
}

/**
 * The chosen viewport's per-layer overrides — §9's VPOVERRIDES as a grid: VP
 * freeze, VP colour and VP lineweight, each cell a VPLAYER run.
 *
 * ⚠ It works WITHOUT activating the window (by decision): the viewport is named by the
 * list, not by MSPACE, which is what the Layers panel's VP column needs.
 */
function OverrideGrid({
  viewport,
  layers,
  vplayer,
}: {
  viewport: ViewportEntity;
  layers: readonly Layer[];
  vplayer: (answers: readonly string[]) => void;
}) {
  return (
    <table style={table}>
      <thead>
        <tr style={{ color: "var(--text-dim)", textAlign: "left" }}>
          <th style={th}>{t("sheetPanel.col.layer")}</th>
          <th style={{ ...th, width: 52 }}>{t("sheetPanel.col.frozenHere")}</th>
          <th style={{ ...th, width: 56 }}>{t("sheetPanel.col.color")}</th>
          <th style={{ ...th, width: 72 }}>{t("sheetPanel.col.lineweight")}</th>
        </tr>
      </thead>
      <tbody>
        {layers.map((l) => {
          const o = overrideFor(viewport, l.id);
          const freeze = vpFreezeState(viewport, l);
          return (
            <tr key={l.id} data-layer={l.id}>
              <td style={{ ...layerCell, fontWeight: o ? 600 : 400 }} title={o ? t("sheetPanel.tip.overridden") : undefined}>
                {l.name}
              </td>
              <td style={td}>
                <Toggle
                  label=""
                  inline
                  ariaLabel={t("sheetPanel.aria.frozenHere", { name: l.name })}
                  checked={freeze === "frozen" || freeze === "global"}
                  // A layer frozen in the DRAWING is hidden in every window, so a
                  // switch here would change nothing anyone could see.
                  disabled={freeze === "global"}
                  title={freeze === "global" ? t("layer.vp.frozenInDrawing") : undefined}
                  onChange={(frozen) => vplayer([frozen ? "Freeze" : "Thaw", l.name])}
                />
              </td>
              <td style={td}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
                  <input
                    type="color"
                    aria-label={t("sheetPanel.aria.colorOf", { name: l.name })}
                    title={o?.color ?? t("sheetPanel.tip.layerColor", { color: l.color })}
                    value={toHex(o?.color ?? l.color)}
                    onChange={(e) => vplayer(["Color", l.name, e.target.value])}
                    style={{
                      width: 20,
                      height: 14,
                      padding: 0,
                      border: "1px solid var(--border)",
                      background: "none",
                      cursor: "pointer",
                      opacity: o?.color ? 1 : 0.45,
                    }}
                  />
                  {o?.color && (
                    <button
                      type="button"
                      style={clearButton}
                      aria-label={t("sheetPanel.aria.clearColor", { name: l.name })}
                      title={t("sheetPanel.tip.clearColor")}
                      onClick={() => vplayer(["Color", l.name, "ByLayer"])}
                    >
                      ×
                    </button>
                  )}
                </span>
              </td>
              <td style={td}>
                <Select
                  ariaLabel={t("sheetPanel.aria.lineweightOf", { name: l.name })}
                  value={o?.lineweight !== undefined ? String(o.lineweight) : BY_LAYER}
                  buttonLabel={o?.lineweight !== undefined ? o.lineweight.toFixed(2) : t("sheetPanel.byLayer")}
                  options={[
                    {
                      value: BY_LAYER,
                      label: t("sheetPanel.lineweight.byLayer", { mm: l.lineweight.toFixed(2) }),
                    },
                    ...STANDARD_LINEWEIGHTS.map((w) => ({ value: String(w), label: `${w.toFixed(2)} mm` })),
                  ]}
                  onChange={(value) => {
                    const now = o?.lineweight !== undefined ? String(o.lineweight) : BY_LAYER;
                    if (value === now) return;
                    // ⚠ VPLAYER clears the override when the LAYER's own weight is
                    // typed, so "ByLayer" is answered with that number.
                    vplayer(["Lineweight", l.name, value === BY_LAYER ? String(l.lineweight) : value]);
                  }}
                />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const BY_LAYER = "bylayer";

const SIDES = ["top", "right", "bottom", "left"] as const;
const SIDE_LABEL: Record<(typeof SIDES)[number], StringKey> = {
  top: "sheetPanel.aria.marginTop",
  right: "sheetPanel.aria.marginRight",
  bottom: "sheetPanel.aria.marginBottom",
  left: "sheetPanel.aria.marginLeft",
};

/** Re-mounts the boxes whenever the margins in force change (an undo, the PLOT dialog). */
const marginsKey = (m: PlotMargins | undefined): string =>
  m ? SIDES.map((k) => m[k]).join(",") : "none";

/**
 * The sheet's MARGINS — the non-printing border the request called "bleed" — as four
 * boxes in paper units, top, right, bottom, left (the CSS order, and the order
 * `PlotMargins` declares). Commits on Enter or on leaving a box, reading all
 * four; a refused set goes back.
 */
/**
 * Why PAGESETUP Margins would refuse these four texts, or null — its OWN rules:
 * `parseMargins`'s number form, then `marginsRefusal` against this sheet.
 */
function marginsTextRefusal(texts: readonly string[], width: number, height: number): string | null {
  const words = plotModelText();
  const n = texts.map(Number);
  if (n.some((v) => Number.isFinite(v) && v < 0)) return words.marginNegative;
  if (texts.some((x) => !/^(\d+\.?\d*|\.\d+)$/.test(x))) return words.marginNotNumber;
  const m: PlotMargins = { top: n[0]!, right: n[1]!, bottom: n[2]!, left: n[3]! };
  return noMargins(m) ? null : marginsRefusal(m, width, height, words);
}

/** PAGESETUP Ink's typed words for each ink — canonical, as typed vocabulary is. */
const INK_KEYWORD: Record<PlotInk, string> = { color: "Color", gray: "Gray", mono: "Monochrome" };

function MarginsBox({
  margins,
  onCommit,
}: {
  margins: PlotMargins | undefined;
  /** The four texts, top/right/bottom/left. False when refused — the boxes then show what is in force again. */
  onCommit: (texts: readonly string[]) => boolean;
}) {
  const shown = (v: number | undefined) => String(Number((v ?? 0).toFixed(6)));
  const initial = () => Object.fromEntries(SIDES.map((k) => [k, shown(margins?.[k])])) as Record<(typeof SIDES)[number], string>;
  const [text, setText] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const commit = () => {
    if (!dirty) return;
    setDirty(false);
    if (!onCommit(SIDES.map((k) => text[k].trim()))) setText(initial());
  };
  return (
    <span style={{ display: "flex", gap: 3 }}>
      {SIDES.map((k) => (
        <input
          key={k}
          aria-label={t(SIDE_LABEL[k])}
          value={text[k]}
          inputMode="decimal"
          onChange={(e) => {
            setText({ ...text, [k]: e.target.value });
            setDirty(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
          }}
          onBlur={commit}
          style={{ ...input, width: 0, flex: 1 }}
        />
      ))}
    </span>
  );
}

/**
 * The create menu's words, spelled out rather than built from the choice's
 * name, so the catalogue's orphan sweep sees every key literally.
 */
const CREATE_LABEL: Record<CreateChoice, StringKey> = {
  fit: "sheetPanel.create.fit",
  twoVertical: "sheetPanel.create.twoVertical",
  twoHorizontal: "sheetPanel.create.twoHorizontal",
  threeRight: "sheetPanel.create.threeRight",
  threeLeft: "sheetPanel.create.threeLeft",
  threeAbove: "sheetPanel.create.threeAbove",
  threeBelow: "sheetPanel.create.threeBelow",
  threeHorizontal: "sheetPanel.create.threeHorizontal",
  threeVertical: "sheetPanel.create.threeVertical",
  four: "sheetPanel.create.four",
};

/** The dropdown value for a viewport's direction. */
function viewValueOf(v: ViewportEntity): string {
  return viewOf(v) ?? OWN_VIEW;
}

/** Which stock paper this sheet is, either way round, or null for a size of its own. */
function stockPaperOf(p: PaperSize, base: Parameters<typeof paperSizeIn>[1]): string | null {
  const long = Math.max(p.width, p.height);
  const short = Math.min(p.width, p.height);
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(a));
  for (const [name, stock] of Object.entries(allPaperSizes())) {
    const s = paperSizeIn(stock, base);
    if (near(Math.max(s.width, s.height), long) && near(Math.min(s.width, s.height), short)) return name;
  }
  return null;
}

const root: React.CSSProperties = { height: "100%", overflow: "auto", font: "12px/1.5 system-ui, sans-serif" };
const muted: React.CSSProperties = { color: "var(--text-dim)", padding: "4px 8px", whiteSpace: "normal" };
const heading: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 6,
  padding: "6px 8px 4px",
  fontWeight: 600,
  borderTop: "1px solid var(--border)",
};
/** A heading's fold button: it takes the row's free width, so Add… and Reset stay at the end. */
const headingFold: React.CSSProperties = { flex: "1 1 auto", minWidth: 0, fontWeight: 600 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse" };
const th: React.CSSProperties = { padding: "2px 6px", borderBottom: "1px solid var(--border)", fontWeight: 500 };
const td: React.CSSProperties = { padding: "2px 6px", verticalAlign: "middle" };
/**
 * A table cell's contents that may be NARROWER than their own minimum: a grid
 * whose one track is `minmax(0, 1fr)` has a min-content width of zero (a
 * flexible track is sized at a zero fraction under a min-content constraint), so
 * the table's auto layout can give the column less than the `Select` wants, and
 * the `Select`, stretched to the track, ellipsizes. Its max-content is still the
 * `Select`'s, so a dock wide enough shows the whole label. See `grid`.
 */
const yields: React.CSSProperties = { display: "grid", gridTemplateColumns: "minmax(0, 1fr)" };
/**
 * The overrides grid's LAYER column gives way by wrapping: a layer name may be
 * one unbroken word (`Annotation_Existing_Walls` stood the grid 346 px wide in a
 * 260 px panel), and `anywhere`, unlike `break-word`, lowers the cell's
 * min-content, which is what a table column is sized from. See `grid`.
 */
const layerCell: React.CSSProperties = { ...td, overflowWrap: "anywhere" };
const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 6, padding: "4px 8px" };
/**
 * ⛔ **Nothing in this panel may be wider than the dock gives it** (drive of
 * 2026-10-19). The panel sits in the ~270 px top dock group, less the 10 px
 * styled scrollbar (`tokens.css`), and it scrolled SIDEWAYS: measured at 260 px,
 * this grid stood 293 px wide and the viewports table 281. Both were sized by
 * their contents' MINIMUM width, which for a `Select` is its whole label, since
 * `.uisel` never wraps: a plain `1fr` track is `minmax(auto, 1fr)`, so the value
 * column grew to "None — the built-in settings", and a table column cannot be
 * narrower than the widest thing in it, so the scale column held `1/4" = 1'-0"`.
 *
 * So the column that gives way has a minimum of ZERO, and its `Select` then
 * ellipsizes its label (`.uisel-label`) rather than pushing the panel wider:
 * here `minmax(0, 1fr)`, in the viewports table the `yields` wrapper.
 * ⚠ `sheetPanelOverflow.test.tsx` pins both, because jsdom lays nothing out.
 */
const grid: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "90px minmax(0, 1fr)",
  gap: "4px 6px",
  padding: "2px 8px",
};
const label: React.CSSProperties = { color: "var(--text-dim)", alignSelf: "center" };
const tag: React.CSSProperties = { marginLeft: 6, color: "var(--text-dim)", fontSize: 11 };
const alert: React.CSSProperties = { color: "var(--danger, #d05)", padding: "2px 8px", whiteSpace: "normal" };
const nameButton: React.CSSProperties = {
  font: "inherit",
  background: "none",
  border: "none",
  padding: 0,
  color: "inherit",
  cursor: "pointer",
  textAlign: "left",
};
const button: React.CSSProperties = {
  font: "inherit",
  color: "var(--text)",
  background: "var(--bg-elev, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  padding: "1px 8px",
  cursor: "pointer",
};
const clearButton: React.CSSProperties = { ...nameButton, padding: "0 2px", color: "var(--text-dim)" };
const input: React.CSSProperties = {
  font: "inherit",
  flex: 1,
  minWidth: 0,
  color: "var(--text)",
  background: "transparent",
  border: "1px solid var(--border)",
  padding: "0 3px",
};
