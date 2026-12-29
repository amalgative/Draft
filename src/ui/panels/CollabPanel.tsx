import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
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
import { serialize } from "../../io/amdr";
import { documentLabel, newDocument } from "../../state/documents";
import { describeNewBim } from "../../commands/file/newBimOptions";
import { hasNewBimServer, requestNewBim } from "../newBimRequest";
import { useSettingsStore } from "../../state/settingsStore";
import {
  getWorksetAssignments,
  setWorksetAssignments,
  subscribeWorkspaceStudios,
  type WorksetAssignmentStatus,
} from "../../state/workspaceStudiosStore";
import {
  buildBrowserLoginUrl,
  clearStoredServerSession,
  getStoredServerSession,
  isServiceDisabledError,
  isServiceEnabled,
  listServerAuthSessions,
  logoutOtherServerSessions,
  logoutServerAuth,
  onServerAuthChange,
  parseConnectUri,
  parseOpenResourceUri,
  ServerHttpError,
  setStoredServerSession,
  startEmailAuth,
  verifyEmailAuth,
  wsToHttpBase,
  type ParsedOpenResourceUri,
  type ServerAuthActiveSession,
  type ServerInfo,
} from "../../net/serverAuth";
import {
  consumePendingDeepLink,
  resolveDeepLinkCollabFill,
  resolveDeepLinkSettingsPatch,
} from "../../net/deepLinkRouter";
import {
  createDraftSpace,
  createDraftSpaceDrawing,
  fetchDraftSpaceAsset,
  fetchMySpaces,
  inviteToDraftSpace,
  joinDraftSpace,
  listDraftSpaceInvites,
  putDraftCheckpoint,
  removeDraftSpaceInvite,
  uploadDraftSpaceAsset,
  type DraftSpaceInvite,
  type DraftSpaceInviteRole,
  type DraftSpaceMode,
  type MySpacesResponse,
  type ResumableUploadProgress,
} from "../../net/draftSpacesClient";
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
  setActiveDraftSpace,
} from "../../commands/version/draftSpaceCommand";
import { Select } from "../common/Select";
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
  standalone = false,
  onDrawingOpened,
}: {
  drawing: Drawing;
  session: CommandSession;
  standalone?: boolean;
  onDrawingOpened?: () => void;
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

  // Inline Email OTP state
  const [otpEmail, setOtpEmail] = useState("");
  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");

  // Inline Draft Space create/join/drawings/invites state
  const [newSpaceTitle, setNewSpaceTitle] = useState("");
  const [newSpaceMode, setNewSpaceMode] = useState<DraftSpaceMode>("invite");
  const [joinCode, setJoinCode] = useState("");
  const [joinPassword, setJoinPassword] = useState("");
  const [newDrawingName, setNewDrawingName] = useState("");
  const [uploadCurrent, setUploadCurrent] = useState(!standalone);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<DraftSpaceInviteRole>("edit");
  const [invites, setInvites] = useState<readonly DraftSpaceInvite[]>([]);
  const [codeCopied, setCodeCopied] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<ResumableUploadProgress | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [mySpaces, setMySpaces] = useState<MySpacesResponse | null>(null);
  const [loadingSpaces, setLoadingSpaces] = useState(false);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const assetInputRef = useRef<HTMLInputElement>(null);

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
    const applyDeepLink = (resource: ParsedOpenResourceUri) => {
      const fill = resolveDeepLinkCollabFill(resource);
      const patch = resolveDeepLinkSettingsPatch(resource);
      if (Object.keys(patch).length > 0) {
        useSettingsStore.getState().setDrafting(patch);
      }
      if (fill.serverUrl) setServerDraft(fill.serverUrl);
      if (fill.draftSpaceJoinCode) setJoinCode(fill.draftSpaceJoinCode);
      setStatusError(null);
      session.echo(
        t("launch.echo.openedResource", {
          kind: fill.kind,
          id: fill.label || fill.id,
        }),
        "info",
      );
    };

    const queued = consumePendingDeepLink();
    if (queued) applyDeepLink(queued);

    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const rawConnect = params.get("connect");
      if (rawConnect) {
        const parsed = parseConnectUri(rawConnect);
        if (parsed) applyServerUrl(parsed.serverUrl);
      }
      const rawOpen = params.get("open");
      if (rawOpen) {
        const parsedOpen = parseOpenResourceUri(rawOpen);
        if (parsedOpen) applyDeepLink(parsedOpen);
      }
    }

    return bus.on("deeplink:open", (resource) => {
      consumePendingDeepLink();
      applyDeepLink(resource);
    });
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

  const handleUploadAssetFile = async (file: File) => {
    if (!space) return;
    const ctrl = new AbortController();
    uploadAbortRef.current = ctrl;
    setUploadError(null);
    setUploadProgress({ uploadId: "", uploadedBytes: 0, totalBytes: file.size });
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      await uploadDraftSpaceAsset(
        activeServer,
        space.spaceId,
        space.ticket,
        {
          name: file.name,
          bytes: buf,
          contentType: file.type || "application/octet-stream",
        },
        {
          resumable: "auto",
          signal: ctrl.signal,
          onProgress: (p) => setUploadProgress(p),
        },
      );
      await refreshDraftSpace(space);
    } catch (err) {
      if (err instanceof ServerHttpError && err.status === 413) {
        setUploadError(t("collabPanel.assets.quotaExceeded"));
      } else if ((err as { name?: string })?.name !== "AbortError") {
        setUploadError(t("collabPanel.error", { detail: errorText(err) }));
      }
    } finally {
      uploadAbortRef.current = null;
      setUploadProgress(null);
    }
  };

  const handleDownloadAsset = async (assetId: string, name: string) => {
    if (!space) return;
    setUploadError(null);
    try {
      const res = await fetchDraftSpaceAsset(
        activeServer,
        space.spaceId,
        assetId,
        space.ticket,
        space.assetCache,
      );
      if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const copy = new Uint8Array(res.bytes.byteLength);
        copy.set(res.bytes);
        const blob = new Blob([copy], { type: res.contentType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      setUploadError(t("collabPanel.error", { detail: errorText(err) }));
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
      let targetDrawing = drawing;
      let targetSession = session;
      if (standalone) {
        const created = newDocument();
        if (created) {
          targetDrawing = created.drawing;
          targetSession = created.session;
        }
      }
      const ctxLike: CommandContext = {
        drawing: targetDrawing,
        history: historyFor(targetDrawing),
        versions: targetSession.versions,
        idle: targetSession.idle,
        echo: targetSession.echo.bind(targetSession),
        whenIdle: (fn: () => void) => {
          fn();
        },
        getString: async () => ({ kind: "cancelled" }),
        getNumber: async () => ({ kind: "cancelled" }),
        getPoint: async () => ({ kind: "cancelled" }),
        getSelection: async () => ({ kind: "cancelled" }),
        modify: () => {},
      } as unknown as CommandContext;
      const ok = await openDraftSpaceDrawing(ctxLike, space, drawingId);
      if (ok && standalone) onDrawingOpened?.();
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setBusy(false);
    }
  };

  const sendOtp = async () => {
    const email = otpEmail.trim();
    if (!email) return;
    setBusy(true);
    setStatusError(null);
    try {
      const res = await startEmailAuth(activeServer, email);
      setOtpChallengeId(res.challengeId);
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async () => {
    if (!otpChallengeId || !otpEmail.trim() || !otpCode.trim()) return;
    setBusy(true);
    setStatusError(null);
    try {
      const res = await verifyEmailAuth(activeServer, {
        challengeId: otpChallengeId,
        email: otpEmail.trim(),
        code: otpCode.trim(),
      });
      setStoredServerSession(activeServer, {
        baseUrl: activeServer,
        token: res.token,
        identity: res.session.identity,
        provider: res.session.provider,
        expiresAt: res.session.expiresAt,
      });
      setOtpChallengeId(null);
      setOtpCode("");
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setBusy(false);
    }
  };

  const createSpaceNow = async () => {
    const title = newSpaceTitle.trim() || "Draft Project";
    const identity = storedSession?.identity ?? (nameDraft.trim() || "drafter");
    setBusy(true);
    setStatusError(null);
    try {
      const created = await createDraftSpace(activeServer, {
        title,
        identity,
        mode: newSpaceMode,
        ...(storedSession?.token ? { adminToken: storedSession.token } : {}),
      });
      const joined = await joinDraftSpace(activeServer, {
        code: created.code,
        identity,
        hostKey: created.hostKey,
      });
      setActiveDraftSpace({
        baseUrl: activeServer,
        spaceId: joined.spaceId,
        title: joined.title,
        code: created.code,
        hostKey: created.hostKey,
        ticket: joined.ticket,
        role: joined.role,
        mode: joined.mode,
        drawings: joined.drawings,
        assets: joined.assets,
        assetCache: new Map(),
      });
      setNewSpaceTitle("");
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setBusy(false);
    }
  };

  const joinSpaceNow = async () => {
    const code = joinCode.trim();
    if (!code) return;
    const identity = storedSession?.identity ?? (nameDraft.trim() || "drafter");
    setBusy(true);
    setStatusError(null);
    try {
      const joined = await joinDraftSpace(activeServer, {
        code,
        identity,
        ...(joinPassword.trim() ? { password: joinPassword.trim() } : {}),
      });
      setActiveDraftSpace({
        baseUrl: activeServer,
        spaceId: joined.spaceId,
        title: joined.title,
        code,
        ticket: joined.ticket,
        role: joined.role,
        mode: joined.mode,
        drawings: joined.drawings,
        assets: joined.assets,
        assetCache: new Map(),
      });
      setJoinCode("");
      setJoinPassword("");
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setBusy(false);
    }
  };

  const addSpaceDrawing = async () => {
    if (!space) return;
    const name = newDrawingName.trim() || documentLabel(drawing) || "Drawing";
    setBusy(true);
    setStatusError(null);
    try {
      const created = await createDraftSpaceDrawing(space.baseUrl, space.spaceId, space.ticket, name);
      if (!standalone && uploadCurrent) {
        await putDraftCheckpoint(space.baseUrl, space.spaceId, created.drawingId, space.ticket, {
          branch: currentBranch,
          seq: 0,
          snapshot: serialize(drawing) as unknown as Record<string, unknown>,
        });
      }
      setNewDrawingName("");
      await refreshDraftSpace(space);
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setBusy(false);
    }
  };

  const addSpaceBimModel = async () => {
    if (!space) return;
    let chosenName = newDrawingName.trim();
    let summary: string | null = null;
    if (hasNewBimServer()) {
      const picked = await requestNewBim();
      if (!picked) return;
      chosenName = picked.projectName.trim() || chosenName;
      summary = describeNewBim(picked);
    }
    const raw = chosenName || "Model";
    const name = raw.toLowerCase().endsWith(".ambd") ? raw : [raw, ".ambd"].join("");
    setBusy(true);
    setStatusError(null);
    try {
      await createDraftSpaceDrawing(space.baseUrl, space.spaceId, space.ticket, name);
      setNewDrawingName("");
      await refreshDraftSpace(space);
      session.echo(
        t("collabPanel.bimSetup.bimCreated", {
          name: summary ? `${name} — ${summary}` : name,
        }),
      );
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setBusy(false);
    }
  };

  const addSheetToDrawing = () => {
    if (standalone) return;
    const nextIdx = drawing.layouts().length + 1;
    const name = ["Sheet", nextIdx].join(" ");
    drawing.addLayout(name, { width: 36, height: 24 });
    session.echo(t("collabPanel.bimSetup.sheetAdded", { name }));
  };

  const openBimWorksets = () => {
    bus.emit("panel:show", "bim");
  };

  const [wsArea, setWsArea] = useState("");
  const [wsAssignee, setWsAssignee] = useState("");
  const [, bumpWs] = useReducer((x: number) => x + 1, 0);
  useEffect(() => subscribeWorkspaceStudios(drawing, bumpWs), [drawing]);
  const worksetList = getWorksetAssignments(drawing);

  const addWorksetAssignment = () => {
    const area = wsArea.trim();
    const assignee = wsAssignee.trim();
    if (!area || !assignee) return;
    setWorksetAssignments(drawing, [
      ...worksetList,
      { id: "ws_" + String(Date.now()), area, assignee, status: "checkedOut" },
    ]);
    setWsArea("");
    setWsAssignee("");
  };

  const cycleWorksetStatus = (id: string) => {
    const order: Record<WorksetAssignmentStatus, WorksetAssignmentStatus> = {
      open: "checkedOut",
      checkedOut: "review",
      review: "open",
    };
    setWorksetAssignments(
      drawing,
      worksetList.map((w) => (w.id === id ? { ...w, status: order[w.status] } : w)),
    );
  };

  const removeWorksetAssignment = (id: string) => {
    setWorksetAssignments(
      drawing,
      worksetList.filter((w) => w.id !== id),
    );
  };

  const loadInvitesNow = async () => {
    if (!space) return;
    setBusy(true);
    setStatusError(null);
    try {
      const res = await listDraftSpaceInvites(space.baseUrl, space.spaceId, space.ticket);
      setInvites(res.invites);
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setBusy(false);
    }
  };

  const sendInviteNow = async () => {
    if (!space) return;
    const email = inviteEmail.trim();
    if (!email) return;
    setBusy(true);
    setStatusError(null);
    try {
      await inviteToDraftSpace(space.baseUrl, space.spaceId, space.ticket, {
        email,
        role: inviteRole,
      });
      setInviteEmail("");
      const res = await listDraftSpaceInvites(space.baseUrl, space.spaceId, space.ticket);
      setInvites(res.invites);
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setBusy(false);
    }
  };

  const removeInviteNow = async (email: string) => {
    if (!space) return;
    setBusy(true);
    setStatusError(null);
    try {
      await removeDraftSpaceInvite(space.baseUrl, space.spaceId, space.ticket, email);
      const res = await listDraftSpaceInvites(space.baseUrl, space.spaceId, space.ticket);
      setInvites(res.invites);
    } catch (err) {
      setStatusError(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setBusy(false);
    }
  };

  const copySpaceCode = () => {
    if (!space?.code) return;
    const done = () => {
      setCodeCopied(true);
      window.setTimeout(() => setCodeCopied(false), 2000);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(space.code).then(done).catch(() => {});
    } else {
      done();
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

        {!storedSession && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 4 }} data-testid="collab-otp-form">
            <div className="collab-field-row">
              <input
                type="email"
                className="field collab-input"
                value={otpEmail}
                placeholder={t("collabPanel.otp.emailPlaceholder")}
                onChange={(e) => setOtpEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void sendOtp().catch(() => {});
                }}
              />
              <button
                type="button"
                className="collab-btn"
                disabled={busy || !otpEmail.trim()}
                onClick={() => void sendOtp().catch(() => {})}
              >
                {t("collabPanel.otp.sendCode")}
              </button>
            </div>
            {otpChallengeId && (
              <div className="collab-field-row">
                <input
                  type="text"
                  className="field collab-input"
                  value={otpCode}
                  placeholder={t("collabPanel.otp.codePlaceholder")}
                  onChange={(e) => setOtpCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void verifyOtp().catch(() => {});
                  }}
                />
                <button
                  type="button"
                  className="collab-btn collab-btn--primary"
                  disabled={busy || !otpCode.trim()}
                  onClick={() => void verifyOtp().catch(() => {})}
                >
                  {t("collabPanel.otp.verify")}
                </button>
              </div>
            )}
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

      {!standalone && (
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
      )}

      <SectionBox title={t("collabPanel.section.spaces")}>
        {!isServiceEnabled(serverInfo, "draft") && (
          <div
            data-testid="collab-service-disabled-draft"
            style={{
              fontSize: 11,
              color: "var(--danger, #ef4444)",
              padding: "4px 6px",
              borderRadius: 4,
              border: "1px solid var(--danger, #ef4444)",
              marginBottom: 4,
            }}
          >
            {t("collabPanel.serviceDisabled", { service: t("start.title") })}
          </div>
        )}
        {storedSession && isServiceEnabled(serverInfo, "mailDav") && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 6 }} data-testid="collab-my-spaces">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>
                {t("collabPanel.space.mySpaces")}
              </span>
              <button
                type="button"
                className="collab-btn collab-btn--inline"
                data-testid="collab-load-my-spaces"
                disabled={loadingSpaces}
                onClick={() => {
                  setLoadingSpaces(true);
                  setStatusError(null);
                  void fetchMySpaces(activeServer, storedSession.token)
                    .then((res) => setMySpaces(res))
                    .catch((err) => {
                      if (isServiceDisabledError(err)) {
                        setStatusError(t("collabPanel.serviceDisabled", { service: err.service ?? "mailDav" }));
                      } else {
                        setStatusError(t("collabPanel.error", { detail: errorText(err) }));
                      }
                    })
                    .finally(() => setLoadingSpaces(false));
                }}
              >
                {t("collabPanel.space.loadMySpaces")}
              </button>
            </div>
            {mySpaces && mySpaces.spaces.length === 0 && (
              <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                {t("collabPanel.space.noMySpaces")}
              </div>
            )}
            {mySpaces && mySpaces.spaces.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                {mySpaces.spaces.map((entry) => {
                  const spaceTitle = entry.label;
                  return (
                  <div
                    key={`${entry.kind}:${entry.id}`}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 4,
                      fontSize: 10.5,
                      padding: "2px 4px",
                      borderRadius: 3,
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                    }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {spaceTitle} ({entry.role})
                    </span>
                    <button
                      type="button"
                      className="collab-btn collab-btn--inline"
                      onClick={() => {
                        if (entry.kind === "draft_space") {
                          setJoinCode(entry.id);
                        } else {
                          useSettingsStore.getState().setDrafting({ linkedPlanroomCode: entry.id });
                        }
                      }}
                    >
                      {t("collabPanel.space.useSpace")}
                    </button>
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        {!space ? (
          <>
            <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
              {t("collabPanel.status.noSpace")}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 4 }} data-testid="collab-create-space-form">
              <div className="collab-field-row">
                <input
                  type="text"
                  className="field collab-input"
                  value={newSpaceTitle}
                  placeholder={t("collabPanel.space.titlePlaceholder")}
                  onChange={(e) => setNewSpaceTitle(e.target.value)}
                />
                <div style={{ minWidth: 88, maxWidth: 88 }}>
                  <Select
                    ariaLabel={t("collabPanel.space.modeLabel")}
                    value={newSpaceMode}
                    options={[
                      { value: "invite", label: t("collabPanel.space.modeInvite") },
                      { value: "open", label: t("collabPanel.space.modeOpen") },
                    ]}
                    onChange={(v) => setNewSpaceMode(v as DraftSpaceMode)}
                  />
                </div>
                <button
                  type="button"
                  className="collab-btn collab-btn--primary"
                  disabled={busy}
                  onClick={() => void createSpaceNow().catch(() => {})}
                >
                  {t("collabPanel.space.create")}
                </button>
              </div>
              <div className="collab-field-row">
                <input
                  type="text"
                  className="field collab-input"
                  value={joinCode}
                  placeholder={t("collabPanel.space.codePlaceholder")}
                  onChange={(e) => setJoinCode(e.target.value)}
                />
                <input
                  type="password"
                  className="field collab-input"
                  value={joinPassword}
                  placeholder={t("collabPanel.space.passwordPlaceholder")}
                  onChange={(e) => setJoinPassword(e.target.value)}
                  style={{ maxWidth: 96 }}
                />
                <button
                  type="button"
                  className="collab-btn"
                  disabled={busy || !joinCode.trim()}
                  onClick={() => void joinSpaceNow().catch(() => {})}
                >
                  {t("collabPanel.space.join")}
                </button>
              </div>
            </div>
            <div className="collab-actions collab-actions--1" style={{ marginTop: 4 }}>
              <button
                type="button"
                className="collab-btn"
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
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11, color: "var(--text-dim)" }}>
                <span>{t("collabPanel.status.spaceCode", { code: space.code })}</span>
                <button type="button" className="collab-btn collab-btn--inline" onClick={copySpaceCode}>
                  {codeCopied ? t("graphCode.copied") : t("collabPanel.space.copyCode")}
                </button>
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
                  setInvites([]);
                  session.echo(t("draftSpace.echo.left"));
                }}
              >
                {t("collabPanel.button.leaveSpace")}
              </button>
            </div>

            <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginTop: 4 }}>
              {t("collabPanel.label.spaceDrawings")}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div className="collab-field-row">
                <input
                  type="text"
                  className="field collab-input"
                  value={newDrawingName}
                  placeholder={t("collabPanel.space.drawingNamePlaceholder")}
                  onChange={(e) => setNewDrawingName(e.target.value)}
                />
                <button
                  type="button"
                  className="collab-btn collab-btn--primary"
                  disabled={busy}
                  onClick={() => void addSpaceDrawing().catch(() => {})}
                >
                  {t("collabPanel.space.addDrawing")}
                </button>
              </div>
              {!standalone && (
                <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, color: "var(--text-dim)" }}>
                  <input
                    type="checkbox"
                    checked={uploadCurrent}
                    onChange={(e) => setUploadCurrent(e.target.checked)}
                  />
                  <span>{t("collabPanel.space.uploadCurrent")}</span>
                </label>
              )}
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

              <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginTop: 6 }}>
                {t("collabPanel.bimSetup.heading")}
              </div>
              <div data-testid="collab-bim-setup" className="collab-actions collab-actions--2">
                <button
                  type="button"
                  className="collab-btn"
                  disabled={busy}
                  onClick={() => void addSpaceBimModel().catch(() => {})}
                >
                  {t("collabPanel.bimSetup.newBim")}
                </button>
                <button
                  type="button"
                  className="collab-btn"
                  disabled={standalone}
                  onClick={addSheetToDrawing}
                >
                  {t("collabPanel.bimSetup.addSheet")}
                </button>
                <button
                  type="button"
                  className="collab-btn"
                  onClick={openBimWorksets}
                >
                  {t("collabPanel.bimSetup.openWorksets")}
                </button>
              </div>
              {!standalone && (
                <div data-testid="collab-workset-areas" style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6 }}>
                  <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
                    {t("collabPanel.worksets.heading")}
                  </div>
                  <div className="collab-field-row" style={{ gap: 4 }}>
                    <input
                      type="text"
                      className="field collab-input"
                      value={wsArea}
                      placeholder={t("collabPanel.worksets.areaPlaceholder")}
                      onChange={(e) => setWsArea(e.target.value)}
                    />
                    <input
                      type="text"
                      className="field collab-input"
                      value={wsAssignee}
                      placeholder={t("collabPanel.worksets.ownerPlaceholder")}
                      onChange={(e) => setWsAssignee(e.target.value)}
                    />
                    <button
                      type="button"
                      className="collab-btn collab-btn--inline"
                      onClick={addWorksetAssignment}
                    >
                      {t("collabPanel.worksets.assignBtn")}
                    </button>
                  </div>
                  {worksetList.map((w) => (
                    <div
                      key={w.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 6,
                        fontSize: 11,
                        padding: "3px 6px",
                        borderRadius: 4,
                        border: "1px solid var(--border)",
                        background: "var(--bg)",
                      }}
                    >
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {w.area + " · " + w.assignee}
                      </span>
                      <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                        <button
                          type="button"
                          className="collab-btn collab-btn--inline"
                          onClick={() => cycleWorksetStatus(w.id)}
                        >
                          {t(
                            w.status === "checkedOut"
                              ? "collabPanel.worksets.statusOut"
                              : w.status === "review"
                                ? "collabPanel.worksets.statusReview"
                                : "collabPanel.worksets.statusOpen",
                          )}
                        </button>
                        <button
                          type="button"
                          className="collab-btn collab-btn--inline"
                          aria-label={t("dialog.close")}
                          onClick={() => removeWorksetAssignment(w.id)}
                        >
                          ×
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              )}

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginTop: 6 }}>
              <span>{t("collabPanel.space.invitesHeading")}</span>
              <button
                type="button"
                className="collab-btn collab-btn--inline"
                disabled={busy}
                onClick={() => void loadInvitesNow().catch(() => {})}
              >
                {t("collabPanel.button.refresh")}
              </button>
            </div>
            <div className="collab-field-row">
              <input
                type="email"
                className="field collab-input"
                value={inviteEmail}
                placeholder={t("collabPanel.space.inviteEmailPlaceholder")}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
              <div style={{ minWidth: 80, maxWidth: 80 }}>
                <Select
                  ariaLabel={t("collabPanel.space.inviteRoleLabel")}
                  value={inviteRole}
                  options={[
                    { value: "edit", label: t("collabPanel.space.roleEdit") },
                    { value: "view", label: t("collabPanel.space.roleView") },
                  ]}
                  onChange={(v) => setInviteRole(v as DraftSpaceInviteRole)}
                />
              </div>
              <button
                type="button"
                className="collab-btn"
                disabled={busy || !inviteEmail.trim()}
                onClick={() => void sendInviteNow().catch(() => {})}
              >
                {t("collabPanel.space.invite")}
              </button>
            </div>
            {invites.length > 0 && (
              <ul className="palette-list">
                {invites.map((inv) => (
                  <li key={inv.email} className="palette-row" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11 }}>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {inv.email} ({inv.role})
                    </span>
                    <button
                      type="button"
                      className="collab-btn collab-btn--inline collab-btn--danger"
                      disabled={busy}
                      onClick={() => void removeInviteNow(inv.email).catch(() => {})}
                    >
                      {t("collabPanel.space.removeInvite")}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginTop: 4 }}>
              <span>{t("collabPanel.label.spaceAssets")}</span>
              <div>
                <input
                  ref={assetInputRef}
                  type="file"
                  style={{ display: "none" }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void handleUploadAssetFile(f);
                  }}
                />
                <button
                  type="button"
                  data-testid="collab-asset-upload-btn"
                  className="collab-btn collab-btn--inline"
                  disabled={Boolean(uploadProgress)}
                  onClick={() => assetInputRef.current?.click()}
                >
                  {t("collabPanel.assets.upload")}
                </button>
              </div>
            </div>
            {uploadProgress && (() => {
              const uploadPct =
                uploadProgress.totalBytes > 0
                  ? Math.min(100, Math.round((uploadProgress.uploadedBytes / uploadProgress.totalBytes) * 100))
                  : 0;
              return (
                <div data-testid="collab-asset-progress" style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 10.5 }}>
                    <span>
                      {t("collabPanel.assets.uploading", {
                        pct: String(uploadPct),
                      })}
                    </span>
                    <button
                      type="button"
                      className="collab-btn collab-btn--inline collab-btn--danger"
                      onClick={() => uploadAbortRef.current?.abort()}
                    >
                      {t("collabPanel.assets.cancel")}
                    </button>
                  </div>
                  <div style={{ height: 4, borderRadius: 2, background: "var(--border)", overflow: "hidden" }}>
                    <div
                      style={{
                        height: "100%",
                        width: String(uploadPct) + "%",
                        background: "var(--accent)",
                      }}
                    />
                  </div>
                </div>
              );
            })()}
            {uploadError && (
              <div data-testid="collab-asset-error" style={{ fontSize: 10.5, color: "var(--danger, #e5534b)" }}>
                {uploadError}
              </div>
            )}
            {space.assets.length === 0 ? (
              <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("collabPanel.status.noAssets")}</div>
            ) : (
              <ul className="palette-list">
                {space.assets.map((a) => (
                  <li
                    key={a.assetId}
                    className="palette-row"
                    style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11 }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {a.name} ({a.bytes} B)
                    </span>
                    <button
                      type="button"
                      data-testid={`collab-asset-download-${a.assetId}`}
                      className="collab-btn collab-btn--inline"
                      onClick={() => void handleDownloadAsset(a.assetId, a.name)}
                    >
                      {t("collabPanel.assets.download")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </SectionBox>

      {!standalone && (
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
      )}

      {!standalone && (
      <SectionBox title={t("collabPanel.section.suiteActivity")}>
        <SuiteActivitySection />
      </SectionBox>
      )}

      {!standalone && (
      <SectionBox title={t("collabPanel.section.peers", { count: peers.length })}>
        <PeerRosterSection sharing={!!share} peers={peers} />
      </SectionBox>
      )}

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
            activeDraftSpace={space ? { spaceId: space.spaceId, title: space.title } : null}
          />
        </SectionBox>
      )}

      {!standalone && (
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
      )}
    </div>
  );
}
