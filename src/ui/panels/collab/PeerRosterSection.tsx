import { t, tPlural } from "../../../i18n/t";
import type { PeerMember } from "../../../net/presenceState";

/** Displays active remote collaborators and their live selection counts. */
export function PeerRosterSection({
  sharing,
  peers,
}: {
  sharing: boolean;
  peers: readonly PeerMember[];
}) {
  if (!sharing) {
    return (
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
        {t("collabPanel.status.peersOffline")}
      </div>
    );
  }
  if (peers.length === 0) {
    return (
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
        {t("collabPanel.status.noPeers")}
      </div>
    );
  }
  return (
    <ul className="palette-list">
      {peers.map((peer) => {
        const selCount = peer.presence.selection?.length ?? 0;
        return (
          <li
            key={peer.clientId}
            data-peer={peer.clientId}
            className="palette-row"
            style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 12 }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: peer.presence.color,
                  flex: "none",
                }}
              />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {peer.presence.name}
              </span>
            </span>
            {selCount > 0 && (
              <span style={{ fontSize: 10, color: "var(--text-dim)", flex: "none" }}>
                {tPlural("collabPanel.peer.selectedCount", selCount)}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
