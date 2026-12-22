import { t } from "../../i18n/t";
import { serialize } from "../../io/amdr";
import { pickFileToRead, pickSaveAs, readFileBytes, writeFileBytes } from "../../ipc/commands";
import { openDraftSocket } from "../../net/draftSocket";
import {
  createDraftSpace,
  createDraftSpaceDrawing,
  fetchDraftSpaceAsset,
  getDraftCheckpoint,
  getDraftSpace,
  inviteToDraftSpace,
  joinDraftSpace,
  putDraftCheckpoint,
  removeDraftSpaceInvite,
  uploadDraftSpaceAsset,
  type DraftAssetCache,
  type DraftSpaceAsset,
  type DraftSpaceDrawing,
  type DraftSpaceInviteRole,
  type DraftSpaceMode,
  type DraftSpaceRole,
} from "../../net/draftSpacesClient";
import {
  getServerAuthConfig,
  getStoredServerSession,
  isStorageQuotaError,
  httpToWsBase,
  wsToHttpBase,
} from "../../net/serverAuth";
import type { CommandContext, CommandDef } from "../types";
import { errorText } from "../errorText";
import { signInInteractive } from "./serverAuthCommand";
import { currentShare, endShare, startShare } from "./shareCommands";
import { useSettingsStore } from "../../state/settingsStore";

const DEFAULT_SERVER_URL = "http://localhost:8080";
const ASSET_EXTENSIONS = ["amdr", "dwg", "dxf", "3dm", "pdf", "png", "jpg", "jpeg", "svg", "webp"] as const;

export interface ActiveDraftSpace {
  readonly baseUrl: string;
  readonly spaceId: string;
  title: string;
  code?: string;
  hostKey?: string;
  ticket: string;
  role: DraftSpaceRole;
  mode: DraftSpaceMode;
  drawings: readonly DraftSpaceDrawing[];
  assets: readonly DraftSpaceAsset[];
  readonly assetCache: DraftAssetCache;
}

let activeSpace: ActiveDraftSpace | null = null;
const spaceListeners = new Set<() => void>();

/** Subscribe to active Draft Space membership/state updates. */
export function onDraftSpaceChange(fn: () => void): () => void {
  spaceListeners.add(fn);
  return () => {
    spaceListeners.delete(fn);
  };
}

function notifySpaceListeners(): void {
  for (const fn of spaceListeners) fn();
}

/** Current Draft Space membership, exported for status checks and tests. */
export function currentDraftSpace(): ActiveDraftSpace | null {
  return activeSpace;
}

/** Clear active Draft Space state (used by `Leave` and test `afterEach`). */
export function resetDraftSpace(): void {
  activeSpace = null;
  notifySpaceListeners();
}

/** Set the active Draft Space membership and notify subscribers. */
export function setActiveDraftSpace(space: ActiveDraftSpace): void {
  activeSpace = space;
  notifySpaceListeners();
}

function fileExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot <= 0 || dot === filename.length - 1) return "bin";
  return filename.slice(dot + 1).toLowerCase();
}

function baseFileName(path: string): string {
  return path.split(/[/\\]/).pop() || "asset.bin";
}

async function promptServerUrl(ctx: CommandContext): Promise<string | null> {
  const saved = useSettingsStore.getState().drafting.collabServerUrl.trim();
  const fallback = activeSpace?.baseUrl ?? (saved ? wsToHttpBase(saved) : DEFAULT_SERVER_URL);
  const res = await ctx.getString({
    prompt: t("draftSpace.prompt.server"),
    defaultValue: fallback,
  });
  if (res.kind !== "string") return null;
  return wsToHttpBase(res.value.trim() || fallback);
}

async function ensureAuthForServer(
  ctx: CommandContext,
  baseUrl: string,
): Promise<{ identity: string; authToken?: string } | null> {
  let stored = getStoredServerSession(baseUrl);
  if (!stored) {
    try {
      const cfg = await getServerAuthConfig(baseUrl);
      if (cfg.mode === "required") {
        const tok = await signInInteractive(ctx, baseUrl, false);
        if (!tok) return null;
        stored = getStoredServerSession(baseUrl);
      }
    } catch {
      // Allow offline tests or servers without /auth/config to proceed.
    }
  }
  const preferredName = useSettingsStore.getState().drafting.collabDisplayName.trim();
  const idRes = await ctx.getString({
    prompt: t("draftSpace.prompt.identity"),
    defaultValue: stored?.identity ?? (preferredName || "drafter"),
  });
  if (idRes.kind !== "string") return null;
  const identity = idRes.value.trim();
  if (!identity) return null;
  return { identity, ...(stored?.token ? { authToken: stored.token } : {}) };
}

async function handleCreate(ctx: CommandContext): Promise<void> {
  const baseUrl = await promptServerUrl(ctx);
  if (!baseUrl) return;

  const titleRes = await ctx.getString({
    prompt: t("draftSpace.prompt.title"),
    defaultValue: "Draft Project",
  });
  if (titleRes.kind !== "string") return;
  const title = titleRes.value.trim();
  if (!title) return;

  const modeRes = await ctx.getString({
    prompt: t("draftSpace.prompt.mode"),
    keywords: ["Invite", "Open"],
    defaultValue: "Invite",
  });
  if (modeRes.kind === "cancelled") return;
  const modeRaw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value.trim()).toLowerCase();
  const mode: DraftSpaceMode = modeRaw === "open" ? "open" : "invite";

  const auth = await ensureAuthForServer(ctx, baseUrl);
  if (!auth) return;

  const created = await createDraftSpace(baseUrl, {
    title,
    identity: auth.identity,
    mode,
    ...(auth.authToken ? { adminToken: auth.authToken } : {}),
  });
  const joined = await joinDraftSpace(baseUrl, {
    code: created.code,
    identity: auth.identity,
    hostKey: created.hostKey,
  });

  activeSpace = {
    baseUrl,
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
  };
  notifySpaceListeners();

  ctx.echo(
    t("draftSpace.echo.created", {
      title: joined.title,
      spaceId: joined.spaceId,
      code: created.code,
      role: joined.role,
    }),
  );
}

async function handleJoin(ctx: CommandContext): Promise<void> {
  const baseUrl = await promptServerUrl(ctx);
  if (!baseUrl) return;

  const codeRes = await ctx.getString({
    prompt: t("draftSpace.prompt.code"),
  });
  if (codeRes.kind !== "string") return;
  const code = codeRes.value.trim();
  if (!code) return;

  const auth = await ensureAuthForServer(ctx, baseUrl);
  if (!auth) return;

  const pwRes = await ctx.getString({
    prompt: t("draftSpace.prompt.password"),
    defaultValue: "",
    secret: true,
  });
  if (pwRes.kind !== "string") return;
  const password = pwRes.value.trim();

  const joined = await joinDraftSpace(baseUrl, {
    code,
    identity: auth.identity,
    ...(password ? { password } : {}),
  });

  activeSpace = {
    baseUrl,
    spaceId: joined.spaceId,
    title: joined.title,
    code,
    ticket: joined.ticket,
    role: joined.role,
    mode: joined.mode,
    drawings: joined.drawings,
    assets: joined.assets,
    assetCache: new Map(),
  };
  notifySpaceListeners();

  ctx.echo(
    t("draftSpace.echo.joined", {
      title: joined.title,
      spaceId: joined.spaceId,
      role: joined.role,
      drawings: String(joined.drawings.length),
      assets: String(joined.assets.length),
    }),
  );
}

export async function refreshDraftSpace(space: ActiveDraftSpace): Promise<ActiveDraftSpace> {
  const summary = await getDraftSpace(space.baseUrl, space.spaceId, space.ticket);
  space.title = summary.title;
  space.role = summary.role;
  space.mode = summary.mode;
  space.drawings = summary.drawings;
  space.assets = summary.assets;
  notifySpaceListeners();
  return space;
}

async function handleStatus(ctx: CommandContext, space: ActiveDraftSpace): Promise<void> {
  await refreshDraftSpace(space);
  ctx.echo(
    t("draftSpace.echo.status", {
      title: space.title,
      spaceId: space.spaceId,
      role: space.role,
      mode: space.mode,
      drawings: String(space.drawings.length),
      assets: String(space.assets.length),
    }),
  );
}

async function handleDrawings(ctx: CommandContext, space: ActiveDraftSpace): Promise<void> {
  await refreshDraftSpace(space);
  if (space.drawings.length === 0) {
    ctx.echo(t("draftSpace.echo.noDrawings"));
    return;
  }
  for (const d of space.drawings) {
    ctx.echo(
      t("draftSpace.echo.drawingRow", {
        drawingId: d.drawingId,
        name: d.name,
        roomId: d.roomId,
      }),
    );
  }
}

/** Connect a Draft Space drawing room into the live sharing session. */
export async function openDraftSpaceDrawing(
  ctx: CommandContext,
  space: ActiveDraftSpace,
  query: string,
): Promise<boolean> {
  const existingShare = currentShare();
  if (existingShare) {
    ctx.echo(t("share.refuse.alreadySharing", { room: existingShare.room }), "error");
    return false;
  }
  await refreshDraftSpace(space);
  let target =
    space.drawings.find((d) => d.drawingId === query || d.name === query) ?? null;
  if (!target) {
    target = await createDraftSpaceDrawing(space.baseUrl, space.spaceId, space.ticket, query);
    space.drawings = [...space.drawings, target];
    notifySpaceListeners();
  }

  const wsToken = space.ticket;
  const clientId = `draft-${Math.random().toString(36).slice(2, 10)}`;

  startShare(ctx, target.roomId, openDraftSocket, httpToWsBase(space.baseUrl), clientId, {
    token: wsToken,
    space: {
      baseUrl: space.baseUrl,
      spaceId: space.spaceId,
      spaceName: space.title,
      drawingId: target.drawingId,
      drawingName: target.name,
      token: space.ticket,
    },
  });

  ctx.echo(
    t("draftSpace.echo.openedDrawing", {
      name: target.name,
      drawingId: target.drawingId,
      roomId: target.roomId,
    }),
  );
  return true;
}

async function handleOpen(ctx: CommandContext, space: ActiveDraftSpace): Promise<void> {
  if (currentShare()) {
    ctx.echo(t("share.refuse.alreadySharing", { room: currentShare()!.room }), "error");
    return;
  }
  await refreshDraftSpace(space);
  const nameRes = await ctx.getString({
    prompt: t("draftSpace.prompt.drawing"),
    defaultValue: space.drawings[0]?.drawingId ?? "Main Drawing",
  });
  if (nameRes.kind !== "string") return;
  const query = nameRes.value.trim();
  if (!query) return;
  await openDraftSpaceDrawing(ctx, space, query);
}

async function handleInvite(ctx: CommandContext, space: ActiveDraftSpace): Promise<void> {
  const emailRes = await ctx.getString({
    prompt: t("draftSpace.prompt.inviteEmail"),
  });
  if (emailRes.kind !== "string") return;
  const email = emailRes.value.trim();
  if (!email) return;

  const roleRes = await ctx.getString({
    prompt: t("draftSpace.prompt.inviteRole"),
    keywords: ["View", "Edit", "Manage"],
    defaultValue: "Edit",
  });
  if (roleRes.kind === "cancelled") return;
  const rawRole = (roleRes.kind === "keyword" ? roleRes.keyword : roleRes.value.trim()).toLowerCase();
  const role: DraftSpaceInviteRole =
    rawRole === "view" ? "view" : rawRole === "manage" ? "manage" : "edit";

  await inviteToDraftSpace(space.baseUrl, space.spaceId, space.ticket, { email, role });
  ctx.echo(t("draftSpace.echo.invited", { email, role }));
}

async function handleUninvite(ctx: CommandContext, space: ActiveDraftSpace): Promise<void> {
  const emailRes = await ctx.getString({
    prompt: t("draftSpace.prompt.uninviteEmail"),
  });
  if (emailRes.kind !== "string") return;
  const email = emailRes.value.trim();
  if (!email) return;

  await removeDraftSpaceInvite(space.baseUrl, space.spaceId, space.ticket, email);
  ctx.echo(t("draftSpace.echo.uninvited", { email }));
}

async function handleUploadAsset(ctx: CommandContext, space: ActiveDraftSpace): Promise<void> {
  const path = await pickFileToRead(
    t("draftSpace.prompt.pickAsset"),
    t("draftSpace.fileFilter.assets"),
    ASSET_EXTENSIONS,
  );
  if (!path) return;
  const bytes = await readFileBytes(path);
  const name = baseFileName(path);
  const uploaded = await uploadDraftSpaceAsset(space.baseUrl, space.spaceId, space.ticket, {
    name,
    bytes,
  });
  space.assets = [...space.assets.filter((a) => a.assetId !== uploaded.assetId), uploaded];
  notifySpaceListeners();
  ctx.echo(
    t("draftSpace.echo.assetUploaded", {
      name: uploaded.name,
      assetId: uploaded.assetId,
      bytes: String(uploaded.bytes),
    }),
  );
}

async function handleDownloadAsset(ctx: CommandContext, space: ActiveDraftSpace): Promise<void> {
  await refreshDraftSpace(space);
  const assetRes = await ctx.getString({
    prompt: t("draftSpace.prompt.assetId"),
    defaultValue: space.assets[0]?.assetId ?? "",
  });
  if (assetRes.kind !== "string") return;
  const query = assetRes.value.trim();
  if (!query) return;

  const meta = space.assets.find((a) => a.assetId === query || a.name === query);
  const assetId = meta?.assetId ?? query;
  const suggestedName = meta?.name ?? `${assetId}.bin`;
  const downloaded = await fetchDraftSpaceAsset(
    space.baseUrl,
    space.spaceId,
    assetId,
    space.ticket,
    space.assetCache,
  );

  const savePath = await pickSaveAs(
    suggestedName,
    t("draftSpace.fileFilter.assets"),
    fileExtension(suggestedName),
  );
  if (!savePath) return;
  await writeFileBytes(savePath, downloaded.bytes);

  if (downloaded.fromCache) {
    ctx.echo(t("draftSpace.echo.assetDownloadedCached", { assetId, path: savePath }));
  } else {
    ctx.echo(t("draftSpace.echo.assetDownloaded", { assetId, path: savePath }));
  }
}

async function handleCheckpoint(ctx: CommandContext, space: ActiveDraftSpace): Promise<void> {
  const dirRes = await ctx.getString({
    prompt: t("draftSpace.prompt.checkpointDir"),
    keywords: ["Push", "Pull"],
    defaultValue: "Push",
  });
  if (dirRes.kind === "cancelled") return;
  const dirRaw = (dirRes.kind === "keyword" ? dirRes.keyword : dirRes.value.trim()).toUpperCase();

  await refreshDraftSpace(space);
  const activeShare = currentShare();
  const drawingId =
    activeShare?.space?.spaceId === space.spaceId
      ? activeShare.space.drawingId
      : space.drawings[0]?.drawingId;
  if (!drawingId) {
    ctx.echo(t("draftSpace.echo.noDrawings"));
    return;
  }

  const branch = ctx.versions.branch();
  if (dirRaw === "PULL") {
    const res = await getDraftCheckpoint(space.baseUrl, space.spaceId, drawingId, space.ticket, branch);
    if (!res) {
      ctx.echo(t("draftSpace.echo.noCheckpoint", { branch }));
      return;
    }
    ctx.echo(
      t("draftSpace.echo.checkpointFound", {
        branch: res.checkpoint.branch,
        seq: String(res.checkpoint.seq),
        tailDeltas: String(res.tailDeltas),
      }),
    );
    return;
  }

  const seq = activeShare?.space?.drawingId === drawingId ? activeShare.headOf(branch) : 0;
  await putDraftCheckpoint(space.baseUrl, space.spaceId, drawingId, space.ticket, {
    branch,
    seq,
    snapshot: serialize(ctx.drawing) as unknown as Record<string, unknown>,
  });
  ctx.echo(t("draftSpace.echo.checkpointPushed", { drawingId, branch, seq: String(seq) }));
}

/** Leave the active Draft Space and close its share room if connected. */
export function leaveActiveDraftSpace(): void {
  if (!activeSpace) return;
  if (currentShare()?.space?.spaceId === activeSpace.spaceId) {
    endShare();
  }
  activeSpace = null;
  notifySpaceListeners();
}

function handleLeave(ctx: CommandContext, _space: ActiveDraftSpace): void {
  leaveActiveDraftSpace();
  ctx.echo(t("draftSpace.echo.left"));
}

/**
 * `DRAFTSPACE` (`version.draftspace`) — manage Amalgative Server project Draft Spaces,
 * invites, drawing rooms, checkpoints, and XREF asset blobs.
 */
export const draftSpaceCommand: CommandDef = {
  id: "version.draftspace",
  title: "Draft Space",
  aliases: ["draftspace", "dspace"],

  async run(ctx) {
    const actionRes = await ctx.getString({
      prompt: t("draftSpace.prompt.action"),
      keywords: [
        "Create",
        "Join",
        "Status",
        "Drawings",
        "Open",
        "Invite",
        "Uninvite",
        "UploadAsset",
        "DownloadAsset",
        "Checkpoint",
        "Leave",
      ],
      defaultValue: activeSpace ? "Status" : "Join",
    });
    if (actionRes.kind === "cancelled") return;
    const raw = (actionRes.kind === "keyword" ? actionRes.keyword : actionRes.value.trim());
    const action = raw.toUpperCase();

    try {
      if (action === "CREATE") {
        await handleCreate(ctx);
        return;
      }
      if (action === "JOIN") {
        await handleJoin(ctx);
        return;
      }
      if (!activeSpace) {
        if (action === "STATUS" || action === "LEAVE") {
          ctx.echo(t("draftSpace.echo.notConnected"));
        } else {
          ctx.echo(t("draftSpace.echo.joinFirst"));
        }
        return;
      }
      switch (action) {
        case "STATUS":
          await handleStatus(ctx, activeSpace);
          break;
        case "DRAWINGS":
          await handleDrawings(ctx, activeSpace);
          break;
        case "OPEN":
          await handleOpen(ctx, activeSpace);
          break;
        case "INVITE":
          await handleInvite(ctx, activeSpace);
          break;
        case "UNINVITE":
          await handleUninvite(ctx, activeSpace);
          break;
        case "UPLOADASSET":
          await handleUploadAsset(ctx, activeSpace);
          break;
        case "DOWNLOADASSET":
          await handleDownloadAsset(ctx, activeSpace);
          break;
        case "CHECKPOINT":
          await handleCheckpoint(ctx, activeSpace);
          break;
        case "LEAVE":
          handleLeave(ctx, activeSpace);
          break;
        default:
          ctx.echo(t("draftSpace.echo.unknownAction", { action: raw }));
          break;
      }
    } catch (err) {
      if (isStorageQuotaError(err)) {
        ctx.echo(
          t("draftSpace.echo.quotaExceeded", {
            detail: err.reason,
          }),
        );
        return;
      }
      ctx.echo(
        t("draftSpace.echo.failed", {
          detail: errorText(err),
        }),
      );
    }
  },
};
