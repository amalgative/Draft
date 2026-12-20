import { useEffect, useState } from "react";
import { t } from "../../../i18n/t";
import type { DiscoveredLanServer } from "../../../ipc/commands";
import {
  fetchServerInfo,
  parseConnectUri,
  type ServerInfo,
} from "../../../net/serverAuth";

/**
 * Displays `/info` server version, resumable-upload support, optional
 * `capabilities.cloud` flags from Amalgative Server v0.2.5+, one-click
 * `amalgative://connect` pairing link copy/apply controls, and optional
 * desktop LAN mDNS server discovery.
 */
export function ServerCloudCard({
  serverUrl,
  onApplyServerUrl,
  onInfoChange,
  onDiscoverLan,
}: {
  serverUrl: string;
  onApplyServerUrl?: (url: string) => void;
  onInfoChange?: (info: ServerInfo | null) => void;
  onDiscoverLan?: () => Promise<readonly DiscoveredLanServer[]>;
}) {
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [checked, setChecked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pairDraft, setPairDraft] = useState("");
  const [pairError, setPairError] = useState<string | null>(null);
  const [scanningLan, setScanningLan] = useState(false);
  const [lanScanned, setLanScanned] = useState(false);
  const [lanServers, setLanServers] = useState<readonly DiscoveredLanServer[]>([]);

  const probe = async () => {
    setChecking(true);
    try {
      const next = await fetchServerInfo(serverUrl);
      setInfo(next);
      setChecked(true);
      onInfoChange?.(next);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setChecked(false);
    setInfo(null);
    setCopied(false);
    onInfoChange?.(null);
    void fetchServerInfo(serverUrl)
      .then((res) => {
        if (!cancelled) {
          setInfo(res);
          setChecked(true);
          onInfoChange?.(res);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [serverUrl]);

  const copyConnectUri = async () => {
    if (!info?.connectUri) return;
    try {
      await navigator.clipboard?.writeText(info.connectUri);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const applyPairLink = () => {
    const parsed = parseConnectUri(pairDraft);
    if (!parsed) {
      setPairError(t("collabPanel.server.pairInvalid"));
      return;
    }
    setPairError(null);
    setPairDraft("");
    onApplyServerUrl?.(parsed.serverUrl);
  };

  const scanLan = async () => {
    if (!onDiscoverLan) return;
    setScanningLan(true);
    try {
      const found = await onDiscoverLan();
      setLanServers(found);
      setLanScanned(true);
    } catch {
      setLanServers([]);
      setLanScanned(true);
    } finally {
      setScanningLan(false);
    }
  };

  const badgeStyle: React.CSSProperties = {
    fontSize: 10,
    padding: "1px 5px",
    border: "1px solid var(--border)",
    borderRadius: 2,
    color: "var(--text-dim)",
  };

  const cloudProvider = info?.cloud?.provider || t("collabPanel.server.cloudDefault");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <span data-server-version style={{ fontSize: 11, color: "var(--text-dim)" }}>
          {checking && !checked
            ? t("collabPanel.server.checking")
            : info
              ? t("collabPanel.server.version", { version: info.version })
              : checked
                ? t("collabPanel.server.unreachable")
                : t("collabPanel.server.checking")}
        </span>
        <button
          type="button"
          className="collab-btn collab-btn--inline"
          disabled={checking}
          title={t("collabPanel.button.checkServer")}
          onClick={() => void probe().catch(() => {})}
        >
          {t("collabPanel.button.checkServer")}
        </button>
      </div>
      {info && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {info.cloud?.enabled ? (
            <>
              <span style={{ ...badgeStyle, color: "var(--accent)", borderColor: "var(--accent)" }}>
                {t("collabPanel.server.cloudEnabled", { provider: cloudProvider })}
              </span>
              {info.cloud.oidcRoleMapping && (
                <span style={badgeStyle}>{t("collabPanel.server.roleMapping")}</span>
              )}
              {info.cloud.largeBlobOffload && (
                <span style={badgeStyle}>{t("collabPanel.server.largeBlobs")}</span>
              )}
              {(info.cloud.projectHub || info.cloud.mentions) && (
                <span style={badgeStyle}>{t("collabPanel.server.projectHub")}</span>
              )}
            </>
          ) : (
            <span style={badgeStyle}>{t("collabPanel.server.selfHosted")}</span>
          )}
          {info.resumableUploads?.enabled && (
            <span data-testid="server-resumable-badge" style={badgeStyle}>
              {t("collabPanel.server.resumableUploads")}
            </span>
          )}
        </div>
      )}
      {info?.connectUri && (
        <div className="collab-actions collab-actions--1">
          <button
            type="button"
            data-testid="server-copy-connect-uri"
            className="collab-btn"
            title={info.connectUri}
            onClick={() => void copyConnectUri()}
          >
            {copied
              ? t("collabPanel.server.connectCopied")
              : t("collabPanel.server.copyConnectUri")}
          </button>
        </div>
      )}
      {onApplyServerUrl && (
        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          <div className="collab-field-row">
            <input
              type="text"
              data-testid="server-pair-input"
              className="field collab-input"
              value={pairDraft}
              placeholder={t("collabPanel.server.pairPlaceholder")}
              onChange={(e) => {
                setPairDraft(e.target.value);
                if (pairError) setPairError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") applyPairLink();
              }}
            />
            <button
              type="button"
              data-testid="server-pair-apply"
              className="collab-btn"
              title={t("collabPanel.server.pairApply")}
              onClick={applyPairLink}
            >
              {t("collabPanel.server.pairApply")}
            </button>
          </div>
          {pairError && (
            <div style={{ fontSize: 10.5, color: "var(--danger, #e5534b)" }}>{pairError}</div>
          )}
        </div>
      )}
      {onDiscoverLan && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div className="collab-actions collab-actions--1">
            <button
              type="button"
              data-testid="server-scan-lan"
              className="collab-btn"
              disabled={scanningLan}
              title={t("collabPanel.server.scanLan")}
              onClick={() => void scanLan().catch(() => {})}
            >
              {scanningLan
                ? t("collabPanel.server.scanningLan")
                : t("collabPanel.server.scanLan")}
            </button>
          </div>
          {lanScanned && lanServers.length === 0 && (
            <div data-testid="server-lan-empty" style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
              {t("collabPanel.server.lanNone")}
            </div>
          )}
          {lanServers.length > 0 && (
            <div data-testid="server-lan-list" style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              {lanServers.map((srv) => {
                const hostPort = [srv.host, String(srv.port)].join(":");
                const addrLine = srv.version ? [hostPort, srv.version].join(" · ") : hostPort;
                return (
                  <div
                    key={srv.url}
                    data-testid={`server-lan-item-${srv.port}`}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "minmax(0, 1fr) auto",
                      gap: 4,
                      alignItems: "center",
                      padding: "3px 5px",
                      border: "1px solid var(--border)",
                      borderRadius: 3,
                      background: "var(--bg)",
                      fontSize: 10.5,
                    }}
                  >
                    <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
                      <span style={{ fontWeight: 600, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {srv.name}
                      </span>
                      <span style={{ fontSize: 10, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {addrLine}
                      </span>
                    </div>
                    <button
                      type="button"
                      data-testid={`server-lan-use-${srv.port}`}
                      className="collab-btn collab-btn--inline"
                      onClick={() => onApplyServerUrl?.(srv.url)}
                    >
                      {t("collabPanel.server.lanUse")}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
