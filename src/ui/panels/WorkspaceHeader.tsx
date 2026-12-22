export interface WorkspaceMetric {
  readonly label: string;
  readonly value: string;
  readonly accent?: boolean;
}

export interface WorkspaceQuickAction {
  readonly label: string;
  readonly onClick: () => void;
  readonly primary?: boolean;
  readonly testId?: string;
  readonly disabled?: boolean;
}

/**
 * Compact KPI summary & quick-action header shared across workspace panels.
 */
export function WorkspaceHeader({
  title,
  metrics,
  actions,
  testId = "workspace-header",
}: {
  title: string;
  metrics: readonly WorkspaceMetric[];
  actions?: readonly WorkspaceQuickAction[];
  testId?: string;
}) {
  return (
    <div
      data-testid={testId}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        padding: "8px 10px",
        borderBottom: "1px solid var(--border)",
        background: "var(--bg-elev)",
        flex: "0 0 auto",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text)" }}>{title}</span>
        {actions && actions.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
            {actions.map((a) => (
              <button
                key={a.label}
                type="button"
                data-testid={a.testId}
                disabled={a.disabled}
                onClick={a.onClick}
                style={{
                  padding: "2px 8px",
                  borderRadius: 3,
                  border: a.primary ? "1px solid var(--accent)" : "1px solid var(--border)",
                  background: a.primary ? "var(--accent)" : "var(--bg-panel)",
                  color: a.primary ? "var(--accent-fg, #fff)" : "var(--text)",
                  fontSize: 10.5,
                  fontWeight: a.primary ? 600 : 500,
                  cursor: a.disabled ? "not-allowed" : "pointer",
                  opacity: a.disabled ? 0.5 : 1,
                  whiteSpace: "nowrap",
                }}
              >
                {a.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {metrics.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: Array.from({ length: Math.min(4, metrics.length) }, () => "minmax(0, 1fr)").join(" "),
            gap: 4,
          }}
        >
          {metrics.map((m) => (
            <div
              key={m.label}
              style={{
                padding: "3px 6px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                minWidth: 0,
              }}
            >
              <div style={{ fontSize: 9.5, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {m.label}
              </div>
              <div
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: m.accent ? "var(--accent)" : "var(--text)",
                  fontVariantNumeric: "tabular-nums",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {m.value}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
