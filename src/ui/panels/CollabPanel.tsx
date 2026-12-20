import { useEffect, useReducer, useState, type ReactNode } from "react";
import { t, tPlural } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { bus } from "../../ipc/bus";
import { draftHost } from "../../licensing/draftHost";
import { discoverLanServers, hasTauri } from "../../ipc/commands";
import { registry } from "../../commands/registry";
import type { CommandContext } from "../../commands/types";
import type { CommandSession } from "../../commands/session";
import { errorText } from "../../commands/errorText";
import type { Drawing } from "../../engine/scene/drawing";
import { historyFor } from "../../engine/commands/historyFor";
import { useSettingsStore } from "../../state/settingsStore";
import {
  buildBrowserLoginUrl,
  clearStoredServerSession,
  getStoredServerSession,
  listServerAuthSessions,
  logoutOtherServerSessions,
  logoutServerAuth,
  onServerAuthChange,
  parseConnectUri,
  wsToHttpBase,
  type ServerAuthActiveSession,
  type ServerInfo,
} from "../../net/serverAuth";
import { currentPeers, currentShare, onPresenceChange, onShareChange } from "../../commands/version/shareCommands";
import { PeerRosterSection } from "./collab/PeerRosterSection";
import { ServerCloudCard } from "./collab/ServerCloudCard";
import { CloudHubSection } from "./collab/CloudHubSection";
import { SuiteActivitySection } from "./collab/SuiteActivitySection";
import { buildRedlineHandoffUrls } from "../../net/redlineClient";
import { extractParameterPairs, readSequenceSheet } from "../../net/sequenceClient";
import {
  diffSequenceParams,
  diffSequenceTable,
  type SequenceParamDiffResult,
  type SequenceTableDiffResult,
} from "../../commands/annotate/sequenceSyncCommand";
import type { TableEntity } from "../../engine/scene/entity";
import {
  currentDraftSpace,
  leaveActiveDraftSpace,
  onDraftSpaceChange,
  openDraftSpaceDrawing,
  refreshDraftSpace,
} from "../../commands/version/draftSpaceCommand";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";

const FALLBACK_SERVER_URL = "http://localhost:8080";
const DRAFT_APP_REDIRECT = "amalgative-draft://auth";

function runRegistered(session: CommandSession, commandId: string): void {
  const def = registry.get(commandId);
  if (def) void session.run(def).catch((err) => session.echo(t("collabPanel.error", { detail: errorText(err) }), "error"));
}

function SectionBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="collab-section">
      <div className="collab-section-title">{title}</div>
      {children}
    </div>
  );
}

/**
 * Collaboration panel — Server authentication (`SERVERAUTH`), live drawing
 * sharing (`SHARE`/`UNSHARE`), Draft Spaces (`DRAFTSPACE`), checkpoints
 * (`VCOMPACT`), and collaboration settings in one dockable surface.
 */
export function CollabPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const menu = usePanelMenu();

  const collabServerUrl = useSettingsStore((s) => s.drafting.collabServerUrl);
  const collabDisplayName = useSettingsStore((s) => s.drafting.collabDisplayName);
  const collabAutoCheckpoint = useSettingsStore((s) => s.drafting.collabAutoCheckpoint);
  const collabShowCursors = useSettingsStore((s) => s.drafting.collabShowCursors);
  const linkedPlanroomCode = useSettingsStore((s) => s.drafting.linkedPlanroomCode);
  const linkedPlanroomFolder = useSettingsStore((s) => s.drafting.linkedPlanroomFolder);
  const linkedSequenceRoomId = useSettingsStore((s) => s.drafting.linkedSequenceRoomId);
  const linkedSequenceSheetId = useSettingsStore((s) => s.drafting.linkedSequenceSheetId);

  const [serverDraft, setServerDraft] = useState(collabServerUrl);
  const [nameDraft, setNameDraft] = useState(collabDisplayName);
  const [prCodeDraft, setPrCodeDraft] = useState(linkedPlanroomCode);
  const [prFolderDraft, setPrFolderDraft] = useState(linkedPlanroomFolder);
  const [seqRoomDraft, setSeqRoomDraft] = useState(linkedSequenceRoomId);
  const [seqSheetDraft, setSeqSheetDraft] = useState(linkedSequenceSheetId);
  useEffect(() => setServerDraft(collabServerUrl), [collabServerUrl]);
  useEffect(() => setNameDraft(collabDisplayName), [collabDisplayName]);
  useEffect(() => setPrCodeDraft(linkedPlanroomCode), [linkedPlanroomCode]);
  useEffect(() => setPrFolderDraft(linkedPlanroomFolder), [linkedPlanroomFolder]);
  useEffect(() => setSeqRoomDraft(linkedSequenceRoomId), [linkedSequenceRoomId]);
  useEffect(() => setSeqSheetDraft(linkedSequenceSheetId), [linkedSequenceSheetId]);

  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => drawing.subscribe(bump), [drawing]);
  useEffect(() => onShareChange(bump), []);
  useEffect(() => onPresenceChange(bump), []);
  useEffect(() => onDraftSpaceChange(bump), []);
  useEffect(() => onServerAuthChange(bump), []);

  const [sessions, setSessions] = useState<readonly ServerAuthActiveSession[] | null>(null);
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [seqPreviewBusy, setSeqPreviewBusy] = useState(false);
  const [seqPreviewError, setSeqPreviewError] = useState<string | null>(null);
  const [seqPreview, setSeqPreview] = useState<{
    sheetTitle: string;
    tableDiff: SequenceTableDiffResult;
    paramDiff: SequenceParamDiffResult;
  } | null>(null);

  const activeServer = wsToHttpBase(collabServerUrl.trim() || FALLBACK_SERVER_URL);
  const storedSession = getStoredServerSession(activeServer);
  const share = currentShare();
  const peers = share ? currentPeers() : [];
  const space = currentDraftSpace();
  const currentBranch = session.versions.branch();

  const applyServerUrl = (url: string) => {
    const cleaned = url.trim();
    useSettingsStore.getState().setDrafting({ collabServerUrl: cleaned });
    setServerDraft(cleaned);
    setSessions(null);
    setStatusError(null);
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const rawConnect = new URLSearchParams(window.location.search).get("connect");
    if (!rawConnect) return;
    const parsed = parseConnectUri(rawConnect);
    if (parsed) {
      applyServerUrl(parsed.serverUrl);
    }
  }, []);

  const saveServerUrl = () => {
    applyServerUrl(serverDraft);
  };

  const saveDisplayName = () => {
    useSettingsStore.getState().setDrafting({ collabDisplayName: nameDraft.trim() });
  };

  const openBrowserLogin = async () => {
    setStatusError(null);
    try {
      await draftHost.openExternal(buildBrowserLoginUrl(activeServer, DRAFT_APP_REDIRECT));
      session.echo(t("serverAuth.echo.browserOpened", { url: buildBrowserLoginUrl(activeServer, DRAFT_APP_REDIRECT) }));
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    }
  };

  const loadSessions = async () => {
    if (!storedSession) return;
    setBusy(true);
    setStatusError(null);
    try {
      const list = await listServerAuthSessions(activeServer, storedSession.token);
      setSessions(list);
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setBusy(false);
    }
  };

  const signOutOthers = async () => {
    if (!storedSession) return;
    setBusy(true);
    setStatusError(null);
    try {
      const res = await logoutOtherServerSessions(activeServer, storedSession.token);
      session.echo(tPlural("serverAuth.echo.signedOutOthers", res.revoked));
      const list = await listServerAuthSessions(activeServer, storedSession.token);
      setSessions(list);
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setBusy(true);
    setStatusError(null);
    try {
      if (storedSession) {
        try {
          await logoutServerAuth(activeServer, storedSession.token);
        } catch {
          // Clear local session even if the token has already expired server-side.
        }
        clearStoredServerSession(activeServer);
      }
      setSessions(null);
      session.echo(t("serverAuth.echo.signedOut"));
    } finally {
      setBusy(false);
    }
  };

  const refreshSpaceNow = async () => {
    if (!space) return;
    setBusy(true);
    setStatusError(null);
    try {
      await refreshDraftSpace(space);
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setBusy(false);
    }
  };

  const joinSpaceDrawing = async (drawingId: string) => {
    if (!space) return;
    setBusy(true);
    setStatusError(null);
    try {
      const ctxLike: CommandContext = {
        drawing,
        history: historyFor(drawing),
        versions: session.versions,
        idle: session.idle,
        echo: session.echo.bind(session),
        whenIdle: (fn: () => void) => {
          fn();
        },
        getString: async () => ({ kind: "cancelled" }),
        getNumber: async () => ({ kind: "cancelled" }),
        getPoint: async () => ({ kind: "cancelled" }),
        getSelection: async () => ({ kind: "cancelled" }),
        modify: () => {},
      } as unknown as CommandContext;
      await openDraftSpaceDrawing(ctxLike, space, drawingId);
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setBusy(false);
    }
  };

  const previewSequenceSync = async () => {
    const roomId = seqRoomDraft.trim();
    if (!roomId || !storedSession) return;
    setSeqPreviewBusy(true);
    setSeqPreviewError(null);
    try {
      const snap = await readSequenceSheet(activeServer, storedSession.token, {
        roomId,
        sheetId: seqSheetDraft.trim(),
      });
      const firstTable = ([...drawing.all()].find((e) => e.type === "table") as TableEntity | undefined) ?? null;
      const tableDiff = diffSequenceTable(firstTable, snap);
      const paramDiff = diffSequenceParams(drawing, extractParameterPairs(snap));
      setSeqPreview({
        sheetTitle: snap.title || snap.sheetId,
        tableDiff,
        paramDiff,
      });
    } catch (err) {
      setSeqPreview(null);
      setSeqPreviewError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setSeqPreviewBusy(false);
    }
  };

  return (
    <div className="views-panel collab-panel" onContextMenu={menu.open} style={{ overflowY: "auto" }}>
      <PanelMenu
        anchor={menu.anchor}
        onClose={menu.close}
        items={panelLevelItems(session, "collab")}
      />

      {statusError && (
        <div style={{ padding: "6px 10px", fontSize: 12, color: "var(--danger, #e5534b)", borderBottom: "1px solid var(--border)" }}>
          {statusError}
        </div>
      )}

      <SectionBox title={t("collabPanel.section.account")}>
        <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("collabPanel.label.serverUrl")}</span>
          <div className="collab-field-row">
            <input
              type="text"
              className="field collab-input"
              value={serverDraft}
              placeholder={FALLBACK_SERVER_URL}
              onChange={(e) => setServerDraft(e.target.value)}
              onBlur={saveServerUrl}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveServerUrl();
              }}
            />
            <button
              type="button"
              className="collab-btn"
              title={t("collabPanel.button.save")}
              onClick={saveServerUrl}
            >
              {t("collabPanel.button.save")}
            </button>
          </div>
        </label>

        <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("collabPanel.label.displayName")}</span>
          <div className="collab-field-row">
            <input
              type="text"
              className="field collab-input"
              value={nameDraft}
              placeholder={t("collabPanel.placeholder.displayName")}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={saveDisplayName}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveDisplayName();
              }}
            />
            <button
              type="button"
              className="collab-btn"
              title={t("collabPanel.button.save")}
              onClick={saveDisplayName}
            >
              {t("collabPanel.button.save")}
            </button>
          </div>
        </label>

        <div style={{ fontSize: 11, color: storedSession ? "var(--text)" : "var(--text-dim)" }}>
          {storedSession
            ? t("collabPanel.status.signedIn", {
                identity: storedSession.identity,
                provider: storedSession.provider ?? "session",
              })
            : t("collabPanel.status.signedOut")}
        </div>

        <div className="collab-actions collab-actions--2">
          <button
            type="button"
            className="collab-btn collab-btn--primary"
            disabled={busy}
            title={t("collabPanel.button.serverAuth")}
            onClick={() => runRegistered(session, "version.auth")}
          >
            {t("collabPanel.button.serverAuth")}
          </button>
          <button
            type="button"
            className="collab-btn"
            disabled={busy}
            title={t("collabPanel.button.browserSignIn")}
            onClick={() => void openBrowserLogin().catch((err) => session.echo(t("collabPanel.error", { detail: errorText(err) }), "error"))}
          >
            {t("collabPanel.button.browserSignIn")}
          </button>
        </div>

        {storedSession && (
          <div className="collab-actions collab-actions--3">
            <button
              type="button"
              className="collab-btn"
              disabled={busy}
              title={t("collabPanel.button.sessions")}
              onClick={() => void loadSessions().catch((err) => session.echo(t("collabPanel.error", { detail: errorText(err) }), "error"))}
            >
              {t("collabPanel.button.sessions")}
            </button>
            <button
              type="button"
              className="collab-btn"
              disabled={busy}
              title={t("collabPanel.button.signOutOthers")}
              onClick={() => void signOutOthers().catch((err) => session.echo(t("collabPanel.error", { detail: errorText(err) }), "error"))}
            >
              {t("collabPanel.button.signOutOthers")}
            </button>
            <button
              type="button"
              className="collab-btn collab-btn--danger"
              disabled={busy}
              title={t("collabPanel.button.signOut")}
              onClick={() => void signOut().catch((err) => session.echo(t("collabPanel.error", { detail: errorText(err) }), "error"))}
            >
              {t("collabPanel.button.signOut")}
            </button>
          </div>
        )}

        {sessions && sessions.length > 0 && (
          <ul className="palette-list" style={{ marginTop: 4 }}>
            {sessions.map((s) => (
              <li key={s.id} className="palette-row" style={{ fontSize: 11 }}>
                {s.current
                  ? t("serverAuth.echo.sessionRowCurrent", {
                      id: s.id,
                      provider: s.provider ?? "session",
                      identity: s.identity,
                    })
                  : t("serverAuth.echo.sessionRow", {
                      id: s.id,
                      provider: s.provider ?? "session",
                      identity: s.identity,
                    })}
              </li>
            ))}
          </ul>
        )}
      </SectionBox>

      <SectionBox title={t("collabPanel.section.liveShare")}>
        <div style={{ fontSize: 11, color: share ? "var(--text)" : "var(--text-dim)" }}>
          {share
            ? t("collabPanel.status.sharing", {
                room: share.room,
                branch: currentBranch,
                head: String(share.headOf(currentBranch)),
              })
            : t("collabPanel.status.notSharing")}
        </div>
        <div className="collab-actions collab-actions--2">
          {!share ? (
            <button
              type="button"
              className="collab-btn collab-btn--primary"
              title={t("collabPanel.button.share")}
              onClick={() => runRegistered(session, "version.share")}
            >
              {t("collabPanel.button.share")}
            </button>
          ) : (
            <button
              type="button"
              className="collab-btn collab-btn--danger"
              title={t("collabPanel.button.unshare")}
              onClick={() => runRegistered(session, "version.unshare")}
            >
              {t("collabPanel.button.unshare")}
            </button>
          )}
          <button
            type="button"
            className="collab-btn"
            title={t("collabPanel.button.compact")}
            onClick={() => runRegistered(session, "version.compact")}
          >
            {t("collabPanel.button.compact")}
          </button>
        </div>
      </SectionBox>

      <SectionBox title={t("collabPanel.section.spaces")}>
        {!space ? (
          <>
            <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
              {t("collabPanel.status.noSpace")}
            </div>
            <div className="collab-actions collab-actions--1">
              <button
                type="button"
                className="collab-btn collab-btn--primary"
                title={t("collabPanel.button.manageSpace")}
                onClick={() => runRegistered(session, "version.draftspace")}
              >
                {t("collabPanel.button.manageSpace")}
              </button>
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize: 11, fontWeight: 500 }}>
              {t("collabPanel.status.spaceActive", {
                title: space.title,
                role: space.role,
                mode: space.mode,
              })}
            </div>
            {space.code && (
              <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
                {t("collabPanel.status.spaceCode", { code: space.code })}
              </div>
            )}
            <div className="collab-actions collab-actions--3">
              <button
                type="button"
                className="collab-btn collab-btn--primary"
                title={t("collabPanel.button.manageSpace")}
                onClick={() => runRegistered(session, "version.draftspace")}
              >
                {t("collabPanel.button.manageSpace")}
              </button>
              <button
                type="button"
                className="collab-btn"
                disabled={busy}
                title={t("collabPanel.button.refresh")}
                onClick={() => void refreshSpaceNow().catch((err) => session.echo(t("collabPanel.error", { detail: errorText(err) }), "error"))}
              >
                {t("collabPanel.button.refresh")}
              </button>
              <button
                type="button"
                className="collab-btn collab-btn--danger"
                title={t("collabPanel.button.leaveSpace")}
                onClick={() => {
                  leaveActiveDraftSpace();
                  session.echo(t("draftSpace.echo.left"));
                }}
              >
                {t("collabPanel.button.leaveSpace")}
              </button>
            </div>

            <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginTop: 4 }}>
              {t("collabPanel.label.spaceDrawings")}
            </div>
            {space.drawings.length === 0 ? (
              <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("draftSpace.echo.noDrawings")}</div>
            ) : (
              <ul className="palette-list">
                {space.drawings.map((d) => (
                  <li key={d.drawingId} className="palette-row" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {d.name}
                    </span>
                    <button
                      type="button"
                      className="collab-btn collab-btn--inline"
                      disabled={busy || !!share}
                      title={t("collabPanel.button.openRoom")}
                      onClick={() => void joinSpaceDrawing(d.drawingId).catch((err) => session.echo(t("collabPanel.error", { detail: errorText(err) }), "error"))}
                    >
                      {t("collabPanel.button.openRoom")}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginTop: 4 }}>
              {t("collabPanel.label.spaceAssets")}
            </div>
            {space.assets.length === 0 ? (
              <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("collabPanel.status.noAssets")}</div>
            ) : (
              <ul className="palette-list">
                {space.assets.map((a) => (
                  <li key={a.assetId} className="palette-row" style={{ fontSize: 11 }}>
                    {a.name} ({a.bytes} B)
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </SectionBox>

      <SectionBox title={t("collabPanel.section.linkedSuite")}>
        <div className="collab-kv-grid">
          <span style={{ color: "var(--text-dim)" }}>{t("collabPanel.label.planroomCode")}</span>
          <input
            type="text"
            className="collab-input"
            value={prCodeDraft}
            placeholder={t("collabPanel.placeholder.planroomCode")}
            onChange={(e) => setPrCodeDraft(e.target.value)}
            onBlur={() => useSettingsStore.getState().setDrafting({ linkedPlanroomCode: prCodeDraft.trim() })}
          />
          <span style={{ color: "var(--text-dim)" }}>{t("collabPanel.label.planroomFolder")}</span>
          <input
            type="text"
            className="collab-input"
            value={prFolderDraft}
            placeholder={t("publishRedline.ui.folderPlaceholder")}
            onChange={(e) => setPrFolderDraft(e.target.value)}
            onBlur={() => useSettingsStore.getState().setDrafting({ linkedPlanroomFolder: prFolderDraft.trim() || "Issued" })}
          />
          <span style={{ color: "var(--text-dim)" }}>{t("collabPanel.label.sequenceRoom")}</span>
          <input
            type="text"
            className="collab-input"
            value={seqRoomDraft}
            placeholder={t("collabPanel.placeholder.sequenceRoom")}
            onChange={(e) => setSeqRoomDraft(e.target.value)}
            onBlur={() => useSettingsStore.getState().setDrafting({ linkedSequenceRoomId: seqRoomDraft.trim() })}
          />
          <span style={{ color: "var(--text-dim)" }}>{t("collabPanel.label.sequenceSheet")}</span>
          <input
            type="text"
            className="collab-input"
            value={seqSheetDraft}
            placeholder={t("collabPanel.placeholder.sequenceSheet")}
            onChange={(e) => setSeqSheetDraft(e.target.value)}
            onBlur={() => useSettingsStore.getState().setDrafting({ linkedSequenceSheetId: seqSheetDraft.trim() })}
          />
        </div>
        <div
          className="collab-status-bar"
          style={{
            color: prCodeDraft.trim() || seqRoomDraft.trim() ? "var(--accent)" : "var(--text-dim)",
          }}
        >
          {prCodeDraft.trim() || seqRoomDraft.trim()
            ? t("collabPanel.sync.linked", {
                target: [
                  prCodeDraft.trim() ? `Redline:${prCodeDraft.trim()}` : "",
                  seqRoomDraft.trim() ? `Sequence:${seqRoomDraft.trim()}` : "",
                ]
                  .filter(Boolean)
                  .join(" · "),
              })
            : t("collabPanel.sync.unlinked")}
        </div>
        <div className="collab-actions collab-actions--2">
          <button
            type="button"
            className="collab-btn collab-btn--primary"
            title={t("collabPanel.button.publishRedline")}
            onClick={() => runRegistered(session, "layout.publishRedline")}
          >
            {t("collabPanel.button.publishRedline")}
          </button>
          <button
            type="button"
            className="collab-btn"
            title={t("collabPanel.button.pullRedline")}
            onClick={() => runRegistered(session, "underlay.pullRedline")}
          >
            {t("collabPanel.button.pullRedline")}
          </button>
          <button
            type="button"
            className="collab-btn"
            title={t("collabPanel.button.importMarkups")}
            onClick={() => runRegistered(session, "underlay.importMarkups")}
          >
            {t("collabPanel.button.importMarkups")}
          </button>
          <button
            type="button"
            className="collab-btn"
            title={t("collabPanel.button.seqSync")}
            onClick={() => runRegistered(session, "annotate.seqsync")}
          >
            {t("collabPanel.button.seqSync")}
          </button>
          <button
            type="button"
            className="collab-btn"
            disabled={!seqRoomDraft.trim() || !storedSession || seqPreviewBusy}
            style={!prCodeDraft.trim() ? { gridColumn: "1 / -1" } : undefined}
            title={seqPreviewBusy ? t("collabPanel.seqPreview.loading") : t("collabPanel.seqPreview.button")}
            onClick={() => void previewSequenceSync().catch(() => {})}
          >
            {seqPreviewBusy ? t("collabPanel.seqPreview.loading") : t("collabPanel.seqPreview.button")}
          </button>
          {prCodeDraft.trim() && (
            <button
              type="button"
              className="collab-btn"
              title={t("collabPanel.button.openRedline")}
              onClick={() => {
                const { desktopUrl } = buildRedlineHandoffUrls(activeServer, {
                  kind: "planroom",
                  code: prCodeDraft.trim(),
                });
                void draftHost.openExternal(desktopUrl).catch((err) => session.echo(t("collabPanel.error", { detail: errorText(err) }), "error"));
              }}
            >
              {t("collabPanel.button.openRedline")}
            </button>
          )}
        </div>
        {seqPreviewError && (
          <div style={{ fontSize: 11, color: "var(--danger)" }}>{seqPreviewError}</div>
        )}
        {seqPreview && (
          <div
            style={{
              padding: "6px 8px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--bg-elev)",
              display: "flex",
              flexDirection: "column",
              gap: 3,
              fontSize: 11,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
              <span style={{ fontWeight: 600, color: "var(--text)" }}>
                {t("collabPanel.seqPreview.heading", { sheet: seqPreview.sheetTitle })}
              </span>
              <button
                type="button"
                className="collab-btn collab-btn--inline"
                title={t("collabPanel.seqPreview.dismiss")}
                onClick={() => setSeqPreview(null)}
              >
                {t("collabPanel.seqPreview.dismiss")}
              </button>
            </div>
            <div style={{ color: "var(--text-dim)" }}>
              {t("collabPanel.seqPreview.tableSummary", {
                addedRows: seqPreview.tableDiff.addedRows,
                changedCells: seqPreview.tableDiff.changedCells,
                unchangedCells: seqPreview.tableDiff.unchangedCells,
              })}
            </div>
            <div style={{ color: "var(--text-dim)" }}>
              {t("collabPanel.seqPreview.paramSummary", {
                changed: seqPreview.paramDiff.changed,
                unchanged: seqPreview.paramDiff.unchanged,
                unmatched: seqPreview.paramDiff.unmatched,
              })}
            </div>
            {seqPreview.paramDiff.lines.slice(0, 5).map((line) => (
              <div key={line.name} style={{ color: "var(--accent)", fontVariantNumeric: "tabular-nums" }}>
                {t("collabPanel.seqPreview.paramLine", {
                  name: line.name,
                  current: line.current,
                  next: line.next,
                })}
              </div>
            ))}
          </div>
        )}
      </SectionBox>

      <SectionBox title={t("collabPanel.section.suiteActivity")}>
        <SuiteActivitySection />
      </SectionBox>

      <SectionBox title={t("collabPanel.section.peers", { count: peers.length })}>
        <PeerRosterSection sharing={!!share} peers={peers} />
      </SectionBox>

      <SectionBox title={t("collabPanel.section.serverInfo")}>
        <ServerCloudCard
          serverUrl={activeServer}
          onApplyServerUrl={applyServerUrl}
          onInfoChange={setServerInfo}
          onDiscoverLan={hasTauri() ? () => discoverLanServers(1200) : undefined}
        />
      </SectionBox>

      {serverInfo?.cloud?.enabled && (
        <SectionBox title={t("collabPanel.section.cloudHub")}>
          <CloudHubSection
            serverUrl={activeServer}
            token={storedSession?.token ?? null}
          />
        </SectionBox>
      )}

      <SectionBox title={t("collabPanel.section.preferences")}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11 }}>
          <input
            type="checkbox"
            checked={collabAutoCheckpoint}
            onChange={(e) => {
              useSettingsStore.getState().setDrafting({ collabAutoCheckpoint: e.target.checked });
            }}
          />
          <span>{t("settings.collabAutoCheckpoint.label")}</span>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11 }}>
          <input
            type="checkbox"
            checked={collabShowCursors}
            onChange={(e) => {
              useSettingsStore.getState().setDrafting({ collabShowCursors: e.target.checked });
            }}
          />
          <span>{t("settings.collabShowCursors.label")}</span>
        </label>
        <div className="collab-actions collab-actions--1">
          <button
            type="button"
            className="collab-btn"
            title={t("collabPanel.button.openSettings")}
            onClick={() => bus.emit("settings:open", { group: "Collaboration" })}
          >
            {t("collabPanel.button.openSettings")}
          </button>
        </div>
      </SectionBox>
    </div>
  );
}
