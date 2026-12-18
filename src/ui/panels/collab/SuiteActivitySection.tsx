import { useEffect, useState } from "react";
import {
  clearSuiteActivity,
  listSuiteActivity,
  markAllSuiteActivityRead,
  subscribeSuiteActivity,
  unreadSuiteActivityCount,
  type SuiteActivityEntry,
} from "../../../net/suiteActivity";
import { t, tPlural } from "../../../i18n/t";
import { useLanguage } from "../../../i18n/useLanguage";

function formatShortTime(ts: number): string {
  try {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  } catch {
    return "--:--";
  }
}

export function SuiteActivitySection() {
  useLanguage();
  const [entries, setEntries] = useState<readonly SuiteActivityEntry[]>(() => listSuiteActivity());
  const [unread, setUnread] = useState<number>(() => unreadSuiteActivityCount());

  useEffect(() => {
    const refresh = () => {
      setEntries(listSuiteActivity());
      setUnread(unreadSuiteActivityCount());
    };
    refresh();
    return subscribeSuiteActivity(refresh);
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <span style={{ fontSize: 11, color: unread > 0 ? "var(--accent)" : "var(--text-dim)" }}>
          {unread > 0 ? tPlural("suiteActivity.unread", unread) : t("suiteActivity.allRead")}
        </span>
        {entries.length > 0 && (
          <div style={{ display: "flex", gap: 4 }}>
            {unread > 0 && (
              <button
                type="button"
                className="collab-btn collab-btn--inline"
                title={t("suiteActivity.markRead")}
                onClick={markAllSuiteActivityRead}
              >
                {t("suiteActivity.markRead")}
              </button>
            )}
            <button
              type="button"
              className="collab-btn collab-btn--inline"
              title={t("suiteActivity.clear")}
              onClick={clearSuiteActivity}
            >
              {t("suiteActivity.clear")}
            </button>
          </div>
        )}
      </div>

      {entries.length === 0 ? (
        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("suiteActivity.empty")}</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 160, overflowY: "auto" }}>
          {entries.slice(0, 12).map((entry) => (
            <div
              key={entry.id}
              style={{
                padding: "4px 6px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                background: "var(--bg-elev)",
                display: "flex",
                flexDirection: "column",
                gap: 2,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11 }}>
                <span style={{ fontWeight: entry.unread ? 600 : 400, color: entry.unread ? "var(--text)" : "var(--text-dim)" }}>
                  {entry.heading}
                </span>
                <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
                  {formatShortTime(entry.timestamp)}
                </span>
              </div>
              <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{entry.detail}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
