import { useEffect, useState } from "react";
import { t } from "../../../i18n/t";
import { fetchServerInfo, type ServerInfo } from "../../../net/serverAuth";

/**
 * Displays `/info` server version and optional/additive `capabilities.cloud`
 * flags from Amalgative Server v0.2.5+ without failing on self-hosted servers.
 */
export function ServerCloudCard({ serverUrl }: { serverUrl: string }) {
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [checked, setChecked] = useState(false);
  const [checking, setChecking] = useState(false);

  const probe = async () => {
    setChecking(true);
    try {
      const next = await fetchServerInfo(serverUrl);
      setInfo(next);
      setChecked(true);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setChecked(false);
    setInfo(null);
    void fetchServerInfo(serverUrl)
      .then((res) => {
        if (!cancelled) {
          setInfo(res);
          setChecked(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [serverUrl]);

  const badgeStyle: React.CSSProperties = {
    fontSize: 10,
    padding: "1px 5px",
    border: "1px solid var(--border)",
    borderRadius: 2,
    color: "var(--text-dim)",
  };

  const cloudProvider = info?.cloud?.provider || t("collabPanel.server.cloudDefault");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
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
        </div>
      )}
    </div>
  );
}
