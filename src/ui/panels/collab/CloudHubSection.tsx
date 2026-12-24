import { useCallback, useEffect, useState } from "react";
import { t } from "../../../i18n/t";
import { errorText } from "../../../commands/errorText";
import { draftHost } from "../../../licensing/draftHost";
import {
  createCloudBillingPortal,
  createCloudProject,
  fetchCloudMe,
  fetchCloudNotifications,
  linkCloudProjectResource,
  markCloudNotificationRead,
  streamCloudNotifications,
  type CloudActor,
  type CloudMentionNotification,
  type CloudOrgSummary,
  type CloudProjectWithLinks,
} from "../../../net/cloudClient";

/**
 * Compact Amalgative Cloud Project Hub & live SSE `@mention` feed (280px-safe).
 * Shown inside `CollabPanel` when `GET /info` reports `capabilities.cloud.enabled`.
 */
export function CloudHubSection({
  serverUrl,
  token,
  onOpenDraftSpace,
  activeDraftSpace,
}: {
  serverUrl: string;
  token: string | null;
  onOpenDraftSpace?: (spaceId: string) => void;
  activeDraftSpace?: { readonly spaceId: string; readonly title: string } | null;
}) {
  const [org, setOrg] = useState<CloudOrgSummary | null>(null);
  const [actor, setActor] = useState<CloudActor | null>(null);
  const [projects, setProjects] = useState<readonly CloudProjectWithLinks[]>([]);
  const [mentions, setMentions] = useState<readonly CloudMentionNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newProjectName, setNewProjectName] = useState("");
  const [ownerBusy, setOwnerBusy] = useState(false);

  const isOrgOwner =
    actor?.kind === "admin" || (actor?.kind === "user" && actor.role === "owner");

  const loadSnapshot = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [me, notes] = await Promise.all([
        fetchCloudMe(serverUrl, token),
        fetchCloudNotifications(serverUrl, token, { unreadOnly: true }),
      ]);
      setOrg(me.org);
      setActor(me.actor ?? null);
      setProjects(me.projects);
      setMentions((prev) => {
        if (prev.length === 0) return notes;
        const byId = new Map(notes.map((n) => [n.id, n]));
        const liveOnly = prev.filter((n) => !byId.has(n.id));
        return [...liveOnly, ...notes];
      });
    } catch (err) {
      setError(t("collabPanel.cloud.error", { detail: errorText(err) }));
    } finally {
      setLoading(false);
    }
  }, [serverUrl, token]);

  useEffect(() => {
    if (!token) {
      setOrg(null);
      setActor(null);
      setProjects([]);
      setMentions([]);
      setLiveConnected(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    void loadSnapshot().catch(() => {});
    void streamCloudNotifications(
      serverUrl,
      token,
      {
        onConnected: () => setLiveConnected(true),
        onMention: (note) => {
          setMentions((prev) => {
            if (prev.some((existing) => existing.id === note.id)) return prev;
            return [note, ...prev];
          });
        },
        onError: () => setLiveConnected(false),
      },
      { signal: controller.signal },
    ).catch(() => {});

    return () => {
      controller.abort();
      setLiveConnected(false);
    };
  }, [serverUrl, token, loadSnapshot]);

  const handleMarkRead = async (id: string) => {
    if (!token) return;
    try {
      const ok = await markCloudNotificationRead(serverUrl, token, id);
      if (ok) {
        setMentions((prev) => prev.filter((item) => item.id !== id));
      }
    } catch (err) {
      setError(t("collabPanel.cloud.error", { detail: errorText(err) }));
    }
  };

  const handleCreateProject = async () => {
    if (!token) return;
    const name = newProjectName.trim();
    if (!name) return;
    setOwnerBusy(true);
    setError(null);
    try {
      await createCloudProject(serverUrl, token, name);
      setNewProjectName("");
      await loadSnapshot();
    } catch (err) {
      setError(t("collabPanel.cloud.error", { detail: errorText(err) }));
    } finally {
      setOwnerBusy(false);
    }
  };

  const handleLinkSpace = async (projectId: string) => {
    if (!token || !activeDraftSpace) return;
    setOwnerBusy(true);
    setError(null);
    try {
      await linkCloudProjectResource(serverUrl, token, projectId, {
        kind: "draft_space",
        resourceId: activeDraftSpace.spaceId,
        label: activeDraftSpace.title,
      });
      await loadSnapshot();
    } catch (err) {
      setError(t("collabPanel.cloud.error", { detail: errorText(err) }));
    } finally {
      setOwnerBusy(false);
    }
  };

  const handleOpenBilling = async () => {
    if (!token) return;
    setOwnerBusy(true);
    setError(null);
    try {
      const { url } = await createCloudBillingPortal(serverUrl, token);
      if (url) await draftHost.openExternal(url);
    } catch (err) {
      setError(t("collabPanel.cloud.error", { detail: errorText(err) }));
    } finally {
      setOwnerBusy(false);
    }
  };

  if (!token) {
    return (
      <div data-testid="cloud-hub-signin" style={{ fontSize: 11, color: "var(--text-dim)" }}>
        {t("collabPanel.cloud.signInRequired")}
      </div>
    );
  }

  return (
    <div
      data-testid="cloud-hub-section"
      style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 11 }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0, flexWrap: "wrap" }}>
          {org && (
            <span
              data-testid="cloud-hub-org"
              style={{
                fontWeight: 600,
                color: "var(--text)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {org.displayName}
            </span>
          )}
          {org && (
            <span
              style={{
                fontSize: 10,
                padding: "1px 4px",
                border: "1px solid var(--border)",
                borderRadius: 2,
                color: "var(--text-dim)",
              }}
            >
              {org.planTier}
            </span>
          )}
          {liveConnected && (
            <span
              data-testid="cloud-hub-live"
              style={{
                fontSize: 10,
                padding: "1px 4px",
                border: "1px solid var(--accent)",
                borderRadius: 2,
                color: "var(--accent)",
              }}
            >
              {t("collabPanel.cloud.liveConnected")}
            </span>
          )}
        </div>
        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          {isOrgOwner && (
            <button
              type="button"
              data-testid="cloud-hub-billing"
              className="collab-btn collab-btn--inline"
              disabled={ownerBusy}
              onClick={() => void handleOpenBilling().catch(() => {})}
            >
              {t("collabPanel.cloud.billing")}
            </button>
          )}
          <button
            type="button"
            data-testid="cloud-hub-refresh"
            className="collab-btn collab-btn--inline"
            disabled={loading}
            title={t("collabPanel.cloud.refresh")}
            onClick={() => void loadSnapshot().catch(() => {})}
          >
            {t("collabPanel.cloud.refresh")}
          </button>
        </div>
      </div>

      {isOrgOwner && (
        <div
          data-testid="cloud-hub-owner-create"
          style={{ display: "flex", gap: 4, alignItems: "center" }}
        >
          <input
            type="text"
            className="field collab-input"
            value={newProjectName}
            placeholder={t("collabPanel.cloud.newProjectPlaceholder")}
            onChange={(e) => setNewProjectName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleCreateProject().catch(() => {});
            }}
          />
          <button
            type="button"
            data-testid="cloud-hub-create-project"
            className="collab-btn collab-btn--inline collab-btn--primary"
            disabled={ownerBusy || !newProjectName.trim()}
            onClick={() => void handleCreateProject().catch(() => {})}
          >
            {t("collabPanel.cloud.createProject")}
          </button>
        </div>
      )}

      {error && (
        <div style={{ fontSize: 10.5, color: "var(--danger, #e5534b)" }}>{error}</div>
      )}

      {loading && !org && (
        <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
          {t("collabPanel.cloud.loading")}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <div style={{ fontSize: 10, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase" }}>
          {t("collabPanel.cloud.projectsHeading")}
        </div>
        {projects.length === 0 ? (
          <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
            {t("collabPanel.cloud.noProjects")}
          </div>
        ) : (
          projects.map((proj) => (
            <div
              key={proj.id}
              data-testid={`cloud-project-${proj.id}`}
              style={{
                border: "1px solid var(--border)",
                borderRadius: 3,
                padding: "4px 6px",
                display: "flex",
                flexDirection: "column",
                gap: 3,
                background: "var(--bg)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                <div style={{ fontWeight: 600, color: "var(--text)", wordBreak: "break-word", minWidth: 0 }}>
                  {proj.name}
                </div>
                {isOrgOwner &&
                  activeDraftSpace &&
                  !proj.links.some(
                    (l) => l.kind === "draft_space" && l.resourceId === activeDraftSpace.spaceId,
                  ) && (
                    <button
                      type="button"
                      data-testid={`cloud-link-space-${proj.id}`}
                      className="collab-btn collab-btn--inline"
                      disabled={ownerBusy}
                      onClick={() => void handleLinkSpace(proj.id).catch(() => {})}
                    >
                      {t("collabPanel.cloud.linkSpace")}
                    </button>
                  )}
              </div>
              {proj.links.length === 0 ? (
                <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
                  {t("collabPanel.cloud.noLinks")}
                </div>
              ) : (
                proj.links.map((link) => {
                  const linkDisplay = link.label || link.resourceId;
                  return (
                    <div
                      key={`${link.kind}:${link.resourceId}`}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "minmax(0, 1fr) auto",
                        gap: 4,
                        alignItems: "center",
                        fontSize: 10.5,
                      }}
                    >
                      <span
                        style={{
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          color: "var(--text-dim)",
                        }}
                      >
                        {linkDisplay}
                      </span>
                      {link.kind === "draft_space" && onOpenDraftSpace ? (
                        <button
                          type="button"
                          data-testid={`cloud-link-open-${link.resourceId}`}
                          className="collab-btn collab-btn--inline"
                          onClick={() => onOpenDraftSpace(link.resourceId)}
                        >
                          {t("collabPanel.cloud.openLink")}
                        </button>
                      ) : link.openUrl || link.webOpenUrl ? (
                        <button
                          type="button"
                          data-testid={`cloud-link-open-${link.resourceId}`}
                          className="collab-btn collab-btn--inline"
                          onClick={() => {
                            const href = link.openUrl ?? link.webOpenUrl;
                            if (href) void draftHost.openExternal(href).catch(() => {});
                          }}
                        >
                          {t("collabPanel.cloud.openLink")}
                        </button>
                      ) : (
                        <span
                          style={{
                            fontSize: 9.5,
                            padding: "0 4px",
                            border: "1px solid var(--border)",
                            borderRadius: 2,
                            color: "var(--text-dim)",
                          }}
                        >
                          {link.kind}
                        </span>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          ))
        )}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <div style={{ fontSize: 10, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase" }}>
          {t("collabPanel.cloud.mentionsHeading", { count: String(mentions.length) })}
        </div>
        <div data-testid="cloud-mentions-list" style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          {mentions.length === 0 ? (
            <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
              {t("collabPanel.cloud.noMentions")}
            </div>
          ) : (
            mentions.map((note) => (
              <div
                key={note.id}
                data-testid={`cloud-mention-${note.id}`}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: 3,
                  padding: "4px 6px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 3,
                  background: "var(--bg)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                  <span style={{ fontWeight: 600, color: "var(--text)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {note.actor}
                  </span>
                  <button
                    type="button"
                    data-testid={`cloud-mark-read-${note.id}`}
                    className="collab-btn collab-btn--inline"
                    onClick={() => void handleMarkRead(note.id).catch(() => {})}
                  >
                    {t("collabPanel.cloud.markRead")}
                  </button>
                </div>
                <div style={{ fontSize: 10.5, color: "var(--text-dim)", wordBreak: "break-word" }}>
                  {note.excerpt}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
