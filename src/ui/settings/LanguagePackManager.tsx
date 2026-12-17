import { useState } from "react";
import { CATALOG } from "../../i18n/catalog";
import {
  clearCustomOverlay,
  customOverlaySummary,
  importCustomOverlayText,
} from "../../i18n/customOverlay";
import { exportRows, toCsv } from "../../i18n/exchange";
import {
  DEFAULT_LANGUAGE,
  OFFERED_LANGUAGES,
  effectiveLanguage,
  ensureLanguageLoaded,
  loadedOverlay,
  type LanguageTag,
} from "../../i18n/localeMeta";
import { t, tPlural } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import {
  pickFileToRead,
  pickSaveAs,
  readTextFile,
  writeTextFile,
} from "../../ipc/commands";
import { errorText } from "../../commands/errorText";
import { useSettingsStore } from "../../state/settingsStore";
import { Select } from "../common/Select";
import { languageLabel } from "../languageLabel";

const TOTAL_CANONICAL_KEYS = Object.keys(CATALOG).length;

export function LanguagePackManager() {
  useLanguage();
  const activeTag = effectiveLanguage(useSettingsStore((s) => s.drafting.language));
  const [selectedTag, setSelectedTag] = useState<LanguageTag>(activeTag);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  const [, setRevision] = useState(0);

  const meta = OFFERED_LANGUAGES.find((l) => l.tag === selectedTag) ?? OFFERED_LANGUAGES[0]!;
  const overlay = loadedOverlay(selectedTag);
  const customStats = customOverlaySummary(selectedTag);
  const translatedCount =
    selectedTag === DEFAULT_LANGUAGE
      ? TOTAL_CANONICAL_KEYS
      : Object.keys(overlay).filter((k) => k in CATALOG).length;
  const pct =
    TOTAL_CANONICAL_KEYS > 0 ? Math.min(100, Math.round((translatedCount / TOTAL_CANONICAL_KEYS) * 100)) : 100;

  const handleTagChange = async (tag: LanguageTag) => {
    setSelectedTag(tag);
    setFeedback(null);
    await ensureLanguageLoaded(tag);
    setRevision((n) => n + 1);
  };

  const handleExport = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const path = await pickSaveAs(`draft-i18n-${selectedTag}.csv`, "CSV", "csv");
      if (!path) return;
      await ensureLanguageLoaded(selectedTag);
      const rows = exportRows(selectedTag);
      await writeTextFile(path, toCsv(rows));
      setFeedback({
        kind: "info",
        text: t("settings.langPack.feedback.exported", {
          count: String(rows.length),
          path,
        }),
      });
    } catch (e) {
      setFeedback({
        kind: "error",
        text: t("settings.langPack.feedback.failed", { detail: errorText(e) }),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const path = await pickFileToRead(
        t("cmd.settings.langpack.title"),
        "CSV/JSON",
        ["csv", "json"],
      );
      if (!path) return;
      const raw = await readTextFile(path);
      await ensureLanguageLoaded(selectedTag);
      const res = importCustomOverlayText(selectedTag, raw);
      if (res.problems.length > 0) {
        const first = res.problems[0]!;
        setFeedback({
          kind: "error",
          text: t("langPack.echo.importProblems", {
            count: String(res.problems.length),
            path,
            key: first.key,
            detail: first.detail,
          }),
        });
        return;
      }
      if (res.acceptedCount === 0) {
        setFeedback({
          kind: "error",
          text: t("langPack.echo.importEmpty", { path }),
        });
        return;
      }
      setRevision((n) => n + 1);
      setFeedback({
        kind: "info",
        text: t("settings.langPack.feedback.imported", {
          accepted: String(res.acceptedCount),
          path,
        }),
      });
    } catch (e) {
      setFeedback({
        kind: "error",
        text: t("settings.langPack.feedback.failed", { detail: errorText(e) }),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleClear = () => {
    clearCustomOverlay(selectedTag);
    setRevision((n) => n + 1);
    setFeedback({
      kind: "info",
      text: t("settings.langPack.feedback.cleared", { language: languageLabel(meta) }),
    });
  };

  return (
    <div
      style={{
        marginTop: 12,
        padding: 12,
        border: "1px solid var(--border)",
        borderRadius: 6,
        background: "var(--bg-elev)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div style={{ fontWeight: 600 }}>{t("settings.langPack.title")}</div>
      <p className="hint" style={{ margin: 0 }}>
        {t("settings.langPack.hint")}
      </p>

      <div className="frow" style={{ alignItems: "center", gap: 8 }}>
        <label>{t("settings.langPack.targetLabel")}</label>
        <Select
          ariaLabel={t("settings.langPack.targetLabel")}
          value={effectiveLanguage(selectedTag)}
          options={OFFERED_LANGUAGES.map((l) => ({
            value: l.tag,
            label: languageLabel(l),
          }))}
          onChange={(v) => {
            void handleTagChange(v).catch(() => {});
          }}
        />
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, fontSize: 12, color: "var(--text-dim)" }}>
        <span>
          {t("settings.langPack.statusBuiltIn", {
            translated: String(translatedCount),
            total: String(TOTAL_CANONICAL_KEYS),
            pct: String(pct),
          })}
        </span>
        <span>
          {customStats.count > 0
            ? tPlural("settings.langPack.statusCustom", customStats.count)
            : t("settings.langPack.statusNoCustom")}
        </span>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => {
            void handleExport().catch(() => {});
          }}
        >
          {t("settings.langPack.exportCsv")}
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => {
            void handleImport().catch(() => {});
          }}
        >
          {t("settings.langPack.importPack")}
        </button>
        {customStats.count > 0 && (
          <button type="button" className="btn" disabled={busy} onClick={handleClear}>
            {t("settings.langPack.clearCustom")}
          </button>
        )}
      </div>

      {feedback && (
        <p
          className="hint"
          style={{
            margin: 0,
            color: feedback.kind === "error" ? "var(--danger)" : "var(--text-dim)",
          }}
        >
          {feedback.text}
        </p>
      )}
    </div>
  );
}
