import { useEffect, useMemo, useRef, useState } from "react";
import { FloatingWindow } from "./FloatingWindow";
import { Select } from "./common/Select";
import { Toggle } from "./common/Toggle";
import { choiceFor, presetChoices } from "./publishPresetChoices";
import type { WindowBox } from "./windowBox";
import { t, tPlural } from "../i18n/t";
import { bus } from "../ipc/bus";
import {
  deletePath,
  pickDrawings,
  pickFileToRead,
  pickFolder,
  pickSaveAs,
  pickSavePdf,
  writeTextFile,
} from "../ipc/commands";
import { listInputSlots, listPrinters, type PrinterInfo } from "../ipc/print";
import { useSettingsStore } from "../state/settingsStore";
import { documentLabel, fileLabel } from "../state/documents";
import { sheetPlotSettings } from "../engine/scene/plotPresets";
import type { Drawing } from "../engine/scene/drawing";
import {
  addEntries,
  emptyPublishList,
  moveEntry,
  PUBLISH_LIST_EXTENSION,
  removeEntry,
  setEntryEnabled,
  writePublishList,
  type PublishList,
  type PublishOutput,
} from "../io/publishList";
import {
  desktopPublishIo,
  findEntrySheet,
  loadPublishSource,
  publishList,
  type PublishIo,
  type PublishProgress,
  type PublishResult,
} from "../commands/layout/publish";
import { echoPublished, openPublishListFile } from "../commands/layout/publishCommand";
import { executeRedlinePublish } from "../commands/layout/publishRedlineCommand";
import { composeSheetsPdf } from "../commands/layout/plotJob";
import { plotFileName } from "../commands/layout/writePlot";
import { exportBaseName } from "../state/documents";
import { errorText } from "../commands/errorText";

/**
 * PUBLISH's window (requested 2026-10-06): *another window for setting
 * up different batched plots and saving them: a drop-down with a list of
 * publishing names, then a list of the paper spaces that can be turned on or off,
 * a way to save that list with its print settings, and options for printing to
 * PDF or sending to a printer.*
 *
 * ⚠ A FLOATING WINDOW, not a modal: a drafter assembling a forty-sheet list
 * wants to switch tabs and look at a sheet without losing the list.
 *
 * ⚠⚠ **Every row says what it will plot under, or why it cannot be found — in
 * red, before Publish is pressed.** A missing drawing or sheet is never dropped
 * from the list (it may be on a drive that is not mounted today) and never
 * skipped silently: the window says so here, and publishing says so again.
 */

const DEFAULT_PUBLISH_BOX: WindowBox = { x: 120, y: 72, width: 780, height: 540 };
const RECENT_MAX = 10;
const UNSAVED = "\u0000unsaved";
const EACH = "\u0000each";
const ADD_ALL = "\u0000all";
const SAVED_PRESET = "\u0000saved";

type Loaded = Awaited<ReturnType<typeof loadPublishSource>>;

export function PublishWindow({
  drawing,
  onClose,
  io = desktopPublishIo,
}: {
  /** The ACTIVE drawing — what "Add from this drawing" means. */
  drawing: Drawing;
  onClose: () => void;
  /** ⚠ Tests pass a fake disk; the shell passes nothing. */
  io?: PublishIo;
}) {
  const box = useSettingsStore((s) => s.drafting.publishWindow) ?? DEFAULT_PUBLISH_BOX;
  const recent = useSettingsStore((s) => s.drafting.publishLists) ?? [];
  const setBox = (next: WindowBox) => useSettingsStore.getState().setDrafting({ publishWindow: next });

  const [list, setList] = useState<PublishList>(() => emptyPublishList(t("publish.defaultName")));
  const [listPath, setListPath] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loaded, setLoaded] = useState<ReadonlyMap<string, Loaded>>(new Map());
  const [pending, setPending] = useState<{ ask: string; run: () => void } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<PublishProgress | null>(null);
  const [result, setResult] = useState<PublishResult | null>(null);
  const [redlineOpen, setRedlineOpen] = useState(() => !!list.redline?.code);
  const [redlineStatus, setRedlineStatus] = useState<string | null>(null);
  const [redlineUrl, setRedlineUrl] = useState<string | null>(null);
  const [printers, setPrinters] = useState<readonly PrinterInfo[] | null>(null);
  const [printerNote, setPrinterNote] = useState<string | null>(null);
  /** A browser: no printers to list, and Publish opens its print dialog. */
  const [browserPrint, setBrowserPrint] = useState(false);
  const [trays, setTrays] = useState<readonly string[]>([]);
  const loading = useRef(new Set<string>());
  /**
   * Drawings read for the TABLE: no references re-read and nothing else
   * touched — the table needs the sheets and their setups, not the xrefs.
   */
  const tableIo = useMemo<PublishIo>(() => ({ ...io, reloadReferences: async () => [] }), [io]);

  /**
   * Run a button's work, and SAY a failure in the window. Every handler below
   * catches what it expects; this is for what it did not.
   */
  const settle = (work: Promise<unknown>) => void work.catch((err) => setProblem(errorText(err)));

  const edit = (next: PublishList) => {
    if (next === list) return;
    setList(next);
    setDirty(true);
    setResult(null);
  };

  // Read every drawing the list names, once, for the table.
  useEffect(() => {
    for (const path of new Set(list.entries.map((e) => e.drawing))) {
      if (loaded.has(path) || loading.current.has(path)) continue;
      loading.current.add(path);
      void loadPublishSource(path, tableIo)
        .then((src) => setLoaded((m) => new Map(m).set(path, src)))
        // `loadPublishSource` answers a failure as a row's reason; a throw past
        // it is a defect, said in the window rather than dropped.
        .catch((err) => setProblem(errorText(err)))
        .finally(() => loading.current.delete(path));
    }
  }, [list.entries, loaded, tableIo]);

  /**
   * ⚠ Re-render when a tab the list draws from changes, so the "unsaved
   * changes are NOT included" warning appears the moment that tab is edited
   * and goes the moment it is saved.
   */
  const [, bump] = useState(0);
  useEffect(() => {
    const tabs = new Set<Drawing>();
    for (const src of loaded.values()) if (!("error" in src) && src.openTab) tabs.add(src.openTab);
    const offs = [...tabs].map((d) => d.subscribe(() => bump((n) => n + 1)));
    return () => offs.forEach((off) => off());
  }, [loaded]);

  // The printers, the first time the printer output is chosen.
  useEffect(() => {
    if (list.output.kind !== "printer" || printers) return;
    void listPrinters()
      .then((r) => {
        if (r.ok) setPrinters(r.printers);
        else {
          setPrinters([]);
          setPrinterNote(r.reason);
          if (r.browserDialog) setBrowserPrint(true);
        }
      })
      .catch((err) => {
        setPrinters([]);
        setPrinterNote(errorText(err));
      });
  }, [list.output.kind, printers]);

  const printerName = list.output.kind === "printer" ? list.output.printer : "";
  useEffect(() => {
    if (!printerName) return setTrays([]);
    let live = true;
    // ⚠ No trays is an ordinary answer (`listInputSlots`), so a failure is too.
    void listInputSlots(printerName)
      .then((s) => live && setTrays(s))
      .catch(() => live && setTrays([]));
    return () => {
      live = false;
    };
  }, [printerName]);

  const remember = (path: string) => {
    const next = [path, ...recent.filter((p) => p !== path)].slice(0, RECENT_MAX);
    useSettingsStore.getState().setDrafting({ publishLists: next });
  };
  const forget = (path: string) =>
    useSettingsStore.getState().setDrafting({ publishLists: recent.filter((p) => p !== path) });

  /** Run `then` now, or after the drafter agrees to drop unsaved changes. */
  const guard = (then: () => void | Promise<unknown>) => {
    // ⚠ Through `settle`, so an async `then` that rejects is said, not lost.
    const go = () => settle(Promise.resolve().then(then));
    if (!dirty) return go();
    setPending({ ask: t("publish.ask.discard", { name: list.name }), run: go });
  };

  const adopt = (next: PublishList, path: string | null) => {
    setList(next);
    setListPath(path);
    setDirty(false);
    setResult(null);
    setProblem(null);
    setLoaded(new Map());
  };

  const openPath = async (path: string) => {
    /**
     * ⛔ **Through the command line's own reader** (DRIVE nd1). One `catch`
     * here wrapped the read AND the parse in *"Could not read the list {path}:
     * {error}"*, so a file that was read perfectly well and was not a list said
     * its path twice and then the validator's words. `openPublishListFile`
     * refuses each in one sentence, the same sentence PUBLISH types.
     */
    const opened = await openPublishListFile(path);
    if ("refusal" in opened) {
      setProblem(opened.refusal);
      forget(path);
      return;
    }
    adopt(opened.list, path);
    remember(path);
  };

  const saveTo = async (path: string) => {
    try {
      await writeTextFile(path, writePublishList(list, path));
      setListPath(path);
      setDirty(false);
      setProblem(null);
      remember(path);
      bus.emit("cli:output", { text: t("publish.echo.saved", { name: list.name, path }), kind: "info" });
    } catch (err) {
      setProblem(t("publish.fail.write", { path, error: errorText(err) }));
    }
  };

  const saveAs = async () => {
    const path = await pickSaveAs(`${list.name}.${PUBLISH_LIST_EXTENSION}`, t("publish.format.label"), PUBLISH_LIST_EXTENSION);
    if (path) await saveTo(path);
  };

  const save = () => (listPath ? saveTo(listPath) : saveAs());

  const open = () =>
    guard(async () => {
      const path = await pickFileToRead(t("publish.open.title"), t("publish.format.label"), [PUBLISH_LIST_EXTENSION]);
      if (path) await openPath(path);
    });

  const deleteList = () => {
    if (!listPath) return;
    const path = listPath;
    setPending({
      ask: t("publish.ask.delete", { name: list.name, path }),
      run: async () => {
        try {
          await deletePath(path);
          forget(path);
          adopt(emptyPublishList(t("publish.defaultName")), null);
        } catch (err) {
          setProblem(t("publish.fail.delete", { path, error: errorText(err) }));
        }
      },
    });
  };

  const addFromThis = (which: string) => {
    if (!drawing.filePath) return;
    const sheets = drawing.layouts().filter((l) => which === ADD_ALL || l.id === which);
    edit(addEntries(list, drawing.filePath, sheets.map((l) => ({ id: l.id, name: l.name }))));
  };

  const addFromOthers = async () => {
    const paths = await pickDrawings();
    if (!paths) return;
    let next = list;
    const fresh = new Map(loaded);
    const refused: string[] = [];
    for (const path of paths) {
      const src = fresh.get(path) ?? (await loadPublishSource(path, tableIo));
      fresh.set(path, src);
      if ("error" in src) refused.push(src.error);
      else next = addEntries(next, path, src.drawing.layouts().map((l) => ({ id: l.id, name: l.name })));
    }
    setLoaded(fresh);
    edit(next);
    setProblem(refused.length ? refused.join(" ") : null);
  };

  /** The presets on offer for "this preset for all": every listed drawing's. */
  const presets = useMemo(
    () =>
      presetChoices([
        // The active drawing first: its presets are the ones on screen.
        { from: drawing.filePath ?? drawing.name, label: documentLabel(drawing), setups: drawing.pageSetups() },
        ...[...loaded].flatMap(([path, src]) =>
          "error" in src ? [] : [{ from: path, label: fileLabel(path), setups: src.drawing.pageSetups() }],
        ),
      ]),
    [drawing, loaded],
  );
  /**
   * The list's own preset when NO drawing offers it any more (renamed, edited,
   * or from a drawing not in the list) — still shown, by its name, so opening
   * a list never silently changes what it plots under.
   */
  const savedPreset =
    list.settings.kind === "preset" && !choiceFor(presets, list.settings) ? list.settings : null;
  const settingsValue =
    list.settings.kind === "each" ? EACH : savedPreset ? SAVED_PRESET : choiceFor(presets, list.settings)!.key;
  const chooseSettings = (value: string) => {
    if (value === EACH) return edit({ ...list, settings: { kind: "each" } });
    const found = presets.find((c) => c.key === value);
    if (!found) return;
    edit({ ...list, settings: { kind: "preset", name: found.name, settings: found.settings } });
  };

  const setOutput = (output: PublishOutput) => edit({ ...list, output });
  const chooseOutputKind = (kind: string) => {
    if (kind === "printer") {
      const dflt = printers?.find((p) => p.is_default)?.id ?? "";
      setOutput({ kind: "printer", printer: list.output.kind === "printer" ? list.output.printer : dflt, copies: 1 });
    } else setOutput({ kind: "pdf", pdf: kind === "perSheet" ? "perSheet" : "combined" });
  };

  const publish = async () => {
    setBusy(true);
    setResult(null);
    setProblem(null);
    try {
      let target = list;
      // ⚠ A combined PDF with nowhere to go and no list file to sit beside is
      // asked for HERE, once, and kept in the list — not refused.
      if (target.output.kind === "pdf" && !listPath) {
        if (target.output.pdf === "combined" && !target.output.path) {
          const path = await pickSavePdf(`${target.name}.pdf`);
          if (!path) return;
          target = { ...target, output: { ...target.output, path } };
        } else if (target.output.pdf === "perSheet" && !target.output.folder) {
          const folder = await pickFolder(t("publish.output.folderTitle"));
          if (!folder) return;
          target = { ...target, output: { ...target.output, folder } };
        }
        if (target !== list) edit(target);
      }
      const r = await publishList(target, listPath, { io, onProgress: setProgress });
      setResult(r);
      echoPublished({ echo: (text, kind) => bus.emit("cli:output", { text, kind: kind ?? "info" }) }, r);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const out = list.output;
  const stDrafting = useSettingsStore.getState().drafting;
  const redlineTarget = list.redline ?? {
    destination: "planroom" as const,
    code: stDrafting.linkedPlanroomCode,
    folder: stDrafting.linkedPlanroomFolder || "Issued",
    createShare: false,
    mode: out.kind === "pdf" && out.pdf === "perSheet" ? ("per-sheet" as const) : ("combined" as const),
  };

  const setRedlineTarget = (patch: Partial<typeof redlineTarget>) => {
    edit({ ...list, redline: { ...redlineTarget, ...patch } });
  };

  const publishToRedline = async () => {
    const code = redlineTarget.code.trim();
    if (!code) {
      setProblem(t("publishRedline.refuse.missingCode"));
      return;
    }
    setBusy(true);
    setProblem(null);
    setRedlineStatus(null);
    setRedlineUrl(null);
    try {
      const captured: { name: string; bytes: Uint8Array }[] = [];
      const perSheet =
        (redlineTarget.mode ?? (out.kind === "pdf" && out.pdf === "perSheet" ? "per-sheet" : "combined")) ===
        "per-sheet";
      if (list.entries.length > 0 && on > 0) {
        const captureIo: PublishIo = {
          ...tableIo,
          writeFile: async (path, bytes) => {
            const leaf = path.replace(/\\/g, "/").split("/").pop() || `${list.name}.pdf`;
            captured.push({ name: leaf, bytes });
          },
        };
        const syntheticTarget: PublishList = {
          ...list,
          output: perSheet
            ? { kind: "pdf", pdf: "perSheet", folder: "redline://mem" }
            : { kind: "pdf", pdf: "combined", path: `redline://mem/${list.name || "Set"}.pdf` },
        };
        const batch = await publishList(syntheticTarget, listPath, { io: captureIo, onProgress: setProgress });
        setResult(batch);
        if (!captured.length) {
          setProblem(batch.message);
          return;
        }
      } else {
        const sheets = drawing.layouts();
        if (!sheets.length) {
          setProblem(t("publishRedline.refuse.noLayouts"));
          return;
        }
        const baseName = exportBaseName(drawing);
        if (perSheet) {
          for (const sheet of sheets) {
            const composed = await composeSheetsPdf(drawing, [sheet], { title: sheet.name });
            if (!composed.ok) {
              setProblem(composed.message);
              return;
            }
            captured.push({ name: `${sheet.name}.pdf`, bytes: composed.bytes });
          }
        } else {
          const primary = sheets[0]!;
          const composed = await composeSheetsPdf(drawing, sheets, {
            title: sheets.length > 1 ? baseName : primary.name,
          });
          if (!composed.ok) {
            setProblem(composed.message);
            return;
          }
          captured.push({ name: plotFileName(baseName, primary.name, sheets.length), bytes: composed.bytes });
        }
      }
      const serverUrl =
        redlineTarget.serverUrl?.trim() ||
        useSettingsStore.getState().drafting.collabServerUrl ||
        "http://localhost:8080";
      const outcome = await executeRedlinePublish(
        {
          destination: redlineTarget.destination,
          serverUrl,
          code,
          folder: redlineTarget.folder,
          createShare: redlineTarget.createShare,
          perSheet,
        },
        captured,
      );
      if (redlineTarget.destination === "planroom") {
        useSettingsStore.getState().setDrafting({
          ...(useSettingsStore.getState().drafting.linkedPlanroomCode ? {} : { linkedPlanroomCode: code }),
          linkedPlanroomFolder: redlineTarget.folder || "Issued",
        });
      }
      const share = outcome.items.find((i) => i.shareUrl)?.shareUrl;
      const nextRev = (redlineTarget.redlineRevision ?? 0) + 1;
      setRedlineTarget({ redlineRevision: nextRev });
      const summary = tPlural("publishRedline.echo.published", outcome.items.length, {
        target:
          outcome.destination === "planroom"
            ? `${code}${redlineTarget.folder ? `/${redlineTarget.folder}` : ""}`
            : code,
      });
      const revNote = t("publishRedline.ui.revision", { rev: String(nextRev) });
      setRedlineStatus([summary, `(${revNote})`].join(" "));
      setRedlineUrl(share ?? outcome.desktopUrl);
      bus.emit("cli:output", { text: summary, kind: "info" });
    } catch (err) {
      setProblem(t("publishRedline.refuse.failed", { error: errorText(err) }));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const listOptions = [
    ...(listPath ? [] : [{ value: UNSAVED, label: t("publish.list.unsaved", { name: list.name }) }]),
    ...[...new Set([...(listPath ? [listPath] : []), ...recent])].map((p) => ({
      value: p,
      label: p === listPath ? list.name : fileLabel(p),
    })),
  ];

  const resultFor = (index: number) => result?.sheets.find((s) => s.index === index);
  const on = list.entries.filter((e) => e.enabled).length;

  return (
    <FloatingWindow
      title={dirty ? t("publish.titleModified", { name: list.name }) : t("publish.title", { name: list.name })}
      box={box}
      onChange={setBox}
      onClose={onClose}
      // fix/116: back to the default place and size — the stored box removed.
      onReset={() => useSettingsStore.getState().setDrafting({ publishWindow: undefined })}
    >
      <div style={body}>
        <div style={row}>
          <span style={label}>{t("publish.list.label")}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Select
              ariaLabel={t("publish.list.aria")}
              value={listPath ?? UNSAVED}
              options={listOptions}
              onChange={(v) => v !== (listPath ?? UNSAVED) && v !== UNSAVED && guard(() => openPath(v))}
            />
          </div>
          <button type="button" style={button} onClick={() => guard(() => adopt(emptyPublishList(t("publish.defaultName")), null))}>
            {t("publish.action.new")}
          </button>
          <button type="button" style={button} onClick={open}>
            {t("publish.action.open")}
          </button>
          <button type="button" style={button} onClick={() => settle(save())}>
            {t("publish.action.save")}
          </button>
          <button type="button" style={button} onClick={() => settle(saveAs())}>
            {t("publish.action.saveAs")}
          </button>
          <button type="button" style={button} disabled={!listPath} onClick={deleteList}>
            {t("publish.action.delete")}
          </button>
        </div>
        <div style={row}>
          <label style={label} htmlFor="publish-list-name">
            {t("publish.name.label")}
          </label>
          <input
            id="publish-list-name"
            style={input}
            value={list.name}
            onChange={(e) => edit({ ...list, name: e.target.value })}
          />
        </div>

        {pending && (
          <div role="alertdialog" style={{ ...row, background: "var(--bg-elev)" }}>
            <span style={{ flex: 1, whiteSpace: "normal" }}>{pending.ask}</span>
            <button
              type="button"
              style={button}
              onClick={() => {
                const run = pending.run;
                setPending(null);
                run();
              }}
            >
              {t("publish.action.confirm")}
            </button>
            <button type="button" style={button} onClick={() => setPending(null)}>
              {t("publish.action.cancel")}
            </button>
          </div>
        )}
        {problem && (
          <div role="alert" style={alert}>
            {problem}
          </div>
        )}

        <div style={tableBox}>
          {list.entries.length === 0 ? (
            <div style={muted}>{t("publish.empty")}</div>
          ) : (
            <table style={table}>
              <thead>
                <tr style={{ color: "var(--text-dim)", textAlign: "left" }}>
                  <th style={{ ...th, width: 28 }}>#</th>
                  <th style={{ ...th, width: 44 }}>{t("publish.col.on")}</th>
                  <th style={th}>{t("publish.col.drawing")}</th>
                  <th style={th}>{t("publish.col.sheet")}</th>
                  <th style={th}>{t("publish.col.setup")}</th>
                  <th style={{ ...th, width: 84 }} />
                </tr>
              </thead>
              <tbody>
                {list.entries.map((e, i) => {
                  const src = loaded.get(e.drawing);
                  const sheet = src && !("error" in src) ? findEntrySheet(src.drawing, e) : undefined;
                  const missing = !src
                    ? null
                    : "error" in src
                      ? src.error
                      : sheet
                        ? null
                        : t("publish.skip.noSheet", { sheet: e.sheet, path: e.drawing });
                  const done = resultFor(i);
                  return (
                    <tr key={`${e.drawing}\u0000${e.sheetId}\u0000${i}`} data-entry={i} style={{ color: e.enabled ? "var(--text)" : "var(--text-dim)" }}>
                      <td style={td}>{i + 1}</td>
                      <td style={td}>
                        <Toggle
                          label=""
                          inline
                          ariaLabel={t("publish.aria.onOf", { sheet: e.sheet })}
                          checked={e.enabled}
                          onChange={(v) => edit(setEntryEnabled(list, i, v))}
                        />
                      </td>
                      <td style={td} title={e.drawing}>
                        {fileLabel(e.drawing)}
                      </td>
                      <td style={td}>{sheet?.name ?? e.sheet}</td>
                      <td style={td}>
                        {missing ? (
                          <span data-missing style={{ color: "var(--danger, #d05)" }}>
                            {missing}
                          </span>
                        ) : !src ? (
                          <span style={{ color: "var(--text-dim)" }}>{t("publish.reading")}</span>
                        ) : list.settings.kind === "preset" ? (
                          t("publish.setup.preset", { name: list.settings.name })
                        ) : (
                          setupLabel(src as Exclude<Loaded, { error: string }>, sheet!)
                        )}
                        {src && !("error" in src) && src.openTab?.modified && (
                          <div data-unsaved style={{ ...rowNote, color: "#c80" }}>
                            {t("publish.warn.unsavedRow")}
                          </div>
                        )}
                        {done && done.status !== "plotted" && done.status !== "off" && (
                          <div data-result-missed style={{ ...rowNote, color: "var(--danger, #d05)" }}>
                            {done.reason}
                          </div>
                        )}
                        {done?.status === "plotted" && (
                          <div data-result-done style={{ ...rowNote, color: "var(--text-dim)" }}>
                            {done.file ? t("publish.result.wroteTo", { path: done.file }) : t("publish.result.done")}
                          </div>
                        )}
                      </td>
                      <td style={{ ...td, whiteSpace: "nowrap" }}>
                        <button type="button" style={iconButton} aria-label={t("publish.aria.up", { sheet: e.sheet })} disabled={i === 0} onClick={() => edit(moveEntry(list, i, -1))}>
                          ↑
                        </button>
                        <button type="button" style={iconButton} aria-label={t("publish.aria.down", { sheet: e.sheet })} disabled={i === list.entries.length - 1} onClick={() => edit(moveEntry(list, i, 1))}>
                          ↓
                        </button>
                        <button type="button" style={iconButton} aria-label={t("publish.aria.remove", { sheet: e.sheet })} onClick={() => edit(removeEntry(list, i))}>
                          ✕
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div style={row}>
          <div style={{ minWidth: 200 }}>
            <Select
              ariaLabel={t("publish.add.aria")}
              value=""
              placeholder={t("publish.add.fromThis")}
              disabled={!drawing.filePath || drawing.layouts().length === 0}
              title={drawing.filePath ? undefined : t("publish.add.saveFirst")}
              options={[
                { value: ADD_ALL, label: t("publish.add.allSheets") },
                ...drawing.layouts().map((l) => ({ value: l.id, label: l.name })),
              ]}
              onChange={addFromThis}
            />
          </div>
          <button type="button" style={button} onClick={() => settle(addFromOthers())}>
            {t("publish.add.fromOthers")}
          </button>
          {!drawing.filePath && <span style={{ color: "var(--text-dim)" }}>{t("publish.add.saveFirst")}</span>}
        </div>

        <div style={grid}>
          <span style={label}>{t("publish.settings.label")}</span>
          <Select
            ariaLabel={t("publish.settings.label")}
            value={settingsValue}
            options={[
              { value: EACH, label: t("publish.settings.each") },
              ...presets.map((c) => ({ value: c.key, label: c.label })),
              ...(savedPreset
                ? [{ value: SAVED_PRESET, label: t("publish.settings.presetSaved", { name: savedPreset.name }) }]
                : []),
            ]}
            onChange={chooseSettings}
          />
          <span style={label}>{t("publish.output.label")}</span>
          <Select
            ariaLabel={t("publish.output.label")}
            value={out.kind === "printer" ? "printer" : out.pdf}
            options={[
              { value: "combined", label: t("publish.output.combined") },
              { value: "perSheet", label: t("publish.output.perSheet") },
              { value: "printer", label: t("publish.output.printer") },
            ]}
            onChange={chooseOutputKind}
          />
          {out.kind === "pdf" && (
            <>
              <span style={label}>{out.pdf === "combined" ? t("publish.output.file") : t("publish.output.folder")}</span>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  style={input}
                  aria-label={out.pdf === "combined" ? t("publish.output.file") : t("publish.output.folder")}
                  placeholder={t("publish.output.besideList")}
                  value={(out.pdf === "combined" ? out.path : out.folder) ?? ""}
                  onChange={(e) => {
                    const v = e.target.value.trim();
                    const { path: _p, folder: _f, ...rest } = out;
                    void _p;
                    void _f;
                    setOutput({ ...rest, ...(v ? (out.pdf === "combined" ? { path: v } : { folder: v }) : {}) });
                  }}
                />
                <button
                  type="button"
                  style={button}
                  onClick={async () => {
                    const v =
                      out.pdf === "combined"
                        ? await pickSavePdf(`${list.name}.pdf`)
                        : await pickFolder(t("publish.output.folderTitle"));
                    if (v) setOutput(out.pdf === "combined" ? { ...out, path: v } : { ...out, folder: v });
                  }}
                >
                  {t("publish.action.browse")}
                </button>
              </div>
            </>
          )}
          {out.kind === "printer" && (
            <>
              <span style={label}>{t("publish.output.printerName")}</span>
              {browserPrint ? (
                // ⚠ Decided 2026-10-06: the browser's own dialog on the ONE
                // combined PDF; its printer, copies and tray are chosen there.
                <span data-browser-print style={{ color: "var(--text-dim)", whiteSpace: "normal" }}>
                  {t("publish.output.browserPrint")}
                </span>
              ) : printerNote ? (
                <span style={{ color: "var(--text-dim)", whiteSpace: "normal" }}>{printerNote}</span>
              ) : (
                <Select
                  ariaLabel={t("publish.output.printerName")}
                  value={out.printer}
                  placeholder={t("publish.output.choosePrinter")}
                  options={[
                    ...(printers ?? []).map((p) => ({ value: p.id, label: p.name })),
                    ...(out.printer && !(printers ?? []).some((p) => p.id === out.printer)
                      ? [{ value: out.printer, label: out.printer }]
                      : []),
                  ]}
                  // ⚠ A tray is a queue's own value, so changing the queue
                  // drops it rather than asking another queue for it.
                  onChange={(printer) => setOutput({ kind: "printer", printer, copies: out.copies })}
                />
              )}
              {!browserPrint && (
                <>
                  <span style={label}>{t("publish.output.copies")}</span>
                  <input
                    type="number"
                    min={1}
                    style={{ ...input, maxWidth: 80 }}
                    aria-label={t("publish.output.copies")}
                    value={out.copies}
                    onChange={(e) => setOutput({ ...out, copies: Math.max(1, Math.round(Number(e.target.value) || 1)) })}
                  />
                  {trays.length > 0 && (
                    <>
                      <span style={label}>{t("publish.output.tray")}</span>
                      <Select
                        ariaLabel={t("publish.output.tray")}
                        value={out.tray ?? ""}
                        options={[
                          { value: "", label: t("publish.output.trayDefault") },
                          ...trays.map((s) => ({ value: s, label: s })),
                        ]}
                        onChange={(tray) => {
                          const { tray: _t, ...rest } = out;
                          void _t;
                          setOutput(tray ? { ...rest, tray } : rest);
                        }}
                      />
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>

        <div style={{ ...row, borderTop: "1px solid var(--border)", justifyContent: "space-between" }}>
          <button type="button" style={button} onClick={() => setRedlineOpen((v) => !v)}>
            {redlineOpen ? t("publishRedline.ui.hideSection") : t("publishRedline.ui.showSection")}
          </button>
          {redlineStatus && (
            <span style={{ fontSize: 11, color: "var(--accent)", overflow: "hidden", textOverflow: "ellipsis" }}>
              {redlineStatus}{redlineUrl ? ` — ${redlineUrl}` : ""}
            </span>
          )}
        </div>
        {redlineOpen && (
          <div style={{ ...grid, borderTop: "1px dashed var(--border)" }}>
            <span style={label}>{t("publishRedline.ui.destination")}</span>
            <Select
              ariaLabel={t("publishRedline.ui.destination")}
              value={redlineTarget.destination}
              options={[
                { value: "planroom", label: t("publishRedline.ui.destPlanroom") },
                { value: "huddle", label: t("publishRedline.ui.destHuddle") },
              ]}
              onChange={(v) => setRedlineTarget({ destination: v === "huddle" ? "huddle" : "planroom" })}
            />
            <span style={label}>{t("publishRedline.ui.code")}</span>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                style={input}
                aria-label={t("publishRedline.ui.code")}
                placeholder={t("collabPanel.placeholder.planroomCode")}
                value={redlineTarget.code}
                onChange={(e) => setRedlineTarget({ code: e.target.value })}
              />
              {redlineTarget.destination === "planroom" && (
                <input
                  style={{ ...input, maxWidth: 140 }}
                  aria-label={t("collabPanel.label.planroomFolder")}
                  placeholder={t("publishRedline.ui.folderPlaceholder")}
                  value={redlineTarget.folder ?? ""}
                  onChange={(e) => setRedlineTarget({ folder: e.target.value })}
                />
              )}
            </div>
            {redlineTarget.destination === "planroom" && (
              <>
                <span style={label}>{t("publishRedline.ui.shareLabel")}</span>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Toggle
                    label={t("publishRedline.ui.shareLabel")}
                    checked={redlineTarget.createShare === true}
                    onChange={(v) => setRedlineTarget({ createShare: v })}
                  />
                  <span style={{ color: "var(--text-dim)", fontSize: 11 }}>{t("publishRedline.ui.shareHint")}</span>
                  {redlineTarget.redlineRevision ? (
                    <span style={{ color: "var(--accent)", fontSize: 11, fontWeight: 600 }}>
                      {t("publishRedline.ui.revision", { rev: String(redlineTarget.redlineRevision) })}
                    </span>
                  ) : null}
                </div>
              </>
            )}
          </div>
        )}

        <div style={{ ...row, borderTop: "1px solid var(--border)", marginTop: "auto" }}>
          <span style={{ flex: 1, color: "var(--text-dim)", whiteSpace: "normal" }}>
            {progress
              ? t("publish.progress", { done: Math.min(progress.done + 1, progress.total), total: progress.total, sheet: progress.sheet ?? "" })
              : result
                ? result.message
                : tPlural("publish.count.on", on, { total: list.entries.length })}
          </span>
          <button
            type="button"
            style={button}
            disabled={busy || !redlineTarget.code.trim()}
            onClick={() => settle(publishToRedline())}
          >
            {t("publishRedline.ui.sendBtn")}
          </button>
          <button type="button" style={{ ...button, fontWeight: 600 }} disabled={busy || on === 0} onClick={() => settle(publish())}>
            {t("publish.action.publish")}
          </button>
        </div>
      </div>
    </FloatingWindow>
  );
}

/** What a sheet will plot under, as the Sheet panel would say it. */
function setupLabel(src: { drawing: Drawing }, sheet: NonNullable<ReturnType<typeof findEntrySheet>>): string {
  const s = sheetPlotSettings(src.drawing, sheet);
  if (s.source === "sheet") return t("publish.setup.own");
  if (s.source === "preset") return t("publish.setup.preset", { name: s.presetName ?? "" });
  if (s.source === "default") return t("publish.setup.default", { name: s.presetName ?? "" });
  return t("publish.setup.builtin");
}

const body: React.CSSProperties = {
  position: "absolute",
  inset: 0,
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  font: "12px system-ui, sans-serif",
  color: "var(--text)",
};
const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 6, padding: "4px 8px" };
const grid: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "110px 1fr",
  gap: "4px 6px",
  padding: "4px 8px",
  alignItems: "center",
};
const tableBox: React.CSSProperties = {
  flex: "1 1 auto",
  minHeight: 80,
  overflow: "auto",
  borderTop: "1px solid var(--border)",
  borderBottom: "1px solid var(--border)",
};
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse" };
const th: React.CSSProperties = { padding: "2px 6px", borderBottom: "1px solid var(--border)", fontWeight: 500 };
const td: React.CSSProperties = { padding: "2px 6px", verticalAlign: "middle" };
/**
 * ⛔ A NOTE under a row's setup — the unsaved-changes warning, a sheet that was
 * missed, where one was written — claims NO width for its column (DRIVE ND1).
 *
 * A table column is sized from its contents' widths, and a sentence asks for its
 * whole length on one line: measured in WebKitGTK in the default 780 px window,
 * the unsaved warning took the setup column from 251 px to 455, the sheet column
 * fell from 232 to 93 and `Ground Floor Plan` broke onto two lines — the table
 * re-flowing because a drawing was edited. `width: 0` takes the note out of the
 * column's sizing and `min-width: 100%` gives it the cell's width once that is
 * decided, so it wraps inside the column the names left; `anywhere` lets a long
 * path break rather than spill.
 */
const rowNote: React.CSSProperties = { width: 0, minWidth: "100%", overflowWrap: "anywhere" };
const label: React.CSSProperties = { color: "var(--text-dim)" };
const muted: React.CSSProperties = { color: "var(--text-dim)", padding: "8px", whiteSpace: "normal" };
const alert: React.CSSProperties = { color: "var(--danger, #d05)", padding: "2px 8px", whiteSpace: "normal" };
const button: React.CSSProperties = {
  font: "inherit",
  color: "var(--text)",
  background: "var(--bg-elev, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  padding: "1px 8px",
  cursor: "pointer",
};
const iconButton: React.CSSProperties = { ...button, padding: "0 5px", marginRight: 2 };
const input: React.CSSProperties = {
  font: "inherit",
  flex: 1,
  minWidth: 0,
  color: "var(--text)",
  background: "transparent",
  border: "1px solid var(--border)",
  padding: "0 3px",
};
