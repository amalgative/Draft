import { useEffect, useRef, useState } from "react";
import { useModalFocus } from "../../ui/common/modalFocus";
import { documentLabel, documents } from "../../state/documents";
import { flushSettings } from "../../state/settingsPersistence";
import { useSettingsStore } from "../../state/settingsStore";
import { registry } from "../../commands/registry";
import {
  canSaveEverything,
  cannotBeSaved,
  hasUnsavedWork,
  needSaving,
  pathsToReopen,
  type ReopenableDoc,
} from "../core/reopen";
import { useUpdaterStore } from "../../state/updaterStore";
import { VERSION } from "../../version";
import {
  UpdateStatusBody,
  UpdateStatusFooter,
  updatePanelTitle,
  type UpdatePanelText,
  type UpdateStatusProps,
} from "./UpdateStatusView";
// ⚠ No `useLanguage()`: `App.tsx` renders this modal and reads
// `drafting.language` itself, so it re-renders on a switch and this with it.
// A dock PANEL would need one — it is mounted in its own React root.
import { t, tPlural } from "../../i18n/t";
import { sourceOf } from "../core/host";
import { draftHost } from "../../licensing/draftHost";

/**
 * `updates.md` §5's update panel — *"version, release notes, size, **Install and
 * restart** / **Later**"*.
 *
 * ⚠⚠ **It is opened by the drafter and never by the check.** §5's rule is
 * "notify; the user picks the moment", and its list of nevers is explicit: no
 * auto-install, no restart without consent, and no blocking the app while
 * downloading. So the only two things that open this are the status-bar
 * indicator and Help ▸ Check for Updates… finding something. The four-hourly
 * timer cannot: it has no route to `updater:open` at all.
 *
 * ⚠ Everything it shows comes from the store, which is fed by `core/policy.ts`.
 * There is no second copy of the rules in here — the panel is a view.
 */

/**
 * Draft's words for the update panel, in the module's contract.
 *
 * ⚠⚠ **The same shape and the same reason as `updaterText.ts`** — which supplies
 * the POLICY's words while this supplies the PANEL's. `UpdateStatusView.tsx` is
 * vendored and holds no English at all; `ui/common`'s rule, not `licence`'s, so
 * a half-wired surface cannot go quiet.
 *
 * ⚠ **NOT memoised**, for `updaterText`'s reason: `t()` resolves against the
 * current language on every call, and a frozen object would leave the panel in
 * the language the app booted in.
 *
 * ⚠ `bytes` is PLURALISED and passed as a function; `MB`/`KB` stay in the module
 * because they are unit symbols, canonical in every language — the split
 * `numbersAndDates.test.ts` argues for.
 *
 * ⚠ Parameterised fields are FUNCTIONS rather than `{holes}`, because the host
 * owns word order.
 */
function panelText(): UpdatePanelText {
  return {
    ariaDialog: t("updater.panel.aria.dialog"),
    titleReady: t("updater.panel.title.ready"),
    titleDownloading: t("updater.panel.title.downloading"),
    titleError: t("updater.panel.title.error"),
    titleAvailable: (version) => t("updater.panel.title.available", { version }),
    titleUpdates: t("updater.panel.title.updates"),

    fieldInstalled: t("updater.field.installed"),
    fieldAvailable: t("updater.field.available"),
    fieldSize: t("updater.field.size"),
    fieldReleaseNotes: t("updater.field.releaseNotes"),

    bytes: (n) => tPlural("updater.panel.bytes", n),
    packageManaged: t("updater.panel.packageManaged"),
    progressOf: (done, total) => t("updater.panel.progressOf", { done, total }),
    progressSoFar: (done) => t("updater.panel.progressSoFar", { done }),
    keepWorking: t("updater.panel.keepWorking"),

    willCloseAndReopen: t("updater.panel.willCloseAndReopen"),
    nothingInstalls: t("updater.panel.nothingInstalls"),
    later: t("updater.panel.later"),
    installAndRestart: t("updater.panel.installAndRestart"),
    downloadingButton: t("updater.panel.downloadingButton"),
    restartNow: t("updater.panel.restartNow"),
  };
}

/**
 * The open documents, in the shape `core/reopen.ts` reasons about.
 *
 * ⚠ `documentLabel` rather than `drawing.name`, and that is not cosmetic: two
 * files both saved from a `Drawing1` produce two identical names, so a prompt
 * built on `name` could list "Drawing1, Drawing1" and tell the drafter nothing
 * about which one is about to be lost.
 */
function openDocs(): ReopenableDoc[] {
  return documents().map((d) => ({
    path: d.drawing.filePath ?? null,
    modified: d.drawing.modified,
    label: documentLabel(d.drawing),
  }));
}

/**
 * Save every modified drawing that HAS a path, through its own session.
 *
 * ⚠⚠ **`session.run(saveCommand)` per document, not a new save routine.** Each
 * document owns its session and its version log, and SAVE writes both — so the
 * one honest way to save five drawings is to run the command five times, once
 * per session. A save-all that serialised them itself would be a second
 * implementation of §11's save, and the version log is exactly the part it would
 * get wrong.
 *
 * ⚠ Sequential and awaited, for `openCommand`'s reason: each is IO, and
 * interleaving five writes is a race waiting for the first piece of shared state.
 */
async function saveAllNamed(): Promise<void> {
  const def = registry.get("file.save");
  if (!def) return;
  for (const d of documents()) {
    if (!d.drawing.modified || !d.drawing.filePath) continue;
    await d.session.run(def);
  }
}

/**
 * Remember what to reopen, then hand over to the installer.
 *
 * ⚠⚠ **The flush is load-bearing.** Settings are written on a 400 ms debounce,
 * and the next thing this function does is replace the process. Without
 * `flushSettings` the list would be written into a file that never reached the
 * disk, and it would look like the update forgetting the drawings rather than
 * like a race.
 */
async function rememberAndRestart(install: () => Promise<void>): Promise<void> {
  useSettingsStore.getState().setDrafting({ reopenAfterUpdate: pathsToReopen(openDocs()) });
  await flushSettings();
  await install();
}

/** ⚠ The ONE place this product's URLs live — see `draftHost`. */
const DOWNLOAD_URL = draftHost.downloadUrl;

export function UpdatePanel({ onClose }: { onClose: () => void }) {
  // ⚠ A modal for the keyboard too: focus in on open, Tab kept inside, focus back on close (`ui/common/modalFocus.ts`).
  const frameRef = useRef<HTMLDivElement | null>(null);
  useModalFocus(frameRef);
  const text = panelText();
  const stage = useUpdaterStore((s) => s.stage);
  const version = useUpdaterStore((s) => s.version);
  const notes = useUpdaterStore((s) => s.notes);
  const bytesTotal = useUpdaterStore((s) => s.bytesTotal);
  const bytesDone = useUpdaterStore((s) => s.bytesDone);
  const error = useUpdaterStore((s) => s.error);
  /**
   * ⚠ Read from the HOST, not from the store's stage. How the build was
   * installed is a fact about the process; the stage is a fact about a check.
   */
  const source = sourceOf(useUpdaterStore.getState().host);
  const startDownload = useUpdaterStore((s) => s.startDownload);
  const dismiss = useUpdaterStore((s) => s.dismiss);
  const host = useUpdaterStore((s) => s.host);

  /**
   * The unsaved-changes prompt (§5: *"Documents with unsaved changes prompt
   * first"*), held as the LIST rather than a boolean so the drafter is told
   * which drawings — "you have unsaved changes" over six open tabs is a warning
   * nobody can act on.
   */
  const [unsaved, setUnsaved] = useState<ReopenableDoc[] | null>(null);
  /** Set while the save-all is running, so the buttons cannot be clicked twice. */
  const [saving, setSaving] = useState(false);

  /**
   * Everything the vendored status view needs, assembled once and spread into
   * both halves.
   *
   * ⚠ `UpdateStatusBody` and `UpdateStatusFooter` are separate exports rather
   * than one component because the DOCUMENT prompt replaces both — that is the
   * seam this panel was split on, and it is why the modal shell stayed here.
   */
  const status: UpdateStatusProps = {
    text,
    stage,
    source,
    installedVersion: VERSION.display,
    offeredVersion: version ?? null,
    notes: notes ?? null,
    bytesTotal,
    bytesDone,
    error: error ?? null,
    downloadUrl: DOWNLOAD_URL,
    // ⚠ Draft's `.btn` is NEUTRAL and its accent is `.btn.btn-primary`
    // (tokens.css, 2026-08-13, by decision: a primary needs something to stand
    // out from). Redline's `.btn` IS the accent and it deleted `btn-primary`,
    // so this cannot live in the module. See `affirmingButtonClass`.
    affirmingButtonClass: "btn btn-primary",
    // ⚠ Draft's `.btn` IS the neutral form — it folded `.tool`'s look in on
    // 2026-08-13. Redline and Sequence keep `.tool` neutral and put the accent
    // on `.btn`, so this pair is host-mapped rather than assumed.
    neutralButtonClass: "btn",
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** "Later" — §5's other button. Closes; the offer and its clock both stand. */
  const later = () => {
    dismiss();
    onClose();
  };

  /**
   * ⚠⚠ **Two clicks, deliberately, and this is the one design decision in the
   * file.** §5 names the button "Install and restart", and it also says *never
   * restart without consent*. Those pull apart the moment the download takes
   * time: a click made four minutes ago, before the drafter went back to work,
   * is thin consent for the application vanishing underneath them.
   *
   * So the first click consents to DOWNLOADING — in the background, panel
   * closable, nothing blocked, exactly as §5 requires — and the restart asks
   * again when it is actually about to happen. That is also what makes the
   * `ready` stage and `indicatorLabel`'s "Update ready — restart to install"
   * mean something rather than flash past.
   */
  const beginDownload = () => void startDownload();

  const restart = () => {
    const docs = openDocs();
    if (hasUnsavedWork(docs)) {
      setUnsaved(docs);
      return;
    }
    void rememberAndRestart(() => host.installAndRestart());
  };

  /** "Save all and restart" — only offered when it can be kept. */
  const saveAndRestart = () => {
    setSaving(true);
    void saveAllNamed()
      .then(() => rememberAndRestart(() => host.installAndRestart()))
      .finally(() => setSaving(false));
  };

  const title = updatePanelTitle({ stage, offeredVersion: version ?? null, text });

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={frameRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={text.ariaDialog}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-head">
          <strong>{title}</strong>
        </header>

        <div className="modal-body">
          {unsaved ? (
            <section>
              {/*
                §5's prompt. It refuses by DEFAULT and names the drawings — the
                restart is what discards the work, so this is the last moment
                anything can say so.

                ⚠ There is no "save them all and restart" button, and that is a
                gap written down rather than papered over: Draft has no save-all
                (`file.save` saves the ACTIVE document), and building a
                multi-document save inside the updater would be a second
                implementation of §11's save — the exact thing §0.1 strikes.
              */}
              <h4>{t("updater.panel.unsavedChanges")}</h4>
              {needSaving(unsaved).length > 0 && (
                <>
                  <p>
                    {tPlural("updater.panel.willBeSaved", needSaving(unsaved).length)}
                  </p>
                  <ul>
                    {needSaving(unsaved).map((d) => (
                      <li key={d.path}>{d.label}</li>
                    ))}
                  </ul>
                </>
              )}
              {/*
                ⚠⚠ The drawings that CANNOT be saved without a question, named
                separately and never mixed in with the ones that can. "Save all"
                is disabled while any of these is listed, because a button that
                saved four of five and restarted is the exact failure this
                prompt exists to prevent.
              */}
              {cannotBeSaved(unsaved).length > 0 && (
                <>
                  <p>
                    {tPlural("updater.panel.neverSaved", cannotBeSaved(unsaved).length)}
                  </p>
                  <ul>
                    {cannotBeSaved(unsaved).map((d) => (
                      <li key={d.label}>{d.label}</li>
                    ))}
                  </ul>
                  {/*
                    ⚠ `it` / `them` is a PLURAL, not a ternary in the markup —
                    the two English words are one grammatical choice and other
                    languages make it differently. ⚠ `SAVEAS` arrives as a
                    parameter and stays CANONICAL: it is a word the drafter
                    types, and the parser does not know a translation of it.
                  */}
                  <p className="hint">
                    {tPlural("updater.panel.giveAName", cannotBeSaved(unsaved).length, {
                      command: "SAVEAS",
                    })}
                  </p>
                </>
              )}
              <p className="hint">{t("updater.panel.willReopen")}</p>
            </section>
          ) : (
            <UpdateStatusBody {...status} />
          )}
        </div>

        {/*
          ⚠ **`nowrap`, and it is a defect found by LOOKING rather than by
          reasoning.** `.modal` is 420px and the footer carries a sentence and
          two buttons; "Install and restart" broke across two lines inside a
          28px-high button and spilled out of it. Nothing failed — the panel
          rendered, the click worked, and the suite was green over it. The hint
          beside it is the flexible thing in that row and wraps instead, which
          is what it should have been doing all along.
        */}
        <footer className="modal-foot" style={{ whiteSpace: "nowrap" }}>
          {unsaved ? (
            <>
              <span className="spacer" />
              <button className="btn" disabled={saving} onClick={() => setUnsaved(null)}>
                {t("updater.panel.cancel")}
              </button>
              {/*
                ⚠ Still offered, and still not the primary. A drafter who means
                to throw the changes away should be able to, and should have to
                read the word "discard" to do it.
              */}
              <button
                className="btn"
                disabled={saving}
                onClick={() => void rememberAndRestart(() => host.installAndRestart())}
              >
                {t("updater.panel.restartAndDiscard")}
              </button>
              <button
                className="btn btn-primary"
                // Disabled rather than hidden while an unnamed drawing is dirty,
                // with the list above saying which — a button that vanishes
                // teaches nothing about how to bring it back.
                disabled={saving || !canSaveEverything(unsaved)}
                onClick={saveAndRestart}
              >
                {saving ? t("updater.panel.saving") : t("updater.panel.saveAllAndRestart")}
              </button>
            </>
          ) : (
            <UpdateStatusFooter
              {...status}
              onLater={later}
              onBeginDownload={beginDownload}
              onRestart={restart}
            />
          )}
        </footer>
      </div>
    </div>
  );
}
