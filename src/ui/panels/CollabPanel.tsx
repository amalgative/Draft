import { useEffect, useReducer, useState, type ReactNode } from "react";
import { t, tPlural } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { bus } from "../../ipc/bus";
import { draftHost } from "../../licensing/draftHost";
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
  wsToHttpBase,
  type ServerAuthActiveSession,
} from "../../net/serverAuth";
import { currentPeers, currentShare, onPresenceChange, onShareChange } from "../../commands/version/shareCommands";
import { PeerRosterSection } from "./collab/PeerRosterSection";
import { ServerCloudCard } from "./collab/ServerCloudCard";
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
    <div style={{ padding: "8px 10px", borderBottom: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
        {title}
      </div>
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

  const saveServerUrl = () => {
    const cleaned = serverDraft.trim();
    useSettingsStore.getState().setDrafting({ collabServerUrl: cleaned });
    setSessions(null);
    setStatusError(null);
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
    <div className="views-panel" onContextMenu={menu.open} style={{ overflowY: "auto" }}>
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
        <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 12 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("collabPanel.label.serverUrl")}</span>
          <div style={{ display: "flex", gap: 4 }}>
            <input
              type="text"
              className="field"
              value={serverDraft}
              placeholder={FALLBACK_SERVER_URL}
              onChange={(e) => setServerDraft(e.target.value)}
              onBlur={saveServerUrl}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveServerUrl();
              }}
              style={{ flex: 1, minWidth: 0 }}
            />
            <button type="button" className="btn" onClick={saveServerUrl}>
              {t("collabPanel.button.save")}
            </button>
          </div>
        </label>

        <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 12 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("collabPanel.label.displayName")}</span>
          <div style={{ display: "flex", gap: 4 }}>
            <input
              type="text"
              className="field"
              value={nameDraft}
              placeholder={t("collabPanel.placeholder.displayName")}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={saveDisplayName}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveDisplayName();
              }}
              style={{ flex: 1, minWidth: 0 }}
            />
            <button type="button" className="btn" onClick={saveDisplayName}>
              {t("collabPanel.button.save")}
            </button>
          </div>
        </label>

        <div style={{ fontSize: 12 }}>
          {storedSession
            ? t("collabPanel.status.signedIn", {
                identity: storedSession.identity,
                provider: storedSession.provider ?? "session",
              })
            : t("collabPanel.status.signedOut")}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => runRegistered(session, "version.auth")}
          >
            {t("collabPanel.button.serverAuth")}
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void openBrowserLogin().catch((err) => session.echo(t("collabPanel.error", { detail: errorText(err) }), "error"))}
          >
            {t("collabPanel.button.browserSignIn")}
          </button>
          {storedSession && (
            <>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => void loadSessions().catch((err) => session.echo(t("collabPanel.error", { detail: errorText(err) }), "error"))}
              >
                {t("collabPanel.button.sessions")}
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => void signOutOthers().catch((err) => session.echo(t("collabPanel.error", { detail: errorText(err) }), "error"))}
              >
                {t("collabPanel.button.signOutOthers")}
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => void signOut().catch((err) => session.echo(t("collabPanel.error", { detail: errorText(err) }), "error"))}
              >
                {t("collabPanel.button.signOut")}
              </button>
            </>
          )}
        </div>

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
        <div style={{ fontSize: 12 }}>
          {share
            ? t("collabPanel.status.sharing", {
                room: share.room,
                branch: currentBranch,
                head: String(share.headOf(currentBranch)),
              })
            : t("collabPanel.status.notSharing")}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {!share ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => runRegistered(session, "version.share")}
            >
              {t("collabPanel.button.share")}
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              onClick={() => runRegistered(session, "version.unshare")}
            >
              {t("collabPanel.button.unshare")}
            </button>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => runRegistered(session, "version.compact")}
          >
            {t("collabPanel.button.compact")}
          </button>
        </div>
      </SectionBox>

      <SectionBox title={t("collabPanel.section.spaces")}>
        {!space ? (
          <>
            <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
              {t("collabPanel.status.noSpace")}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => runRegistered(session, "version.draftspace")}
              >
                {t("collabPanel.button.manageSpace")}
              </button>
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize: 12, fontWeight: 500 }}>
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
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => void refreshSpaceNow().catch((err) => session.echo(t("collabPanel.error", { detail: errorText(err) }), "error"))}
              >
                {t("collabPanel.button.refresh")}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => runRegistered(session, "version.draftspace")}
              >
                {t("collabPanel.button.manageSpace")}
              </button>
              <button
                type="button"
                className="btn"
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
                      className="btn"
                      disabled={busy || !!share}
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
        <div style={{ display: "grid", gridTemplateColumns: "82px 1fr", gap: "4px 6px", alignItems: "center", fontSize: 11 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("collabPanel.label.planroomCode")}</span>
          <input
            type="text"
            value={prCodeDraft}
            placeholder={t("collabPanel.placeholder.planroomCode")}
            onChange={(e) => setPrCodeDraft(e.target.value)}
            onBlur={() => useSettingsStore.getState().setDrafting({ linkedPlanroomCode: prCodeDraft.trim() })}
          />
          <span style={{ color: "var(--text-dim)" }}>{t("collabPanel.label.planroomFolder")}</span>
          <input
            type="text"
            value={prFolderDraft}
            placeholder={t("publishRedline.ui.folderPlaceholder")}
            onChange={(e) => setPrFolderDraft(e.target.value)}
            onBlur={() => useSettingsStore.getState().setDrafting({ linkedPlanroomFolder: prFolderDraft.trim() || "Issued" })}
          />
          <span style={{ color: "var(--text-dim)" }}>{t("collabPanel.label.sequenceRoom")}</span>
          <input
            type="text"
            value={seqRoomDraft}
            placeholder={t("collabPanel.placeholder.sequenceRoom")}
            onChange={(e) => setSeqRoomDraft(e.target.value)}
            onBlur={() => useSettingsStore.getState().setDrafting({ linkedSequenceRoomId: seqRoomDraft.trim() })}
          />
          <span style={{ color: "var(--text-dim)" }}>{t("collabPanel.label.sequenceSheet")}</span>
          <input
            type="text"
            value={seqSheetDraft}
            placeholder={t("collabPanel.placeholder.sequenceSheet")}
            onChange={(e) => setSeqSheetDraft(e.target.value)}
            onBlur={() => useSettingsStore.getState().setDrafting({ linkedSequenceSheetId: seqSheetDraft.trim() })}
          />
        </div>
        <div
          style={{
            fontSize: 11,
            color: prCodeDraft.trim() || seqRoomDraft.trim() ? "var(--accent)" : "var(--text-dim)",
            background: "rgba(255,255,255,0.03)",
            padding: "4px 6px",
            borderRadius: 4,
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
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          <button type="button" className="btn btn-primary" onClick={() => runRegistered(session, "layout.publishRedline")}>
            {t("collabPanel.button.publishRedline")}
          </button>
          <button type="button" className="btn" onClick={() => runRegistered(session, "underlay.pullRedline")}>
            {t("collabPanel.button.pullRedline")}
          </button>
          <button type="button" className="btn" onClick={() => runRegistered(session, "underlay.importMarkups")}>
            {t("collabPanel.button.importMarkups")}
          </button>
          <button type="button" className="btn" onClick={() => runRegistered(session, "annotate.seqsync")}>
            {t("collabPanel.button.seqSync")}
          </button>
          <button
            type="button"
            className="btn"
            disabled={!seqRoomDraft.trim() || !storedSession || seqPreviewBusy}
            onClick={() => void previewSequenceSync().catch(() => {})}
          >
            {seqPreviewBusy ? t("collabPanel.seqPreview.loading") : t("collabPanel.seqPreview.button")}
          </button>
          {prCodeDraft.trim() && (
            <button
              type="button"
              className="btn"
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
              <button type="button" className="btn btn-sm" onClick={() => setSeqPreview(null)}>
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
        <ServerCloudCard serverUrl={activeServer} />
      </SectionBox>

      <SectionBox title={t("collabPanel.section.preferences")}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
          <input
            type="checkbox"
            checked={collabAutoCheckpoint}
            onChange={(e) => {
              useSettingsStore.getState().setDrafting({ collabAutoCheckpoint: e.target.checked });
            }}
          />
          <span>{t("settings.collabAutoCheckpoint.label")}</span>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
          <input
            type="checkbox"
            checked={collabShowCursors}
            onChange={(e) => {
              useSettingsStore.getState().setDrafting({ collabShowCursors: e.target.checked });
            }}
          />
          <span>{t("settings.collabShowCursors.label")}</span>
        </label>
        <div>
          <button
            type="button"
            className="btn"
            onClick={() => bus.emit("settings:open", { group: "Collaboration" })}
          >
            {t("collabPanel.button.openSettings")}
          </button>
        </div>
      </SectionBox>
    </div>
  );
}
