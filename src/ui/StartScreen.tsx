import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useModalFocus } from "./common/modalFocus";
import { registry } from "../commands/registry";
import { preselectOpenPath } from "../commands/file/fileCommands";
import { loadRecent } from "../commands/file/recentFiles";
import { bus } from "../ipc/bus";
import { isBrowserPath } from "../ipc/browserFiles";
import { logLines, subscribeLog } from "../state/commandLog";
import { shellDocument, setPendingNewMode, syncDefaultDrawingUnits } from "../state/documents";
import { SAMPLE_PROJECTS, SHOWCASE_SAMPLE_IDS, openSampleProject, type SampleProjectId } from "../io/sampleProjects";
import { workspaceModes } from "../engine/workspaceModes";
import { useUpdaterStore } from "../state/updaterStore";
import { indicatorLabel, type UpdateState } from "../updater/core/policy";
import { updaterText } from "../updater/updaterText";
import type { StringKey } from "../i18n/catalog";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import { failureText } from "../failureText";
import {
  OFFERED_LANGUAGES,
  effectiveLanguage,
  ensureLanguageLoaded,
} from "../i18n/localeMeta";
import { useSettingsStore } from "../state/settingsStore";
import { languageLabel } from "./languageLabel";
import { Select } from "./common/Select";
const CollabPanel = lazy(() =>
  import("./panels/CollabPanel").then((m) => ({ default: m.CollabPanel })),
);
import { getStoredServerSession, onServerAuthChange, wsToHttpBase } from "../net/serverAuth";
import { currentDraftSpace, onDraftSpaceChange } from "../commands/version/draftSpaceCommand";

/**
 * What the window shows with no drawing open (decided 2026-09-02: *there should
 * be a state with no drawing open; closing a drawing used to open a new blank
 * one automatically*).
 *
 * ⚠⚠ **Ribbon, panels, command line and status bar are all ABSENT, not
 * disabled** — the choice made between the three shapes offered, and the right
 * one: every one of those surfaces acts on a drawing, and a full toolbar over
 * nothing reads as a bug rather than as a state.
 *
 * ⚠⚠ **Every button is a DOOR onto a command that already exists** — `NEW`, and
 * `OPEN` with or without a path preselected. That is `GraphRail`'s rule and
 * §11.1's, and it matters more here than anywhere: a start screen that opened a
 * file itself would be a second implementation of `OPEN` reached only from the
 * one state where nothing else can correct it.
 *
 * ⚠⚠ **It reads its OWN recent list, and the first version took one as a prop.**
 * That looked right — the shell already holds the list for `FileDialog` — and it
 * was silently broken: this is a dockview PANEL, and the components map that
 * builds it is memoised on `[]`, so the panel closed over the empty array from
 * the render before `loadRecent()` resolved. The recent list never appeared, and
 * nothing failed. **Found by driving; there is no test that can see a dockview
 * panel's closure.**
 *
 * ⚠ The "two readers would disagree" worry the prop was there for does not
 * apply: both read the same FILE through `loadRecent`, and both re-read on
 * `recent:changed`. What they must not do is keep separate copies, and neither
 * does.
 */
export function StartScreen() {
  useLanguage();
  const language = useSettingsStore((s) => s.drafting.language);
  const [recent, setRecent] = useState<readonly string[]>([]);
  useEffect(() => {
    const refresh = () => void loadRecent().then(setRecent).catch(() => {});
    refresh();
    return bus.on("recent:changed", refresh);
  }, []);
  /**
   * ⚠⚠ **The SHELL document's session, and the first version built its own.**
   * That looked harmless — the two commands here make the document they need —
   * and it quietly put this panel outside §11.9's gate: `runsWithoutADrawing` is
   * enforced by comparing the session's drawing against the shell's, so a
   * private scratch drawing matched nothing and every command would have been
   * allowed to draw into it. Only New and Open are offered today, which is the
   * only reason it was latent rather than a defect.
   *
   * ⚠ One session also means one command log and one place a refusal lands,
   * rather than two that agree by accident.
   */
  const session = shellDocument()?.session ?? null;

  /**
   * The last thing a command said, since there is no command line to say it on.
   *
   * ⚠ Read from the shared LOG rather than from a callback of our own: the shell
   * session already writes there, and a second echo path would be a second
   * record of the same sentence.
   */
  useSyncExternalStore(subscribeLog, logLines);
  const [runId, setRunId] = useState(0);
  const said = lastRefusal(runId);

  const run = (id: string, before?: () => void) => {
    const def = registry.get(id);
    if (!def || !session) return;
    // ⚠ The mark moves forward so only what THIS run says is shown; the log
    // itself keeps everything, which is what the command line will show once a
    // drawing is open.
    setRunId(logLines().length);
    before?.();
    void session.run(def); // void-safe: session.run — see sessionRunNeverRejects.test.ts
  };

  const [busySample, setBusySample] = useState<SampleProjectId | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [examplesOpen, setExamplesOpen] = useState(false);
  const [collabOpen, setCollabOpen] = useState(false);
  const [, setCollabTick] = useState(0);
  const examplesRef = useRef<HTMLDivElement>(null);
  const collabRef = useRef<HTMLDivElement>(null);
  useModalFocus(examplesRef, { open: examplesOpen });
  useModalFocus(collabRef, { open: collabOpen });

  useEffect(() => {
    const offAuth = onServerAuthChange(() => setCollabTick((n) => n + 1));
    const offSpace = onDraftSpaceChange(() => setCollabTick((n) => n + 1));
    return () => {
      offAuth();
      offSpace();
    };
  }, []);

  useEffect(() => {
    if (!collabOpen) return;
    const onCollabKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setCollabOpen(false);
      }
    };
    window.addEventListener("keydown", onCollabKey);
    return () => window.removeEventListener("keydown", onCollabKey);
  }, [collabOpen]);

  const collabServerUrl = useSettingsStore((s) => s.drafting.collabServerUrl);
  const collabSession = getStoredServerSession(wsToHttpBase(collabServerUrl.trim() || "http://localhost:8080"));
  const collabSpace = currentDraftSpace();
  const shellDoc = shellDocument();

  useEffect(() => {
    if (!examplesOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setExamplesOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [examplesOpen]);

  const showcaseSamples = SAMPLE_PROJECTS.filter((s) => SHOWCASE_SAMPLE_IDS.includes(s.id));

  const handleOpenSample = (id: SampleProjectId) => {
    setBusySample(id);
    setSampleError(null);
    void openSampleProject(id)
      .then((res) => {
        if (!res.ok) setSampleError(res.error);
        else setExamplesOpen(false);
      })
      .catch((err) => setSampleError(failureText(err)))
      .finally(() => setBusySample(null));
  };

  const button = {
    display: "block",
    width: "100%",
    textAlign: "start",
    font: "13px system-ui, sans-serif",
    padding: "9px 14px",
    marginBottom: 6,
    background: "var(--bg-panel)",
    color: "var(--text, #e4e9ee)",
    border: "1px solid var(--border, #2a2d33)",
    borderRadius: 4,
    cursor: "pointer",
  } as const;

  const recentRow = {
    ...button,
    background: "transparent",
    border: "1px solid transparent",
    padding: "6px 14px",
    marginBottom: 0,
    // ⚠ The NAME first and the path after it, dimmed. A row that led with
    // `/home/…/…/…/plan.amdr` looks identical to every other row until its very
    // last few characters, which is the part a drafter is scanning for.
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  } as const;

  return (
    <div
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: "var(--bg-app, #14161a)",
        color: "var(--text, #e4e9ee)",
        font: "13px/1.5 system-ui, -apple-system, Segoe UI, sans-serif",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          flex: "1 1 auto",
          minHeight: 0,
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "center",
          // ⚠ Scrolls rather than clipping. A long recent list in a short window
          // would otherwise put Open below the fold with nothing to reach it.
          overflow: "auto",
          padding: "8px 16px 40px",
        }}
      >
        <div style={{ width: 520, maxWidth: "100%", margin: "auto 0", padding: "12px 0" }}>
        <div style={{ font: "22px/1.3 system-ui, sans-serif", marginBottom: 4 }}>
          {t("start.title")}
        </div>
        <div style={{ color: "var(--text-dim, #9aa0a6)", marginBottom: 26 }}>
          {t("start.subtitle")}
        </div>

        <button type="button" style={button} onClick={() => run("file.new", () => setPendingNewMode("drafting"))}>
          {t("start.new")}
        </button>
        <button type="button" style={button} onClick={() => run("file.open")}>
          {t("start.open")}
        </button>
        <StartUpdateButton base={button} />
        <button
          type="button"
          data-testid="start-examples-btn"
          style={button}
          onClick={() => setExamplesOpen(true)}
        >
          {t("start.examplesButton")}
        </button>
        <button
          type="button"
          data-testid="start-collab-btn"
          style={{ ...button, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}
          onClick={() => setCollabOpen(true)}
        >
          <span>{t("start.collabButton")}</span>
          {(collabSpace || collabSession) && (
            <span style={{ fontSize: 11, color: "var(--accent)", whiteSpace: "nowrap" }}>
              {collabSpace ? collabSpace.title : collabSession!.identity}
            </span>
          )}
        </button>

        <div className="start-workflows-heading">{t("start.workflowsHeading")}</div>
        <div className="start-workflows">
          {workspaceModes().map((m) => (
            <button
              key={m.id}
              type="button"
              className={`start-workflow-card${m.available ? "" : " is-unavailable"}`}
              data-workspace-mode={m.id}
              disabled={!m.available}
              title={
                m.available
                  ? t("start.newFormat", { ext: m.defaultDocKind })
                  : t("start.comingSoon")
              }
              onClick={() =>
                run(m.defaultDocKind === "ambd" ? "file.newBim" : "file.new", () =>
                  setPendingNewMode(m.id),
                )
              }
            >
              <div className="start-workflow-top">
                <span className="start-workflow-title">{t(m.labelKey as StringKey)}</span>
                <span className="start-workflow-badge" dir={m.available ? "ltr" : undefined} style={{ unicodeBidi: "isolate" }}>
                  {m.available ? `.${m.defaultDocKind}` : t("start.comingSoon")}
                </span>
              </div>
              <div className="start-workflow-desc">{t(m.descriptionKey as StringKey)}</div>
            </button>
          ))}
        </div>

        {collabOpen && shellDoc && (
          <div
            className="modal-backdrop"
            data-testid="start-collab-modal"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setCollabOpen(false);
            }}
          >
            <div
              className="modal"
              ref={collabRef}
              role="dialog"
              aria-modal="true"
              aria-label={t("start.collabModalTitle")}
              style={{ width: 460, maxWidth: "calc(100vw - 32px)", maxHeight: "calc(100vh - 48px)", display: "flex", flexDirection: "column" }}
            >
              <div className="modal-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>{t("start.collabModalTitle")}</span>
                <button type="button" className="btn-sm" onClick={() => setCollabOpen(false)} aria-label={t("dialog.close")}>
                  ×
                </button>
              </div>
              <div className="modal-body" style={{ overflowY: "auto", padding: 0, flex: "1 1 auto", minHeight: 0 }}>
                <Suspense fallback={null}>
                  <CollabPanel
                    drawing={shellDoc.drawing}
                    session={shellDoc.session}
                    standalone
                    onDrawingOpened={() => setCollabOpen(false)}
                  />
                </Suspense>
              </div>
            </div>
          </div>
        )}

        {examplesOpen && (
          <div
            className="modal-backdrop"
            data-testid="start-examples-modal"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setExamplesOpen(false);
            }}
          >
            <div
              className="modal"
              ref={examplesRef}
              role="dialog"
              aria-modal="true"
              aria-label={t("start.examplesModalTitle")}
              style={{ width: 540, maxWidth: "calc(100vw - 32px)", maxHeight: "calc(100vh - 48px)", display: "flex", flexDirection: "column" }}
            >
              <div className="modal-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>{t("start.examplesModalTitle")}</span>
                <button
                  type="button"
                  className="btn-sm"
                  aria-label={t("sunDialog.close")}
                  onClick={() => setExamplesOpen(false)}
                >
                  ×
                </button>
              </div>
              <div className="modal-body" style={{ overflowY: "auto", padding: "12px 16px" }}>
                <div className="start-workflows" data-testid="start-sample-cards">
                  {showcaseSamples.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      className="start-workflow-card"
                      data-sample-id={sample.id}
                      disabled={busySample !== null}
                      onClick={() => handleOpenSample(sample.id)}
                    >
                      <div className="start-workflow-top">
                        <span className="start-workflow-title">{t(sample.titleKey)}</span>
                        <span className="start-workflow-badge" dir="ltr" style={{ unicodeBidi: "isolate" }}>{sample.badge}</span>
                      </div>
                      <div className="start-workflow-desc">{t(sample.descKey)}</div>
                    </button>
                  ))}
                </div>
                {sampleError && (
                  <div style={{ color: "var(--danger, #e5484d)", fontSize: 12, marginTop: 8 }}>
                    {sampleError}
                  </div>
                )}
              </div>
              <div className="modal-foot" style={{ display: "flex", justifyContent: "flex-end" }}>
                <button type="button" onClick={() => setExamplesOpen(false)}>
                  {t("sunDialog.close")}
                </button>
              </div>
            </div>
          </div>
        )}

        {said && (
          <div
            style={{
              padding: "8px 14px",
              marginTop: 10,
              borderRadius: 4,
              border: "1px solid var(--border, #2a2d33)",
              color: "var(--danger, #e06c75)",
              font: "12px system-ui, sans-serif",
            }}
          >
            {said}
          </div>
        )}

        {recent.length > 0 && (
          <>
            <div
              style={{
                font: "10.5px system-ui, sans-serif",
                letterSpacing: "0.09em",
                textTransform: "uppercase",
                color: "var(--text-dim, #9aa0a6)",
                margin: "24px 0 6px",
                padding: "0 14px",
              }}
            >
              {t("start.recent")}
            </div>
            {recent.map((path) => (
              <button
                key={path}
                type="button"
                style={recentRow}
                title={isBrowserPath(path) ? fileName(path) : path}
                onClick={() => run("file.open", () => preselectOpenPath(path))}
              >
                {fileName(path)}
                {/*
                  ⚠ Only when the path says something the NAME does not. Found by
                  driving: the preview saves to a bare `dev-preview.amdr` with no
                  directory, and the row rendered
                  "dev-preview.amdrdev-preview.amdr" — the name twice, reading as
                  a rendering bug rather than as a file.
                */}
                {/*
                  ⚠ Nor for a browser's TOKEN (WEB_SCOPE W3): `fsa:mfx3k1/Plan.amdr`
                  is an identity, not a place, and says nothing the name has not.
                */}
                {fileName(path) !== path && !isBrowserPath(path) && (
                  <span
                    style={{
                      color: "var(--text-dim, #9aa0a6)",
                      marginInlineStart: "0.8em",
                      font: "11px system-ui, sans-serif",
                    }}
                  >
                    {path}
                  </span>
                )}
              </button>
            ))}
          </>
        )}
      </div>
      </div>
      <div
        style={{
          order: -1,
          flex: "0 0 auto",
          display: "flex",
          justifyContent: "flex-end",
          padding: "12px 18px 0",
        }}
      >
        <div
          data-start-language-bar
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: 12,
          }}
        >
          <span style={{ color: "var(--text-dim, #9aa0a6)" }}>{t("settings.language.label")}</span>
          <Select
            ariaLabel={t("settings.language.label")}
            value={effectiveLanguage(language)}
            options={OFFERED_LANGUAGES.map((l) => ({ value: l.tag, label: languageLabel(l) }))}
            onChange={(raw) => {
              const next = effectiveLanguage(raw);
              void ensureLanguageLoaded(next).catch(() => {});
              useSettingsStore.getState().setDrafting({ language: next });
              syncDefaultDrawingUnits();
            }}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * The update offer, as a button beside New and Open (decided 2026-10-01: *the
 * update offer should be a blue button next to New and Open on the start-up
 * screen whenever there is a new version*, for all three apps).
 *
 * ⚠⚠ **The SAME decision the status bar reads, not a second one.** It shows
 * exactly when `indicatorLabel` has something to say, from the same store the
 * `StatusBar` indicator reads, so the two cannot disagree about whether there is
 * an offer. No offer, a check in flight and a failed check all render nothing.
 *
 * ⚠ The accent colour, never danger: nothing has failed.
 *
 * ⚠⚠ **The WORDING is shared with Redline and Sequence (decided 2026-10-01: both
 * the version and the percentage done, on all three):** "Update to 0.6.6", then
 * "Downloading 0.6.6… 40%", then "Restart to update". The percentage is rounded
 * exactly as `indicatorLabel` rounds it, so this button and the status bar never
 * show different numbers. With no size known, the label has no percentage
 * rather than "NaN%". `startUpdateLabel` holds the rule.
 *
 * ⚠ Draft-only. The start screen is not in the portable `ui/common/` set;
 * Redline and Sequence build the same button in their own start screens.
 */
export function StartUpdateButton({ base }: { base: React.CSSProperties }) {
  const state = useUpdaterStore();
  if (indicatorLabel(state, updaterText()) === null) return null;
  const text = startUpdateLabel(state);
  return (
    <button
      type="button"
      className="start-update"
      style={{
        ...base,
        background: "var(--accent, #a78bfa)",
        color: "var(--accent-fg, #ffffff)",
        borderColor: "var(--accent, #a78bfa)",
        fontWeight: 600,
      }}
      onClick={() => bus.emit("updater:open", {})}
    >
      {text}
    </button>
  );
}

/** The start-screen button's label for each stage of an offer. */
export function startUpdateLabel(state: UpdateState): string {
  const version = state.version;
  switch (state.stage) {
    case "downloading": {
      if (state.bytesTotal && state.bytesTotal > 0) {
        const percent = Math.min(100, Math.round((state.bytesDone / state.bytesTotal) * 100));
        return version
          ? t("start.downloadingPercent", { version, percent })
          : t("start.downloadingPercentNoVersion", { percent });
      }
      return version ? t("start.downloading", { version }) : t("start.downloadingNoVersion");
    }
    case "ready":
      return t("start.restartToUpdate");
    default:
      return version ? t("start.update", { version }) : t("start.updateNoVersion");
  }
}

/**
 * The last segment of a path.
 *
 * ⚠ Both separators, because a recent list can hold a path written on the other
 * platform — a drawing opened from a share, or a settings file carried across.
 */
const fileName = (path: string): string => path.split(/[/\\]/).pop() ?? path;

/**
 * The first refusal a command has echoed since `from` — the only thing this
 * screen shows, because it is the only thing a drafter cannot otherwise see.
 *
 * ⚠ ERRORS only. The ordinary running commentary belongs on the command line,
 * which is a click away; a start screen that narrated every step would be a
 * second command line with none of its behaviour.
 */
function lastRefusal(from: number): string | null {
  const lines = logLines();
  for (let i = lines.length - 1; i >= from; i--) {
    if (lines[i].kind === "error") return lines[i].text;
  }
  return null;
}
