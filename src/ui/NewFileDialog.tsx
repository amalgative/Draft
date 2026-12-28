import { t } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import { useLanguage } from "../i18n/useLanguage";
import { useEffect, useRef, useState } from "react";
import { useModalFocus } from "./common/modalFocus";
import { Select } from "./common/Select";
import { serveNewFile } from "./newFileRequest";
import { requestFilePath } from "./common/fileDialogRequest";
import { useSettingsStore } from "../state/settingsStore";
import { getPendingNewMode, setPendingNewMode } from "../state/documents";
import { workspaceMode, type WorkspaceModeId } from "../engine/workspaceModes";
import {
  defaultNewFileOptions,
  describeNewFile,
  newFileProblem,
  type NewFileOptions,
} from "../commands/file/newFileOptions";
import { TEMPLATE_EXTENSION } from "../commands/file/templateCommands";
import { resolveTemplatesFolder } from "../commands/file/ensureShippedTemplates";

/**
 * New File — the setup a drawing is born with (`spec.md` §13, §18).
 *
 * ⚠ **A FORM, not a chooser**, which is why it does not reuse `FileChooser`:
 * every other dialog here asks "which file", and this one asks four unrelated
 * questions whose answers are not files. The template row is the exception, and
 * it opens the chooser rather than growing a second file list.
 *
 * ⚠ **Every question has a working default**, so Create with nothing touched
 * produces exactly the drawing Draft already opens with. A setup dialog that
 * must be filled in before it will do the ordinary thing is a dialog a drafter
 * learns to dread.
 */
export function NewFileDialog() {
  useLanguage();
  const [open, setOpen] = useState(false);
  const [targetMode, setTargetMode] = useState<WorkspaceModeId | null>(null);
  const [options, setOptions] = useState<NewFileOptions>(() => {
    const d = useSettingsStore.getState().drafting;
    return defaultNewFileOptions(d.language, d.defaultUnitSystem);
  });
  const resolveRef = useRef<((o: NewFileOptions | null) => void) | null>(null);

  useEffect(
    () =>
      serveNewFile((resolve) => {
        resolveRef.current = resolve;
        // ⚠ Reset every time. A dialog that remembered last time's author tag
        // and branch would apply them to a drawing nobody meant them for.
        const d = useSettingsStore.getState().drafting;
        setOptions(defaultNewFileOptions(d.language, d.defaultUnitSystem));
        setTargetMode(getPendingNewMode());
        setOpen(true);
      }),
    [],
  );

  // ⚠ A modal for the keyboard too: focus in on open, Tab kept inside, focus back on close (`ui/common/modalFocus.ts`).
  // ⚠ "Choose template…" opens the file chooser OVER this, and the chooser sits EARLIER in the
  // document — the case the hook's open-order rule exists for.
  const frameRef = useRef<HTMLDivElement | null>(null);
  const createRef = useRef<HTMLButtonElement>(null);
  useModalFocus(frameRef, { open, initial: createRef });

  if (!open) return null;

  const problem = newFileProblem(options);
  const finish = (o: NewFileOptions | null) => {
    if (!o) setPendingNewMode(null);
    resolveRef.current?.(o);
    resolveRef.current = null;
    setTargetMode(null);
    setOpen(false);
  };
  const set = <K extends keyof NewFileOptions>(key: K, value: NewFileOptions[K]) =>
    setOptions((o) => ({ ...o, [key]: value }));

  const chooseTemplate = async () => {
    const path = await requestFilePath({
      mode: "open",
      title: t("newFile.dialog.chooseTemplate"),
      formats: [{ label: t("newFile.format.template"), extensions: [TEMPLATE_EXTENSION] }],
      // ⚠ The SAME folder `TEMPLATE` opens at, from the same resolver. Two
      // template pickers starting in two places is the shape where a drafter
      // finds the shipped set through one door and an empty list through the
      // other, and concludes the templates are gone.
      startDir: (await resolveTemplatesFolder()) ?? undefined,
    });
    if (path) set("templatePath", path);
  };

  return (
    <div className="modal-backdrop" onClick={() => finish(null)}>
      <div
        ref={frameRef}
        className="modal newfile"
        role="dialog"
        aria-modal="true"
        aria-label={t("newFile.title")}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            finish(null);
            return;
          }
          // Enter accepts, unless a nearer control owns it or the setup is
          // refused — the same rule the chooser follows, for the same reason.
          if (e.key !== "Enter" || e.defaultPrevented || problem) return;
          const el = e.target as HTMLElement;
          if (el.closest("button") && !el.closest(".uisel")) return;
          e.preventDefault();
          finish(options);
        }}
      >
        <header className="modal-head" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <strong>{t("newFile.title")}</strong>
          {targetMode && targetMode !== "drafting" && (
            <span
              data-testid="new-file-mode-badge"
              style={{
                fontSize: 10.5,
                fontWeight: 600,
                padding: "2px 7px",
                borderRadius: 4,
                border: "1px solid var(--accent)",
                color: "var(--accent)",
              }}
            >
              {t(workspaceMode(targetMode).labelKey as StringKey)}
            </span>
          )}
        </header>

        <div className="modal-body newfile-body">
          <section className="newfile-group">
            <h3 className="newfile-head">{t("newFile.head.startFrom")}</h3>
            <div className="frow">
              <span>
                <span className="newfile-label">{t("newFile.label.template")}</span>
                <span className="hint">
                  {t("newFile.hint.templateBefore")} <code>.{TEMPLATE_EXTENSION}</code>{" "}
                  {t("newFile.hint.templateAfter")}
                </span>
              </span>
              <span className="newfile-template">
                <span className="newfile-value">
                  {options.templatePath?.split("/").pop() ?? t("newFile.blank")}
                </span>
                <button type="button" className="btn" onClick={() => void chooseTemplate()}>
                  {t("newFile.action.choose")}
                </button>
                {options.templatePath && (
                  <button type="button" className="btn" onClick={() => set("templatePath", null)}>
                    {t("newFile.action.clear")}
                  </button>
                )}
              </span>
            </div>
          </section>

          <section className="newfile-group">
            <h3 className="newfile-head">{t("newFile.head.units")}</h3>
            <label className="frow">
              <span>
                <span className="newfile-label">{t("units.prompt.lengthFormat")}</span>
                <span className="hint">{t("newFile.hint.lengthFormat")}</span>
              </span>
              <Select
                ariaLabel={t("units.prompt.lengthFormat")}
                value={options.lengthType}
                options={[
                  { value: "decimal", label: t("units.format.decimal") },
                  { value: "architectural", label: t("units.format.architectural") },
                  { value: "engineering", label: t("units.format.engineering") },
                  { value: "fractional", label: t("units.format.fractional") },
                ]}
                onChange={(v: string) => set("lengthType", v as NewFileOptions["lengthType"])}
              />
            </label>
            <label className="frow">
              <span>
                <span className="newfile-label">{t("units.prompt.baseUnit")}</span>
                <span className="hint">{t("newFile.hint.baseUnit")}</span>
              </span>
              <Select
                ariaLabel={t("units.prompt.baseUnit")}
                value={options.baseUnit}
                options={[
                  { value: "inches", label: t("units.base.inches") },
                  { value: "feet", label: t("units.base.feet") },
                  { value: "millimeters", label: t("units.base.millimeters") },
                  { value: "centimeters", label: t("units.base.centimeters") },
                  { value: "meters", label: t("units.base.meters") },
                  { value: "unitless", label: t("units.base.unitless") },
                ]}
                onChange={(v: string) => {
                  const baseUnit = v as NewFileOptions["baseUnit"];
                  const metric = baseUnit === "millimeters" || baseUnit === "centimeters" || baseUnit === "meters";
                  setOptions((o) => ({
                    ...o,
                    baseUnit,
                    ...(metric && (o.lengthType === "architectural" || o.lengthType === "engineering")
                      ? { lengthType: "decimal" }
                      : {}),
                  }));
                }}
              />
            </label>
          </section>

          <section className="newfile-group">
            <h3 className="newfile-head">{t("newFile.head.versionControl")}</h3>
            <label className="frow">
              <span>
                <span className="newfile-label">{t("newFile.label.authorTag")}</span>
                <span className="hint">{t("newFile.hint.authorTag")}</span>
              </span>
              <input
                type="text"
                aria-label={t("newFile.label.authorTag")}
                spellCheck={false}
                placeholder={t("newFile.placeholder.authorTag")}
                value={options.authorTag}
                onChange={(e) => set("authorTag", e.target.value)}
              />
            </label>
            <label className="frow">
              <span>
                <span className="newfile-label">{t("newFile.label.branch")}</span>
                <span className="hint">{t("newFile.hint.branch")}</span>
              </span>
              <input
                type="text"
                aria-label={t("newFile.label.branch")}
                spellCheck={false}
                /*
                  ⚠ NOT keyed, and the only placeholder here that is not. `main`
                  is a branch NAME — the trunk, and what a drafter types to mean
                  it. The two others were English WORDS describing what happens
                  if the box is left blank. Exempted in `literalRenderedAttrs`.
                */
                placeholder="main"
                value={options.branchName}
                onChange={(e) => set("branchName", e.target.value)}
              />
            </label>
            <label className="frow">
              <span>
                <span className="newfile-label">{t("newFile.label.firstVersion")}</span>
                <span className="hint">{t("newFile.hint.firstVersion")}</span>
              </span>
              <input
                type="text"
                aria-label={t("newFile.label.firstVersion")}
                spellCheck={false}
                placeholder={t("newFile.placeholder.firstVersion")}
                value={options.firstVersion}
                onChange={(e) => set("firstVersion", e.target.value)}
              />
            </label>
          </section>
        </div>

        <footer className="modal-foot newfile-foot">
          {/* ⚠ The summary says what Create will DO, and names the template —
              the one choice that leaves no visible trace once made. */}
          <span className={problem ? "newfile-problem" : "newfile-summary"}>
            {problem ?? describeNewFile(options)}
          </span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={() => finish(null)}>
            {t("newFile.action.cancel")}
          </button>
          <button ref={createRef} type="button" className="btn btn-primary" disabled={!!problem} onClick={() => finish(options)}>
            {t("newFile.action.create")}
          </button>
        </footer>
      </div>
    </div>
  );
}
